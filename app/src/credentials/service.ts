// Asking for a credential and vouching (work-history.md, slice C4), each as one function over the
// vault, the messages flow, chain's credentials and names bindings, and a credentials port whose
// writes go through the wallet's one write path.
//
// The worker asks: `askForCredential` makes a 32-byte secret, keeps it in the vault's
// `credentials` collection as a pending ask, and sends a `vouch_request` carrying only the
// secret's lock, in the same vault transaction that puts the message in the outbox.
//
// The business vouches, only in answer to a `vouch_request` (`vouch`): every refusal is made before
// anything is signed (`vouchRoom`); core makes the holder commitment from the lock and the
// conversation's own account (two steps: the lock, then the holder), the root and the id; the entry,
// with its seed, and a send entry are written to the vault before Shield is asked; Shield signs
// `issue(id)` (chain's `issueCredentialInputs`); a retry sends the same id, and reads the chain
// first. Once the chain shows the entry, `deliverCredential` writes the stage "delivered" and sends
// the opening as a `credential` message, in one vault transaction, before Shield is asked; the sent
// message is recorded as a note, never with its seed. When the worker's `credential_kept` arrives,
// `settle` deletes the seed (core's `vouchedAfterKept`). `readVouched` lists what the business
// issued with each status read from the chain (`readCredential`); `revokeCredential` marks one
// replaced or withdrawn, and a replaced one can be vouched again with the same request and lock.
//
// The worker keeps what arrives (`keepCredential`): the opening is checked against the ask and
// against the chain's entry, kept, and `credential_kept` is sent in the same vault transaction.
//
// Every address read (the business's and the worker's, from the conversation and the vault) goes
// through chain's `isAddress` before core hashes it or the chain is read for it.

import {
  CREDENTIALS_PROGRAM,
  type ChainContext,
  type ChainCredential,
  LETTERS_PROGRAM,
  NAMES_PROGRAM,
  type RevokeReason,
  credentialIssuedUnder,
  isAddress,
  issueCredentialInputs,
  programTable,
  readCredential,
  readNameInfo,
  readOwnerOf,
  revokeCredentialInputs,
} from "@kalux/chain";
import {
  type AskForCheck,
  type Conversation,
  type CredentialAsk,
  type CredentialFacts,
  type CredentialKind,
  type HeldCredential,
  type HeldCredentials,
  type KeptCredential,
  type Keys,
  type LocalId,
  type Message,
  type MessageId,
  type OpenedCredential,
  type Problem,
  MAX_HELD_CREDENTIALS,
  MAX_VOUCHED,
  type Vouched,
  type VouchedEntry,
  canAskForCredential,
  canVouch,
  cleanBlock,
  credentialFactsOf,
  credentialIdText,
  credentialOpening,
  holderLock,
  isCredentialKind,
  localIdFrom,
  openDelivery,
  parseCredentialIdText,
  parseCredentialOpening,
  prepareCredential,
  readCollection,
  recordsFromText,
  validateCredentialFacts,
  vouchedAfterKept,
} from "@kalux/core";
import { equalBytes, fromBase64Url, toBase64Url } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import type { HoldLock } from "../locks/hold";
import { type Book, readBook } from "../messages/book";
import { type Delivery as MessageDelivery, type Deps as MessagesDeps, loadBook, refresh, sendMessage } from "../messages/service";
import type { CredentialsPort, SendOutcome, SendStage } from "./port";
import { askOffer, openSeed, sealSeed } from "./seed_seal";
import { type CredentialSend, MAX_DELIVERIES, MAX_SENDS, type Sends, SENDS_COLLECTION, deliveryOf, parseSends, sendOf, withDelivery, withSend, withoutDelivery, withoutSend } from "./sends";

export const CREDENTIALS_COLLECTION = "credentials";
export const VOUCHED_COLLECTION = "vouched";

/**
 * How long after Shield was asked a try is taken as possibly still on its way when the chain does
 * not show it yet: no new signature is asked for in that time (the same id would be refused on
 * chain after its fee was paid).
 */
export const WAIT_MS = 15 * 60 * 1000;

export type CredentialsDeps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly chain: ChainContext;
  readonly port: CredentialsPort;
  /** The messages flow, for the open account: its `me` is this account. */
  readonly messages: MessagesDeps;
  readonly now: () => number;
  readonly random: (length: number) => Uint8Array;
  /** Keeps two tabs from sending one credential's write at once (`../locks/hold.ts`). */
  readonly lock?: HoldLock;
};

// ---- What is live ------------------------------------------------------------------------------

const present = (chain: ChainContext, program: typeof CREDENTIALS_PROGRAM | typeof NAMES_PROGRAM | typeof LETTERS_PROGRAM): boolean =>
  (chain.table ?? programTable(chain.explorer.network))[program].present;

/** Whether asking and vouching can run: the credentials, names and letters programs are all in this network's table. */
export const credentialsOpen = (chain: ChainContext): boolean => present(chain, CREDENTIALS_PROGRAM) && present(chain, NAMES_PROGRAM) && present(chain, LETTERS_PROGRAM);

// ---- The working copy ----------------------------------------------------------------------------

export type Store = { readonly vouched: Vouched; readonly held: HeldCredentials; readonly sends: Sends };

async function readStore(tx: Pick<VaultTransaction, "read">): Promise<Store | null> {
  let vouched: Vouched = { v: 1, entries: [] };
  const rawVouched = await tx.read(VOUCHED_COLLECTION);
  if (rawVouched !== undefined) {
    const r = readCollection(VOUCHED_COLLECTION, rawVouched);
    if (!r.ok || r.value.kind !== "vouched") return null;
    vouched = r.value.value;
  }
  let held: HeldCredentials = { v: 1, entries: [] };
  const rawHeld = await tx.read(CREDENTIALS_COLLECTION);
  if (rawHeld !== undefined) {
    const r = readCollection(CREDENTIALS_COLLECTION, rawHeld);
    if (!r.ok || r.value.kind !== "credentials") return null;
    held = r.value.value;
  }
  const sends = parseSends(await tx.read(SENDS_COLLECTION));
  if (sends === null) return null;
  return { vouched, held, sends };
}

function writeStore(tx: Pick<VaultTransaction, "write">, before: Store, after: Store): void {
  if (after.vouched !== before.vouched) tx.write(VOUCHED_COLLECTION, after.vouched);
  if (after.held !== before.held) tx.write(CREDENTIALS_COLLECTION, after.held);
  if (after.sends !== before.sends) tx.write(SENDS_COLLECTION, after.sends);
}

/** "full" when a list would hold more than core reads back, "too_many_waiting" when the sends would; null when it all fits. */
export function overLimit(store: Store): "full" | "too_many_waiting" | null {
  if (store.vouched.entries.length > MAX_VOUCHED || store.held.entries.length > MAX_HELD_CREDENTIALS) return "full";
  if (store.sends.sends.length > MAX_SENDS || store.sends.deliveries.length > MAX_DELIVERIES) return "too_many_waiting";
  return null;
}

type Work<T> = { readonly store: Store; readonly value: T } | { readonly refused: string };

async function changeIn<T>(tx: VaultTransaction, fn: (store: Store) => Work<T> | Promise<Work<T>>): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  const read = await readStore(tx);
  if (read === null) return { ok: false, reason: "damaged" };
  const out = await fn(read);
  if ("refused" in out) return { ok: false, reason: out.refused };
  // Never write more than the collections read back: a list past its limit would read as damaged,
  // and everything in it with it.
  const tooMany = overLimit(out.store);
  if (tooMany !== null) return { ok: false, reason: tooMany };
  writeStore(tx, read, out.store);
  return { ok: true, value: out.value };
}

async function change<T>(deps: Pick<CredentialsDeps, "session">, fn: (store: Store) => Work<T> | Promise<Work<T>>): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  return deps.session.transaction((tx) => changeIn(tx, fn));
}

/** What is kept, read once. */
export async function loadStore(deps: Pick<CredentialsDeps, "session">): Promise<Store | null> {
  return deps.session.transaction((tx) => readStore(tx));
}

const newRef = (deps: Pick<CredentialsDeps, "random">): LocalId => {
  for (;;) {
    const id = localIdFrom(deps.random(16));
    if (id.ok) return id.value;
  }
};

const withHeld = (held: HeldCredentials, entry: HeldCredential): HeldCredentials => ({ v: 1, entries: [...held.entries.filter((e) => e.ref !== entry.ref), entry] });
const withVouched = (vouched: Vouched, entry: VouchedEntry): Vouched => ({ v: 1, entries: [...vouched.entries.filter((e) => e.ref !== entry.ref), entry] });
const withoutVouched = (vouched: Vouched, ref: LocalId): Vouched => ({ v: 1, entries: vouched.entries.filter((e) => e.ref !== ref) });

/** A conversation's messages that can be told apart now: the live ones (older pages are not read here). */
const connected = (c: Conversation | undefined): c is Conversation => c !== undefined && c.hello.status === "connected" && c.keys !== null;

/** Runs `run` under this credential's lock when the deps have one. */
async function held<T>(deps: CredentialsDeps, ref: LocalId, run: () => Promise<T>, busy: T): Promise<T> {
  if (!deps.lock) return run();
  const r = await deps.lock(`kalux-credential-${ref}`, run);
  return r.held ? r.value : busy;
}

// ---- Asking (the worker's) -----------------------------------------------------------------------

export type AskRefusal =
  | "not_live"
  | "not_a_person"
  | "no_conversation"
  | "not_connected"
  | "bad_address"
  | "not_a_business"
  | "unreadable"
  | "bad_kind"
  | "full"
  | "damaged"
  | "bad_note";

/** Why this account may not ask the other side of `conversationId` for a credential now, or null when it may. Reads the names program. */
export async function askRoom(deps: CredentialsDeps, conversationId: LocalId): Promise<AskRefusal | null> {
  const me = deps.messages.me;
  if (!credentialsOpen(deps.chain)) return "not_live";
  if (me.kind !== "person") return "not_a_person";
  const book = await loadBook(deps.messages.session);
  if (!book.ok) return "damaged";
  const c = book.book.conversations.get(conversationId);
  if (!c) return "no_conversation";
  if (!connected(c)) return "not_connected";
  if (!isAddress(me.address) || c.them.address === null || !isAddress(c.them.address) || c.them.address === me.address) return "bad_address";
  if (c.them.name === null) return "not_a_business";
  // The other side must hold a business name, read now: only a business can issue.
  const [owner, info] = await Promise.all([readOwnerOf(deps.chain, c.them.name), readNameInfo(deps.chain, c.them.name)]);
  if (!owner.ok || !info.ok) return "unreadable";
  if (owner.value !== c.them.address || info.value === null || info.value.kind !== "business") return "not_a_business";
  const store = await loadStore(deps);
  if (store === null) return "damaged";
  if (!canAskForCredential(store.held)) return "full";
  return null;
}

export type Asked = { readonly ok: true; readonly ref: LocalId; readonly delivery: MessageDelivery } | { readonly ok: false; readonly reason: AskRefusal | string };

/**
 * Asks the business this conversation is with for a credential of `kind`. The secret is made here
 * and kept, as a pending ask, in the same vault transaction that puts the `vouch_request` in the
 * outbox: it is in the vault before Shield is asked, and the request carries its lock, never the
 * secret.
 */
export async function askForCredential(deps: CredentialsDeps, conversationId: LocalId, kind: CredentialKind, typedNote: string, onStage?: (stage: SendStage) => void): Promise<Asked> {
  if (!isCredentialKind(kind)) return { ok: false, reason: "bad_kind" };
  const refused = await askRoom(deps, conversationId);
  if (refused !== null) return { ok: false, reason: refused };
  const me = deps.messages.me;
  const secret = deps.random(32);
  try {
    const lock = holderLock(secret);
    if (!lock.ok) return { ok: false, reason: "damaged" };
    const ref = newRef(deps);
    const note = cleanBlock(typedNote);
    // The offer the business seals the seed to (seed_seal.ts): from this account's own key pair for
    // the conversation and the ask's secret, so only this account opens what is sealed to it.
    const book = await loadBook(deps.messages.session);
    const offer = book.ok ? await askOffer(book.book.keys, conversationId, secret) : null;
    if (offer === null) return { ok: false, reason: book.ok ? "no_keys" : "damaged" };
    let issuer: string | null = null;
    const delivery = await sendMessage(deps.messages, conversationId, "vouch_request", { kind, lock: toBase64Url(lock.value), note, offer: toBase64Url(offer) }, async (tx, message) => {
      const book = await readBook(tx);
      const c = book.ok ? book.book.conversations.get(conversationId) : undefined;
      if (!c || c.them.address === null || !isAddress(c.them.address)) return "bad_address";
      issuer = c.them.address;
      const done = await changeIn(tx, (store) => {
        if (!canAskForCredential(store.held)) return { refused: "full" };
        const ask: CredentialAsk = { state: "asked", ref, conversationId, request: message.id, kind, issuer: issuer as string, subject: me.address, secret: toBase64Url(secret), askedAt: deps.now() };
        return { store: { ...store, held: withHeld(store.held, ask) }, value: null };
      });
      return done.ok ? null : done.reason;
    }, onStage);
    if (!delivery.ok) return { ok: false, reason: delivery.reason === "bad_body" ? "bad_note" : delivery.reason };
    return { ok: true, ref, delivery };
  } finally {
    secret.fill(0);
  }
}

/** Forgets a pending ask (one whose request was never sent, or that the worker no longer wants). A kept credential is not touched. */
export async function forgetAsk(deps: Pick<CredentialsDeps, "session">, ref: LocalId): Promise<{ ok: true } | { ok: false; reason: string }> {
  const done = await change(deps, (store) => {
    const e = store.held.entries.find((x) => x.ref === ref);
    if (!e || e.state !== "asked") return { refused: "no_ask" };
    return { store: { ...store, held: { v: 1, entries: store.held.entries.filter((x) => x.ref !== ref) } }, value: null };
  });
  return done.ok ? { ok: true } : done;
}

// ---- Vouching (the business's) -------------------------------------------------------------------

export type VouchRefusal =
  | "not_live"
  | "not_a_business"
  | "no_conversation"
  | "not_connected"
  | "no_request"
  | "bad_address"
  | "full"
  | "already_vouched"
  | "name_not_held"
  | "their_name_not_held"
  | "subject_is_business"
  | "not_replaced"
  | "unreadable"
  | "too_many_waiting"
  | "damaged";

export type Request = {
  readonly id: MessageId;
  readonly kind: CredentialKind;
  readonly note: string;
  readonly lock: Uint8Array;
  /** The worker's hybrid offer the seed is sealed to (seed_seal.ts). */
  readonly offer: Uint8Array;
};

export type Room =
  | {
      readonly ok: true;
      readonly request: Request;
      readonly them: { readonly name: string; readonly address: string };
      /** When replacing: the words of the credential being replaced, to start the form from. */
      readonly prefill: CredentialFacts | null;
    }
  | { readonly ok: false; readonly reason: VouchRefusal };

/** The `vouch_request` with id `requestId` the other side sent in this conversation, or null. */
export function requestIn(c: Conversation, requestId: string): Request | null {
  const m = c.messages.find((x) => !x.mine && x.message.id === requestId && x.message.kind === "vouch_request");
  if (!m) return null;
  const msg = m.message as Message<"vouch_request">;
  const lock = fromBase64Url(msg.body.lock);
  const offer = fromBase64Url(msg.body.offer);
  return lock && lock.length === 32 && offer ? { id: msg.id, kind: msg.body.kind, note: msg.body.note, lock, offer } : null;
}

/** An entry this business already made in answer to a request, other than the one being replaced. */
const answered = (vouched: Vouched, conversationId: LocalId, requestId: string, replaces: LocalId | null) =>
  vouched.entries.some((e) => e.conversationId === conversationId && e.request === requestId && e.ref !== replaces);

/**
 * Every refusal made before anything is signed, for vouching in answer to the request `requestId`
 * of this conversation: this account must hold a business name (read now), the other side's
 * account must hold a person's name (read now), the two must be connected, the request must be
 * one the other side sent, the list must have room, and the request must not be answered already.
 * `replaces` names an entry of this list the chain shows replaced: the same request is answered
 * again, with the same lock, and the form starts from that entry's words.
 */
export async function vouchRoom(deps: CredentialsDeps, conversationId: LocalId, requestId: string, replaces: LocalId | null = null): Promise<Room> {
  const me = deps.messages.me;
  const no = (reason: VouchRefusal): Room => ({ ok: false, reason });
  if (!credentialsOpen(deps.chain)) return no("not_live");
  if (me.kind !== "business") return no("not_a_business");
  const book = await loadBook(deps.messages.session);
  if (!book.ok) return no("damaged");
  const c = book.book.conversations.get(conversationId);
  if (!c) return no("no_conversation");
  if (!connected(c)) return no("not_connected");
  const request = requestIn(c, requestId);
  if (!request) return no("no_request");
  if (!isAddress(me.address) || c.them.address === null || !isAddress(c.them.address) || c.them.address === me.address) return no("bad_address");
  const store = await loadStore(deps);
  if (store === null) return no("damaged");
  let prefill: CredentialFacts | null = null;
  if (replaces !== null) {
    const old = store.vouched.entries.find((e) => e.ref === replaces);
    if (!old || old.conversationId !== conversationId || old.request !== requestId || old.issuer !== me.address) return no("not_replaced");
    const id = parseCredentialIdText(old.id);
    const read = id === null ? null : await readCredential(deps.chain, old.issuer, id);
    if (read === null || !read.ok) return no("unreadable");
    if (read.value === null || read.value.status !== "replaced") return no("not_replaced");
    prefill = factsOf(old);
  }
  // A replacement is a new entry too: the replaced one stays listed until it is removed.
  if (!canVouch(store.vouched)) return no("full");
  if (answered(store.vouched, conversationId, requestId, replaces)) return no("already_vouched");
  if (c.them.name === null) return no("their_name_not_held");
  const [myOwner, myInfo, theirOwner, theirInfo] = await Promise.all([
    readOwnerOf(deps.chain, me.name),
    readNameInfo(deps.chain, me.name),
    readOwnerOf(deps.chain, c.them.name),
    readNameInfo(deps.chain, c.them.name),
  ]);
  if (!myOwner.ok || !myInfo.ok || !theirOwner.ok || !theirInfo.ok) return no("unreadable");
  if (myOwner.value !== me.address) return no("name_not_held");
  if (myInfo.value === null || myInfo.value.kind !== "business") return no("not_a_business");
  if (theirOwner.value !== c.them.address || theirInfo.value === null) return no("their_name_not_held");
  // No vouching for a business account for now (work-history.md, decision 11).
  if (theirInfo.value.kind !== "person") return no("subject_is_business");
  return { ok: true, request, them: { name: c.them.name, address: c.them.address }, prefill };
}

/** The words an entry holds, read back from its records. */
export function factsOf(entry: Pick<VouchedEntry, "facts">): CredentialFacts | null {
  const records = recordsFromText(entry.facts);
  if (records === null) return null;
  const facts = credentialFactsOf(records.decoded);
  return facts.ok ? facts.value : null;
}

export type Vouch =
  | { readonly ok: true; readonly ref: LocalId; readonly id: bigint; readonly outcome: IssueOutcome }
  | { readonly ok: false; readonly reason: VouchRefusal | "bad_facts" | string; readonly problems?: readonly Problem[] };

/**
 * Vouches, in answer to the request: checks the facts as the form does, makes the root and the id
 * under a fresh seed, writes the entry (seed included) and its send entry in one vault transaction,
 * and only then asks Shield to sign `issue(id)`. Nothing is signed when any check refuses.
 */
export async function vouch(deps: CredentialsDeps, conversationId: LocalId, requestId: string, raw: unknown, replaces: LocalId | null = null, onStage?: (stage: SendStage) => void): Promise<Vouch> {
  const room = await vouchRoom(deps, conversationId, requestId, replaces);
  if (!room.ok) return room;
  const me = deps.messages.me;
  const form = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const checked = validateCredentialFacts({ ...form, kind: room.request.kind });
  if (!checked.ok) return { ok: false, reason: "bad_facts", problems: checked.problems };
  let prepared: OpenedPrepared | null = null;
  for (let tries = 0; tries < 4 && prepared === null; tries++) {
    const seed = deps.random(32);
    const made = prepareCredential({ issuer: me.address, issuerName: me.name, subject: room.them.address, lock: room.request.lock, facts: checked.value, seed });
    seed.fill(0);
    if (made.ok) prepared = made.value;
    else if (made.reason !== "zero") return { ok: false, reason: "bad_facts" };
  }
  if (prepared === null) return { ok: false, reason: "damaged" };
  const p = prepared;
  const ref = newRef(deps);
  const kept = await change(deps, (store) => {
    if (!canVouch(store.vouched)) return { refused: "full" };
    if (answered(store.vouched, conversationId, requestId, replaces)) return { refused: "already_vouched" };
    const entry: VouchedEntry = {
      ref,
      conversationId,
      request: room.request.id,
      issuer: p.issuer,
      issuerName: p.issuerName,
      subject: p.subject,
      lock: toBase64Url(p.lock),
      holder: toBase64Url(p.holder),
      root: toBase64Url(p.root),
      id: credentialIdText(p.id),
      facts: p.records.map((r) => toBase64Url(r)),
      seed: toBase64Url(p.seed),
      stage: "saved",
      createdAt: deps.now(),
    };
    const send: CredentialSend = { ref, action: "issue", why: null, status: "waiting", problem: null, at: deps.now() };
    return { store: { ...store, vouched: withVouched(store.vouched, entry), sends: withSend(store.sends, send) }, value: null };
  });
  p.seed.fill(0);
  if (!kept.ok) return { ok: false, reason: kept.reason };
  const outcome = await sendIssue(deps, ref, onStage);
  return { ok: true, ref, id: p.id, outcome };
}

type OpenedPrepared = Extract<ReturnType<typeof prepareCredential>, { ok: true }>["value"];

export type IssueOutcome =
  | { readonly kind: "on_chain" }
  | { readonly kind: "not_sent"; readonly problem: string }
  | { readonly kind: "maybe" }
  | { readonly kind: "refused"; readonly reason: "not_live" | "no_entry" | "not_yours" | "unreadable" | "may_be_on_its_way" | "in_progress" | "too_many_waiting" | "damaged" };

const outcomeOfSend = (o: SendOutcome): IssueOutcome => (o.kind === "on_chain" ? o : o.kind === "maybe" ? { kind: "maybe" } : { kind: "not_sent", problem: o.problem });

const maybeOnItsWay = (s: CredentialSend | undefined, now: number): boolean => s !== undefined && (s.status === "asking" || s.problem === "uncertain") && now - s.at < WAIT_MS;

/**
 * Sends `issue(id)` for a kept entry, or sends it again: always the same id. The chain is read
 * first, so an issue that landed while its result was lost is marked issued and never sent twice;
 * while a try may still be on its way (Shield was asked less than WAIT_MS ago and its end is not
 * known), nothing is signed.
 */
export async function sendIssue(deps: CredentialsDeps, ref: LocalId, onStage?: (stage: SendStage) => void): Promise<IssueOutcome> {
  return held(deps, ref, () => sendIssueHeld(deps, ref, onStage), { kind: "refused", reason: "in_progress" });
}

async function sendIssueHeld(deps: CredentialsDeps, ref: LocalId, onStage?: (stage: SendStage) => void): Promise<IssueOutcome> {
  if (!credentialsOpen(deps.chain)) return { kind: "refused", reason: "not_live" };
  const me = deps.messages.me;
  const store = await loadStore(deps);
  if (store === null) return { kind: "refused", reason: "damaged" };
  const entry = store.vouched.entries.find((e) => e.ref === ref);
  if (!entry) return { kind: "refused", reason: "no_entry" };
  if (entry.issuer !== me.address || !isAddress(entry.issuer)) return { kind: "refused", reason: "not_yours" };
  const id = parseCredentialIdText(entry.id);
  if (id === null) return { kind: "refused", reason: "damaged" };
  if (entry.stage !== "saved") return { kind: "on_chain" };
  const onChain = await readCredential(deps.chain, entry.issuer, id);
  if (!onChain.ok) return { kind: "refused", reason: "unreadable" };
  if (onChain.value !== null) {
    await markIssued(deps, ref);
    return { kind: "on_chain" };
  }
  const call = issueCredentialInputs(id);
  if (!call.ok) return { kind: "refused", reason: "damaged" };
  const ready = await change(deps, (s) => {
    const now = s.vouched.entries.find((e) => e.ref === ref);
    if (!now || now.stage !== "saved") return { refused: "no_entry" };
    const send = sendOf(s.sends, ref);
    if (maybeOnItsWay(send, deps.now())) return { refused: "may_be_on_its_way" };
    const asking: CredentialSend = { ref, action: "issue", why: null, status: "asking", problem: null, at: deps.now() };
    return { store: { ...s, sends: withSend(s.sends, asking) }, value: null };
  });
  if (!ready.ok) return { kind: "refused", reason: ready.reason === "may_be_on_its_way" || ready.reason === "damaged" || ready.reason === "too_many_waiting" ? ready.reason : "no_entry" };
  const sent = await deps.port.send(call.value, onStage);
  if (sent.kind === "on_chain") await markIssued(deps, ref);
  else await failed(deps, ref, sent);
  return outcomeOfSend(sent);
}

async function markIssued(deps: CredentialsDeps, ref: LocalId): Promise<void> {
  await change(deps, (s) => {
    const e = s.vouched.entries.find((x) => x.ref === ref);
    if (!e) return { store: s, value: null };
    const vouched = e.stage === "saved" ? withVouched(s.vouched, { ...e, stage: "issued" }) : s.vouched;
    const send = sendOf(s.sends, ref);
    return { store: { ...s, vouched, sends: send?.action === "issue" ? withoutSend(s.sends, ref) : s.sends }, value: null };
  });
}

async function failed(deps: CredentialsDeps, ref: LocalId, sent: Exclude<SendOutcome, { kind: "on_chain" }>): Promise<void> {
  await change(deps, (s) => {
    const send = sendOf(s.sends, ref);
    if (!send) return { store: s, value: null };
    const problem = sent.kind === "maybe" ? "uncertain" : sent.problem;
    return { store: { ...s, sends: withSend(s.sends, { ...send, status: "failed", problem, at: sent.kind === "maybe" ? deps.now() : send.at }) }, value: null };
  });
}

/**
 * Gives up a write that did not land. While a try may still be on its way (Shield was asked less
 * than WAIT_MS ago and its end is not known) nothing changes. A revoke's send entry just goes. An
 * issue is dropped with its entry (the seed and the words) when it surely never reached the
 * chain: never handed to Shield ("waiting"), or ended without landing. Otherwise (its end was not
 * known, or no try is followed) the chain is read first: an entry it shows is kept and marked
 * issued, and one it does not show is dropped.
 */
export async function giveUp(deps: CredentialsDeps, ref: LocalId): Promise<{ ok: true; kept: boolean } | { ok: false; reason: string }> {
  return held(deps, ref, () => giveUpHeld(deps, ref), { ok: false, reason: "in_progress" });
}

async function giveUpHeld(deps: CredentialsDeps, ref: LocalId): Promise<{ ok: true; kept: boolean } | { ok: false; reason: string }> {
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const send = sendOf(store.sends, ref);
  const entry = store.vouched.entries.find((e) => e.ref === ref);
  // An entry not yet seen on chain can be given up with or without a send followed.
  const issuing = entry !== undefined && entry.stage === "saved" && (send === undefined || send.action === "issue");
  if (!issuing) {
    if (!send) return { ok: false, reason: "no_send" };
    if (maybeOnItsWay(send, deps.now())) return { ok: false, reason: "may_be_on_its_way" };
    const done = await change(deps, (s) => ({ store: { ...s, sends: withoutSend(s.sends, ref) }, value: true }));
    return done.ok ? { ok: true, kept: true } : done;
  }
  if (send && maybeOnItsWay(send, deps.now())) return { ok: false, reason: "may_be_on_its_way" };
  const sure = send !== undefined && (send.status === "waiting" || (send.status === "failed" && send.problem !== "uncertain"));
  if (!sure) {
    if (!credentialsOpen(deps.chain)) return { ok: false, reason: "not_live" };
    const id = parseCredentialIdText(entry.id);
    if (id === null || !isAddress(entry.issuer)) return { ok: false, reason: "damaged" };
    const onChain = await readCredential(deps.chain, entry.issuer, id);
    if (!onChain.ok) return { ok: false, reason: "unreadable" };
    if (onChain.value !== null) {
      await markIssued(deps, ref);
      return { ok: true, kept: true };
    }
  }
  const done = await change<boolean>(deps, (s) => {
    const now = s.vouched.entries.find((e) => e.ref === ref);
    const nowSend = sendOf(s.sends, ref);
    // Changed since it was read (another tab): give up nothing.
    if (!now || now.stage !== "saved" || nowSend?.status !== send?.status || nowSend?.at !== send?.at) return { refused: "in_progress" };
    return { store: { ...s, sends: withoutSend(s.sends, ref), vouched: withoutVouched(s.vouched, ref) }, value: false };
  });
  return done.ok ? { ok: true, kept: done.value } : done;
}

// ---- Delivering the opening ------------------------------------------------------------------------

export type DeliverRefusal =
  | "not_live"
  | "no_entry"
  | "not_on_chain"
  | "unreadable"
  | "no_seed"
  | "on_its_way"
  | "delivered"
  | "no_conversation"
  | "no_request"
  | "bad_offer"
  | "damaged"
  | "in_progress";

export type Delivered = { readonly ok: true; readonly delivery: MessageDelivery } | { readonly ok: false; readonly reason: DeliverRefusal | string };

/** Where the `credential` message of an entry is, from the delivery followed and the book. */
export function deliveryState(sends: Sends, book: Book, entry: VouchedEntry): "none" | "on_its_way" | "landed" | "lost" {
  const d = deliveryOf(sends, entry.ref);
  if (!d) return entry.stage === "delivered" || entry.stage === "kept" ? "landed" : "none";
  const c = book.conversations.get(entry.conversationId);
  if (c?.messages.some((m) => m.mine && m.message.id === d.messageId)) return "landed";
  const waiting = book.outbox.entries.find((e) => e.id === d.messageId);
  if (waiting && waiting.status !== "given_up") return "on_its_way";
  return "lost";
}

/** Whether the entry's conversation holds a `credential_kept` for its id from its subject. */
function keptSaidIn(book: Book, entry: VouchedEntry): boolean {
  const c = book.conversations.get(entry.conversationId);
  if (!c || c.them.address !== entry.subject) return false;
  return c.messages.some((m) => !m.mine && m.message.kind === "credential_kept" && (m.message as Message<"credential_kept">).body.id === entry.id);
}

/**
 * Sends the worker the opening's parts they do not have (the name it was issued under, the seed
 * and the 8 records) as a `credential` message answering their request. The entry must be on
 * chain. The stage "delivered", and the message id to follow, are written in the same vault
 * transaction that puts the message in the outbox, before Shield is asked, so a `credential_kept`
 * that arrives always finds the entry delivered. Sent once; again only when the first was lost
 * (given up without landing), and never once the worker's `credential_kept` for the id is in the
 * conversation: when no delivery is followed on this device, the letters are read first. A device
 * restored from a file saved before another device delivered cannot see that delivery itself (the
 * reading of this side's own slots does not bring a `credential` back), so until the worker's
 * `credential_kept` arrives it may send the opening a second time.
 */
export async function deliverCredential(deps: CredentialsDeps, ref: LocalId, onStage?: (stage: SendStage) => void): Promise<Delivered> {
  return held(deps, ref, () => deliverHeld(deps, ref, onStage), { ok: false, reason: "in_progress" });
}

async function deliverHeld(deps: CredentialsDeps, ref: LocalId, onStage?: (stage: SendStage) => void): Promise<Delivered> {
  if (!credentialsOpen(deps.chain)) return { ok: false, reason: "not_live" };
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const entry = store.vouched.entries.find((e) => e.ref === ref);
  if (!entry || entry.issuer !== deps.messages.me.address || !isAddress(entry.issuer) || !isAddress(entry.subject)) return { ok: false, reason: "no_entry" };
  if (entry.seed === null) return { ok: false, reason: "no_seed" };
  // No delivery has been followed on this device: a first delivery, or a device restored from a
  // file saved before another device delivered. The letters are read first, so a credential_kept
  // the worker already sent is in the book before the check below, whichever page asked.
  if (entry.stage !== "delivered" && deliveryOf(store.sends, ref) === undefined) {
    const read = await refresh(deps.messages);
    if (!read.ok) return { ok: false, reason: "unreadable" };
  }
  const book = await loadBook(deps.messages.session);
  if (!book.ok) return { ok: false, reason: "damaged" };
  // The worker already said it kept this id: the opening arrived (from this device or another,
  // such as one this vault was not restored from), so it is never sealed and sent again, and the
  // seed is deleted here now (settle) rather than when the list is next opened.
  if (keptSaidIn(book.book, entry)) {
    await settle(deps);
    return { ok: false, reason: "delivered" };
  }
  const where = deliveryState(store.sends, book.book, entry);
  if (where === "on_its_way") return { ok: false, reason: "on_its_way" };
  if (entry.stage === "delivered" && where === "landed") return { ok: false, reason: "delivered" };
  if (entry.stage === "saved") {
    const id = parseCredentialIdText(entry.id);
    const onChain = id === null ? null : await readCredential(deps.chain, entry.issuer, id);
    if (onChain === null || !onChain.ok) return { ok: false, reason: "unreadable" };
    if (onChain.value === null) return { ok: false, reason: "not_on_chain" };
    await markIssued(deps, ref);
  }
  const c = book.book.conversations.get(entry.conversationId);
  if (!c || c.them.address !== entry.subject) return { ok: false, reason: "no_conversation" };
  // The seed goes sealed to the request's offer, which only the worker's account opens (seed_seal.ts).
  const request = requestIn(c, entry.request);
  const lock = fromBase64Url(entry.lock);
  const seed = fromBase64Url(entry.seed);
  if (!request || !lock || !equalBytes(lock, request.lock)) return { ok: false, reason: "no_request" };
  const sealedSeed = seed ? await sealSeed(request.offer, lock, seed) : null;
  seed?.fill(0);
  if (sealedSeed === null) return { ok: false, reason: "bad_offer" };
  const body = { request: entry.request, issuerName: entry.issuerName, sealedSeed, facts: [...entry.facts] };
  const delivery = await sendMessage(deps.messages, entry.conversationId, "credential", body, async (tx, message) => {
    const done = await changeIn(tx, (s) => {
      const now = s.vouched.entries.find((e) => e.ref === ref);
      if (!now || now.seed === null || now.stage === "saved" || now.stage === "kept") return { refused: "no_entry" };
      return { store: { ...s, vouched: withVouched(s.vouched, { ...now, stage: "delivered" }), sends: withDelivery(s.sends, { ref, messageId: message.id }) }, value: null };
    });
    return done.ok ? null : done.reason;
  }, onStage);
  return delivery.ok ? { ok: true, delivery } : { ok: false, reason: delivery.reason };
}

// ---- Settling what arrived --------------------------------------------------------------------------

export type Settled = { readonly issued: number; readonly delivered: number; readonly kept: number };

/**
 * After the letters were read: entries the chain now shows are marked issued, deliveries seen in
 * their conversation stop being followed, and every `credential_kept` the worker sent removes
 * that entry's seed (core's `vouchedAfterKept`, which takes only an entry of that worker and id
 * that is on chain, "issued" or "delivered": a device restored from a file saved before the
 * delivery holds it at "issued"). Never sends anything.
 */
export async function settle(deps: CredentialsDeps): Promise<{ ok: true; settled: Settled } | { ok: false; reason: string }> {
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const book = await loadBook(deps.messages.session);
  if (!book.ok) return { ok: false, reason: book.reason };
  const onChain = new Set<LocalId>();
  if (credentialsOpen(deps.chain)) {
    for (const e of store.vouched.entries) {
      if (e.stage !== "saved" || !isAddress(e.issuer)) continue;
      const id = parseCredentialIdText(e.id);
      const read = id === null ? null : await readCredential(deps.chain, e.issuer, id);
      if (read?.ok && read.value !== null) onChain.add(e.ref);
    }
  }
  const done = await change(deps, (s) => {
    let vouched = s.vouched;
    let sends = s.sends;
    const settled = { issued: 0, delivered: 0, kept: 0 };
    for (const e of s.vouched.entries) {
      if (onChain.has(e.ref) && e.stage === "saved") {
        vouched = withVouched(vouched, { ...e, stage: "issued" });
        if (sendOf(sends, e.ref)?.action === "issue") sends = withoutSend(sends, e.ref);
        settled.issued++;
      }
    }
    for (const d of s.sends.deliveries) {
      const e = vouched.entries.find((x) => x.ref === d.ref);
      if (!e || deliveryState(sends, book.book, e) === "landed") {
        sends = withoutDelivery(sends, d.ref);
        settled.delivered++;
      }
    }
    for (const c of book.book.conversations.values()) {
      if (c.them.address === null || !isAddress(c.them.address)) continue;
      if (!vouched.entries.some((e) => e.conversationId === c.id)) continue;
      for (const m of c.messages) {
        if (m.mine || m.message.kind !== "credential_kept") continue;
        const after = vouchedAfterKept(vouched, c.them.address, (m.message as Message<"credential_kept">).body.id);
        if (after.entries.some((e, i) => e !== vouched.entries[i] && e.stage === "kept")) settled.kept++;
        vouched = after.entries.every((e, i) => e === vouched.entries[i]) ? vouched : after;
      }
    }
    const changed = vouched !== s.vouched || sends !== s.sends;
    return { store: changed ? { ...s, vouched, sends } : s, value: settled };
  });
  return done.ok ? { ok: true, settled: done.value } : done;
}

// ---- What the business issued ------------------------------------------------------------------------

export type ChainStatus =
  | { readonly state: "active" | "replaced" | "withdrawn"; readonly issuedAt: number; readonly changedAt: number; readonly nameHeld: ChainCredential["issuerName"] }
  | { readonly state: "not_on_chain" }
  | { readonly state: "unreadable" }
  | { readonly state: "not_live" };

export type VouchedRow = {
  readonly entry: VouchedEntry;
  readonly facts: CredentialFacts | null;
  readonly theirName: string | null;
  readonly chain: ChainStatus;
  readonly send: CredentialSend | null;
  readonly delivery: ReturnType<typeof deliveryState>;
};

/** Reads one entry's status from the chain. */
export async function statusOf(chain: ChainContext, entry: Pick<VouchedEntry, "issuer" | "id">): Promise<ChainStatus> {
  if (!present(chain, CREDENTIALS_PROGRAM)) return { state: "not_live" };
  const id = parseCredentialIdText(entry.id);
  if (id === null || !isAddress(entry.issuer)) return { state: "unreadable" };
  const r = await readCredential(chain, entry.issuer, id);
  if (!r.ok) return { state: "unreadable" };
  if (r.value === null) return { state: "not_on_chain" };
  return { state: r.value.status, issuedAt: r.value.issuedAt, changedAt: r.value.changedAt, nameHeld: r.value.issuerName };
}

/** Everything this business vouched, newest first, each with its status read from the chain. */
export async function readVouched(deps: CredentialsDeps): Promise<{ ok: true; rows: VouchedRow[] } | { ok: false; reason: string }> {
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const book = await loadBook(deps.messages.session);
  if (!book.ok) return { ok: false, reason: book.reason };
  const entries = [...store.vouched.entries].sort((a, b) => b.createdAt - a.createdAt);
  const rows: VouchedRow[] = [];
  for (const entry of entries) {
    rows.push({
      entry,
      facts: factsOf(entry),
      theirName: book.book.conversations.get(entry.conversationId)?.them.name ?? null,
      chain: await statusOf(deps.chain, entry),
      send: sendOf(store.sends, entry.ref) ?? null,
      delivery: deliveryState(store.sends, book.book, entry),
    });
  }
  return { ok: true, rows };
}

// ---- Replace and withdraw ------------------------------------------------------------------------

export type RevokeOutcome = IssueOutcome | { readonly kind: "refused"; readonly reason: "not_on_chain" | "already_revoked" | "bad_why" };

/**
 * Marks one of this business's credentials replaced or withdrawn, for good: `revoke(id, why)`,
 * one call. Refused before Shield is asked when the entry is not this account's, is not on chain,
 * or is no longer active. A retry reads the chain first: a revoke that landed is not sent again.
 */
export async function revokeCredential(deps: CredentialsDeps, ref: LocalId, why: RevokeReason, onStage?: (stage: SendStage) => void): Promise<RevokeOutcome> {
  return held(deps, ref, () => revokeHeld(deps, ref, why, onStage), { kind: "refused", reason: "in_progress" });
}

async function revokeHeld(deps: CredentialsDeps, ref: LocalId, why: RevokeReason, onStage?: (stage: SendStage) => void): Promise<RevokeOutcome> {
  if (why !== "replaced" && why !== "withdrawn") return { kind: "refused", reason: "bad_why" };
  if (!credentialsOpen(deps.chain)) return { kind: "refused", reason: "not_live" };
  const store = await loadStore(deps);
  if (store === null) return { kind: "refused", reason: "damaged" };
  const entry = store.vouched.entries.find((e) => e.ref === ref);
  if (!entry) return { kind: "refused", reason: "no_entry" };
  if (entry.issuer !== deps.messages.me.address || !isAddress(entry.issuer)) return { kind: "refused", reason: "not_yours" };
  const id = parseCredentialIdText(entry.id);
  if (id === null) return { kind: "refused", reason: "damaged" };
  const read = await readCredential(deps.chain, entry.issuer, id);
  if (!read.ok) return { kind: "refused", reason: "unreadable" };
  if (read.value === null) return { kind: "refused", reason: "not_on_chain" };
  if (read.value.status !== "active") {
    // A revoke that landed while its result was lost: done, never sent twice.
    const mine = sendOf(store.sends, ref);
    if (mine?.action === "revoke" && mine.why === read.value.status) {
      await change(deps, (s) => ({ store: { ...s, sends: withoutSend(s.sends, ref) }, value: null }));
      return { kind: "on_chain" };
    }
    return { kind: "refused", reason: "already_revoked" };
  }
  const call = revokeCredentialInputs(id, why);
  if (!call.ok) return { kind: "refused", reason: "bad_why" };
  const ready = await change(deps, (s) => {
    const send = sendOf(s.sends, ref);
    if (maybeOnItsWay(send, deps.now())) return { refused: "may_be_on_its_way" };
    return { store: { ...s, sends: withSend(s.sends, { ref, action: "revoke", why, status: "asking", problem: null, at: deps.now() }) }, value: null };
  });
  if (!ready.ok) return { kind: "refused", reason: ready.reason === "may_be_on_its_way" || ready.reason === "too_many_waiting" ? ready.reason : "damaged" };
  const sent = await deps.port.send(call.value, onStage);
  if (sent.kind === "on_chain") await change(deps, (s) => ({ store: { ...s, sends: withoutSend(s.sends, ref) }, value: null }));
  else await failed(deps, ref, sent);
  return outcomeOfSend(sent);
}

/** Clears a replaced or withdrawn credential from the list, to make room. Nothing on chain changes. */
export async function clearEntry(deps: CredentialsDeps, ref: LocalId): Promise<{ ok: true } | { ok: false; reason: string }> {
  const store = await loadStore(deps);
  const entry = store?.vouched.entries.find((e) => e.ref === ref);
  if (!entry) return { ok: false, reason: "no_entry" };
  const status = await statusOf(deps.chain, entry);
  if (status.state !== "replaced" && status.state !== "withdrawn") return { ok: false, reason: "still_active" };
  const done = await change(deps, (s) => ({
    store: { ...s, vouched: withoutVouched(s.vouched, ref), sends: withoutDelivery(withoutSend(s.sends, ref), ref) },
    value: null,
  }));
  return done.ok ? { ok: true } : done;
}

// ---- Receiving and keeping (the worker's) -------------------------------------------------------------

export type ArrivalState =
  /** Checked against the ask and the chain: it can be kept. */
  | "ready"
  /** The opening fits the ask, and the chain does not show the business's transaction yet. */
  | "waiting"
  /** Already kept. */
  | "kept"
  /** On chain, and the business has since marked it replaced: the newer one is the one to keep. */
  | "replaced"
  /** On chain, and the business has since withdrawn it. */
  | "withdrawn"
  /** Another credential is kept for this ask and the chain does not show that one replaced. */
  | "kept_other"
  /** Set aside, with the reason. */
  | "malformed"
  | "bad_facts"
  | "other_kind"
  | "no_ask"
  | "other_issuer"
  | "other_name"
  | "unreadable";

export type Arrival = {
  readonly messageId: MessageId;
  readonly request: MessageId;
  readonly state: ArrivalState;
  readonly issuerName: string | null;
  readonly facts: CredentialFacts | null;
  readonly id: bigint | null;
  /** For a kept one: whether a `credential_kept` for it was sent, or is on its way, from this account. */
  readonly told: boolean;
};

/** The ask, or the kept credential, a `credential` message answers, as `openDelivery` takes it. */
function askFor(held: HeldCredentials, request: string): { ask: AskForCheck; ref: LocalId; keptId: string | null; conversationId: LocalId } | null {
  const e = held.entries.find((x) => x.request === request);
  if (!e) return null;
  if (e.state === "asked") return { ask: { kind: e.kind, subject: e.subject, secret: e.secret, issuer: e.issuer }, ref: e.ref, keptId: null, conversationId: e.conversationId };
  // A credential answering a request already kept is its replacement: the same secret opens it.
  const o = parseCredentialOpening(e.opening);
  if (!o.ok) return null;
  return { ask: { kind: o.value.facts.kind, subject: o.value.subject, secret: e.opening.secret, issuer: o.value.issuer }, ref: e.ref, keptId: e.id, conversationId: e.conversationId };
}

type Checked = { arrival: Arrival; opened: OpenedCredential | null; ref: LocalId | null; keptId: string | null };

async function check(deps: CredentialsDeps, keys: Keys, held: HeldCredentials, c: Conversation, m: Message<"credential">): Promise<Checked> {
  const base = { messageId: m.id, request: m.body.request, issuerName: null, facts: null, id: null, told: false };
  const found = askFor(held, m.body.request);
  if (!found || found.conversationId !== c.id) return { arrival: { ...base, state: "no_ask" }, opened: null, ref: null, keptId: null };
  const checked = await checkFound(deps, keys, c, m, base, found);
  return { ...checked, ref: found.ref, keptId: found.keptId };
}

async function checkFound(
  deps: CredentialsDeps,
  keys: Keys,
  c: Conversation,
  m: Message<"credential">,
  base: Omit<Arrival, "state">,
  found: NonNullable<ReturnType<typeof askFor>>,
): Promise<{ arrival: Arrival; opened: OpenedCredential | null }> {
  // The issuer must be the account this conversation is with, the one the ask went to.
  if (c.them.address === null || !isAddress(c.them.address) || !isAddress(found.ask.issuer) || !isAddress(found.ask.subject) || found.ask.issuer !== c.them.address)
    return { arrival: { ...base, state: "other_issuer" }, opened: null };
  // The seed opens only with this account's key pair for the conversation and the ask's secret.
  const secret = fromBase64Url(found.ask.secret);
  const lock = secret ? holderLock(secret) : null;
  const seed = secret && lock?.ok ? await openSeed(keys, c.id, secret, lock.value, m.body.sealedSeed) : null;
  secret?.fill(0);
  if (seed === null) return { arrival: { ...base, state: "malformed" }, opened: null };
  const opened = openDelivery(found.ask, { issuerName: m.body.issuerName, seed: toBase64Url(seed), facts: m.body.facts });
  seed.fill(0);
  if (!opened.ok) return { arrival: { ...base, state: opened.reason === "bad_ask" ? "malformed" : opened.reason }, opened: null };
  const o = opened.value;
  const arrival = { ...base, issuerName: o.issuerName, facts: o.facts, id: o.id };
  if (found.keptId === credentialIdText(o.id)) return { arrival: { ...arrival, state: "kept" }, opened: o };
  if (!present(deps.chain, CREDENTIALS_PROGRAM)) return { arrival: { ...arrival, state: "unreadable" }, opened: o };
  const read = await readCredential(deps.chain, o.issuer, o.id);
  if (!read.ok) return { arrival: { ...arrival, state: "unreadable" }, opened: o };
  if (read.value === null) return { arrival: { ...arrival, state: "waiting" }, opened: o };
  if (!credentialIssuedUnder(read.value, o.issuerName)) return { arrival: { ...arrival, state: "other_name" }, opened: o };
  // Replaced or withdrawn since it was sent: never kept, and never in place of what is kept.
  if (read.value.status !== "active") return { arrival: { ...arrival, state: read.value.status }, opened: o };
  if (found.keptId !== null) {
    // It would take the place of the credential kept for this ask: only once the business marked that one replaced.
    const keptId = parseCredentialIdText(found.keptId);
    const kept = keptId === null ? null : await readCredential(deps.chain, found.ask.issuer, keptId);
    if (kept === null || !kept.ok) return { arrival: { ...arrival, state: "unreadable" }, opened: o };
    if (kept.value === null || kept.value.status !== "replaced") return { arrival: { ...arrival, state: "kept_other" }, opened: o };
  }
  return { arrival: { ...arrival, state: "ready" }, opened: o };
}

/** Every `credential` message the other side sent in this conversation, each checked against this account's asks and the chain. */
export async function arrivals(deps: CredentialsDeps, conversationId: LocalId): Promise<{ ok: true; arrivals: Arrival[] } | { ok: false; reason: string }> {
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const book = await loadBook(deps.messages.session);
  if (!book.ok) return { ok: false, reason: book.reason };
  const c = book.book.conversations.get(conversationId);
  if (!c) return { ok: false, reason: "no_conversation" };
  const out: Arrival[] = [];
  for (const m of c.messages) {
    if (m.mine || m.message.kind !== "credential") continue;
    const a = (await check(deps, book.book.keys, store.held, c, m.message as Message<"credential">)).arrival;
    out.push(a.state === "kept" && a.id !== null ? { ...a, told: toldKept(book.book, c, credentialIdText(a.id)) } : a);
  }
  return { ok: true, arrivals: out };
}

/** Whether this account sent `credential_kept` for `id` in this conversation, or has one on its way (not given up). */
export function toldKept(book: Book, c: Conversation, id: string): boolean {
  const isIt = (m: Message) => m.kind === "credential_kept" && (m as Message<"credential_kept">).body.id === id;
  if (c.messages.some((m) => m.mine && isIt(m.message))) return true;
  return book.outbox.entries.some((e) => e.conversationId === c.id && e.status !== "given_up" && isIt(e.message));
}

export type Kept = { readonly ok: true; readonly id: bigint; readonly delivery: MessageDelivery } | { readonly ok: false; readonly reason: ArrivalState | string };

/**
 * Keeps a credential that arrived: only one that answers this account's ask, opens with the ask's
 * secret and is on chain under the issuer and the key of its name. The opening is written to the
 * `credentials` collection in place of the ask (or of the credential it replaces), and
 * `credential_kept` is put in the outbox, in one vault transaction; then Shield is asked to send it.
 */
export async function keepCredential(deps: CredentialsDeps, conversationId: LocalId, messageId: string, onStage?: (stage: SendStage) => void): Promise<Kept> {
  if (!credentialsOpen(deps.chain)) return { ok: false, reason: "not_live" };
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const book = await loadBook(deps.messages.session);
  if (!book.ok) return { ok: false, reason: book.reason };
  const c = book.book.conversations.get(conversationId);
  const m = c?.messages.find((x) => !x.mine && x.message.id === messageId && x.message.kind === "credential");
  if (!c || !m) return { ok: false, reason: "no_message" };
  const checked = await check(deps, book.book.keys, store.held, c, m.message as Message<"credential">);
  if (checked.arrival.state !== "ready" || checked.opened === null || checked.ref === null) return { ok: false, reason: checked.arrival.state };
  const o = checked.opened;
  const ref = checked.ref;
  const id = credentialIdText(o.id);
  const delivery = await sendMessage(deps.messages, conversationId, "credential_kept", { id }, async (tx) => {
    const done = await changeIn(tx, (s) => {
      const e = s.held.entries.find((x) => x.ref === ref);
      if (!e || e.request !== (m.message as Message<"credential">).body.request) return { refused: "no_ask" };
      // What is kept for this ask must still be what was checked (another tab may have kept another).
      if ((e.state === "kept" ? e.id : null) !== checked.keptId) return { refused: "kept_other" };
      const kept: KeptCredential = { state: "kept", ref, conversationId, request: e.request, opening: credentialOpening(o), id, keptAt: deps.now() };
      return { store: { ...s, held: withHeld(s.held, kept) }, value: null };
    });
    return done.ok ? null : done.reason;
  }, onStage);
  return delivery.ok ? { ok: true, id: o.id, delivery } : { ok: false, reason: delivery.reason };
}

export type Told = { readonly ok: true; readonly delivery: MessageDelivery } | { readonly ok: false; readonly reason: ArrivalState | "told" | string };

/**
 * Sends `credential_kept` again for a credential kept from this conversation, when none was sent
 * and none is on its way (the first was given up without landing). Until the business reads it, it
 * keeps the part that opens the credential.
 */
export async function tellKept(deps: CredentialsDeps, conversationId: LocalId, messageId: string, onStage?: (stage: SendStage) => void): Promise<Told> {
  if (!credentialsOpen(deps.chain)) return { ok: false, reason: "not_live" };
  const store = await loadStore(deps);
  if (store === null) return { ok: false, reason: "damaged" };
  const book = await loadBook(deps.messages.session);
  if (!book.ok) return { ok: false, reason: book.reason };
  const c = book.book.conversations.get(conversationId);
  const m = c?.messages.find((x) => !x.mine && x.message.id === messageId && x.message.kind === "credential");
  if (!c || !m) return { ok: false, reason: "no_message" };
  const checked = await check(deps, book.book.keys, store.held, c, m.message as Message<"credential">);
  if (checked.arrival.state !== "kept" || checked.arrival.id === null) return { ok: false, reason: checked.arrival.state };
  const id = credentialIdText(checked.arrival.id);
  if (toldKept(book.book, c, id)) return { ok: false, reason: "told" };
  const delivery = await sendMessage(deps.messages, conversationId, "credential_kept", { id }, async (tx) => {
    // Checked again inside the transaction that queues it: another tab may have sent it meanwhile.
    const now = await readBook(tx);
    const nowC = now.ok ? now.book.conversations.get(conversationId) : undefined;
    return now.ok && nowC && !toldKept(now.book, nowC, id) ? null : "told";
  }, onStage);
  return delivery.ok ? { ok: true, delivery } : { ok: false, reason: delivery.reason };
}

/** This account's asks and kept credentials in one conversation. */
export function heldIn(store: Store, conversationId: LocalId): readonly HeldCredential[] {
  return store.held.entries.filter((e) => e.conversationId === conversationId);
}

/** This business's entries in one conversation. */
export function vouchedIn(store: Store, conversationId: LocalId): readonly VouchedEntry[] {
  return store.vouched.entries.filter((e) => e.conversationId === conversationId);
}
