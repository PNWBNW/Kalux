// Requests on the board, both sides, each as one function over the vault, chain's readers and the
// requests port (the wallet's one write path). Every change to what the account keeps is one vault
// transaction: read, decide, write. Waiting on Shield or the explorer happens between transactions.
//
// The customer. A request is validated by core (title, field of work, area as a town, never a
// street, description); what will be public is shown before anything is made: all its words, its
// field and its area, never the account. Posting makes a secret (31 random bytes; the request's id
// is its SHA3-256) and a fresh hybrid answer key (P-256 and ML-KEM-768), keeps the secret and the
// key's private halves in the vault, and only then asks Shield to send `post`, always with a
// private fee. If the wallet is known not to be able to pay privately, nothing is made and the page
// says why; nothing here ever sends with a public fee, which would name the customer. Closing sends
// `close` with the same secret, with a private fee too.
//
// The business. It reads the open requests of its own field, newest first, a page at a time; a
// request that is closed, removed or past its expiry is left out, and one that does not read is a
// gap, never a blank page. Answering is refused before anything is signed when the account holds no
// business name, its name is in another field (the program would refuse it too, after the fee), it
// has answered the request before (this vault, or the chain's `answers`), or the request no longer
// takes answers. The answer is sealed to the request's answer key (answer_seal.ts) and sent with
// `answer`. Which business answered is public; what it says is not.

import {
  type ChainAnswer,
  type ChainContext,
  type ChainRequest,
  type GapReason,
  REQUESTS_PROGRAM,
  answerRequestInputs,
  closeRequestInputs,
  postRequestInputs,
  programTable,
  readAnswer,
  readAnswersPage,
  readFieldRequests,
  readNameInfo,
  readOwnerOf,
  readRequest,
  readRequestSettings,
  requestId,
  requestSecretFrom,
  takesAnswers,
} from "@kalux/chain";
import { type AccountKind, type CustomerRequest, FIELDS_OF_WORK, type FieldOfWork, type Name, type Problem, type RequestField, type RequestInput, type RequestText, validateRequest } from "@kalux/core";
import { exportKeyPair, fromBase64Url, generateKeyPair, hybridOffer, importKeyPair, newKemSeed, toBase64Url } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import type { OutboxProblem } from "../messages/outbox";
import { cleanAnswerText, openAnswer, sealAnswer, type AnswerTextProblem, type OpenedAnswer } from "./answer_seal";
import { packRequestBody, readRequestBody } from "./body";
import { type Answered, type Kept, MAX_ANSWERED, MAX_MINE, type MyRequest, REQUESTS_COLLECTION, type WriteState, parseKept, withAnswered, withMine, withoutAnswered, withoutMine } from "./kept";
import type { HoldLock } from "../locks/hold";
import type { RequestsPort, SendOutcome, SendStage } from "./port";
import { checkChainNames } from "../account/chain_names";
import { isRequestId } from "@kalux/chain";

/** Whether the connected wallet can pay a fee privately: "unknown" when that cannot be told before Shield is asked. */
export type PrivateFeeAbility = "available" | "unavailable" | "unknown";

export type RequestsMe = { readonly address: string; readonly name: Name | null; readonly kind: AccountKind };

export type RequestsDeps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly chain: ChainContext;
  readonly port: RequestsPort;
  readonly me: RequestsMe;
  readonly now: () => number;
  /** Random bytes from the platform's cryptographic source. */
  readonly random: (length: number) => Uint8Array;
  /** Asked before every post and close. */
  readonly privateFee: () => Promise<PrivateFeeAbility>;
  /**
   * Keeps two tabs from sending, closing or giving up the same request, or the same answer, at once
   * (`../locks/hold.ts`). Without one (some tests) only the checks in the transactions that mark an
   * entry "asking" stop a second tab.
   */
  readonly lock?: HoldLock;
};

/** The lock a request's own sends hold (post again, close, give up), named for the request. */
export const requestLock = (id: string): string => `kalux-request-${id}`;
/** The lock an answer's sends hold (answer, answer again, give up), named for the request it answers. */
export const answerLock = (id: string): string => `kalux-answer-${id}`;

async function held<T>(deps: Pick<RequestsDeps, "lock">, name: string, run: () => Promise<T>): Promise<T | { ok: false; reason: "in_progress" }> {
  if (!deps.lock) return run();
  const h = await deps.lock(name, run);
  return h.held ? h.value : { ok: false, reason: "in_progress" };
}

export const DEFAULT_DAYS = 14;
export const PAGE_SIZE = 10;

// ---- The working copy --------------------------------------------------------------------------

type Read = { readonly ok: true; readonly kept: Kept } | { readonly ok: false; readonly reason: "requests_damaged" };

async function readKept(tx: Pick<VaultTransaction, "read">): Promise<Read> {
  const kept = parseKept(await tx.read(REQUESTS_COLLECTION));
  return kept === null ? { ok: false, reason: "requests_damaged" } : { ok: true, kept };
}

type Work<T> = { readonly kept: Kept; readonly value: T } | { readonly refused: string };

async function change<T>(session: RequestsDeps["session"], fn: (kept: Kept) => Promise<Work<T>> | Work<T>): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  return session.transaction(async (tx) => {
    const read = await readKept(tx);
    if (!read.ok) return { ok: false as const, reason: read.reason };
    const out = await fn(read.kept);
    if ("refused" in out) return { ok: false as const, reason: out.refused };
    if (out.kept !== read.kept) tx.write(REQUESTS_COLLECTION, out.kept);
    return { ok: true as const, value: out.value };
  });
}

/** Everything kept, read once. */
export async function loadKept(session: RequestsDeps["session"]): Promise<Read> {
  return session.transaction((tx) => readKept(tx));
}

/** Whether the requests program is in this network's table: until it is, nothing that needs it is offered. */
export function requestsOpen(chain: ChainContext): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[REQUESTS_PROGRAM].present;
}

/**
 * Whether a write may have reached the chain. "asking" counts: Shield was asked, and a tab that
 * closed, reloaded or lost the result before it came back leaves the entry there. Such an entry is
 * never forgotten and is always read from the chain, since it may hold the only copy of a secret.
 */
export const mayHaveLanded = (w: { readonly state: WriteState; readonly mayHaveLanded: boolean }): boolean => w.state === "on_chain" || w.state === "asking" || w.mayHaveLanded;

const stateOf = (o: SendOutcome): { state: WriteState; problem: OutboxProblem | null; maybe: boolean } =>
  o.kind === "on_chain" ? { state: "on_chain", problem: null, maybe: true } : o.kind === "not_sent" ? { state: "failed", problem: o.problem, maybe: false } : { state: "failed", problem: "uncertain", maybe: true };

const quiet = (onStage?: (stage: SendStage) => void) => (stage: SendStage) => {
  try {
    onStage?.(stage);
  } catch {
    // a display callback cannot stop a send
  }
};

// ---- The customer: what will be public --------------------------------------------------------

export type Draft = {
  readonly request: CustomerRequest;
  /** The field of work's code, which the program stores. */
  readonly fieldCode: number;
  readonly days: number;
  /** The packed body, exactly as `post` would send it. */
  readonly body: Uint8Array;
};

export type DraftResult = { readonly ok: true; readonly draft: Draft } | { readonly ok: false; readonly problems: readonly Problem<RequestField | "days">[] } | { readonly ok: false; readonly reason: "too_long" };

/** Checks a request as typed and packs it: exactly what `post` would make public. Nothing is kept. */
export async function draftRequest(input: RequestInput, days: number = DEFAULT_DAYS): Promise<DraftResult> {
  const checked = validateRequest(input);
  const problems: Problem<RequestField | "days">[] = checked.ok ? [] : [...checked.problems];
  if (!Number.isInteger(days) || days < 1 || days > 30) problems.push({ field: "days", code: "out_of_range", message: "Choose from 1 to 30 days." });
  if (!checked.ok || problems.length > 0) return { ok: false, problems };
  const body = await packRequestBody(checked.value);
  if (!body.ok) return body.reason === "too_long" ? { ok: false, reason: "too_long" } : { ok: false, problems: [{ field: "description", code: "bad_characters", message: "These words cannot be posted." }] };
  return { ok: true, draft: { request: checked.value, fieldCode: FIELDS_OF_WORK.codeOf(checked.value.fieldOfWork), days, body: body.value } };
}

// ---- The customer: posting and closing --------------------------------------------------------

export type PostRefusal = "no_private_fee" | "not_live" | "fee_set" | "unreadable" | "full" | "too_long" | "bad_request" | "not_a_customer";

export type Sent = { readonly ok: true; readonly id: string; readonly outcome: SendOutcome } | { readonly ok: false; readonly reason: PostRefusal | string };

/** The fee rule, in one place: a private fee or nothing. */
async function privateFeeOrRefuse(deps: RequestsDeps): Promise<"no_private_fee" | null> {
  let ability: PrivateFeeAbility;
  try {
    ability = await deps.privateFee();
  } catch {
    ability = "unknown";
  }
  return ability === "unavailable" ? "no_private_fee" : null;
}

function newSecret(deps: RequestsDeps): bigint {
  for (;;) {
    const s = requestSecretFrom(deps.random(31));
    if (s.ok) return s.value;
  }
}

const secretBytes = (secret: bigint): Uint8Array => {
  const out = new Uint8Array(31);
  let n = secret;
  for (let i = 0; i < 31; i++) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
};

const secretOf = (m: MyRequest): bigint | null => {
  const b = fromBase64Url(m.secret);
  if (!b || b.length !== 31) return null;
  const s = requestSecretFrom(b);
  return s.ok ? s.value : null;
};

/**
 * Posts a request on the board: the private-fee rule, the settings read, a fresh secret and hybrid
 * answer key kept in the vault, then `post` through the port. Nothing is kept when it is refused.
 */
export async function postRequest(deps: RequestsDeps, input: RequestInput, days: number, onStage?: (stage: SendStage) => void): Promise<Sent> {
  if (deps.me.kind !== "person") return { ok: false, reason: "not_a_customer" };
  const drafted = await draftRequest(input, days);
  if (!drafted.ok) return { ok: false, reason: "reason" in drafted ? drafted.reason : "bad_request" };
  const draft = drafted.draft;
  const fee = await privateFeeOrRefuse(deps);
  if (fee) return { ok: false, reason: fee };
  const settings = await readRequestSettings(deps.chain, { fresh: true });
  if (!settings.ok) return { ok: false, reason: settings.reason === "not_deployed" ? "not_live" : "unreadable" };
  if (!settings.value.postingAllowed) return { ok: false, reason: "fee_set" };

  const secret = newSecret(deps);
  const id = requestId(secret);
  if (!id.ok) return { ok: false, reason: "bad_request" };
  const pair = await generateKeyPair("storable");
  const saved = await exportKeyPair(pair);
  const kemSeed = newKemSeed();
  const offer = hybridOffer(saved.publicKey, kemSeed);
  const call = postRequestInputs(secret, draft.fieldCode, offer, draft.days, draft.body);
  if (!call.ok) return { ok: false, reason: call.reason === "body_too_long" ? "too_long" : "bad_request" };
  const entry: MyRequest = {
    id: id.value.toString(),
    secret: toBase64Url(secretBytes(secret)),
    keyPublic: toBase64Url(saved.publicKey),
    keyScalar: toBase64Url(saved.scalar),
    kemSeed: toBase64Url(kemSeed),
    answerKey: toBase64Url(offer),
    body: toBase64Url(draft.body),
    fieldOfWork: draft.request.fieldOfWork,
    title: draft.request.title,
    area: draft.request.area,
    description: draft.request.description,
    days: draft.days,
    post: "asking",
    postProblem: null,
    mayHaveLanded: false,
    close: null,
    closeProblem: null,
    at: deps.now(),
  };
  saved.scalar.fill(0);
  kemSeed.fill(0);
  // The secret and the key's private halves are in the vault before Shield is asked.
  const kept = await change(deps.session, (k) => (k.mine.length >= MAX_MINE ? { refused: "full" } : { kept: withMine(k, entry), value: null }));
  if (!kept.ok) return kept;
  return sendPost(deps, entry, call.value, onStage);
}

async function sendPost(deps: RequestsDeps, entry: MyRequest, call: Parameters<RequestsPort["send"]>[0], onStage?: (stage: SendStage) => void): Promise<Sent> {
  const outcome = await deps.port.send(call, quiet(onStage));
  const s = stateOf(outcome);
  const done = await change(deps.session, (k) => {
    const now = k.mine.find((m) => m.id === entry.id);
    if (!now) return { kept: k, value: null };
    return { kept: withMine(k, { ...now, post: s.state, postProblem: s.problem, mayHaveLanded: now.mayHaveLanded || s.maybe }), value: null };
  });
  if (!done.ok) return done;
  return { ok: true, id: entry.id, outcome };
}

/** Marks a kept request as on chain: its post landed, whatever this account was told. */
async function markPosted(deps: RequestsDeps, id: string): Promise<void> {
  await change(deps.session, (k) => {
    const now = k.mine.find((x) => x.id === id);
    return now ? { kept: withMine(k, { ...now, post: "on_chain", postProblem: null, mayHaveLanded: true }), value: null } : { kept: k, value: null };
  });
}

/**
 * Sends a kept request again: the same secret, key and body, so it can only ever be one request.
 * The chain is read first: a post that landed while its result was lost is marked posted, never
 * sent a second time (the program would refuse it, after the fee).
 */
export async function retryPost(deps: RequestsDeps, id: string, onStage?: (stage: SendStage) => void): Promise<Sent> {
  return held(deps, requestLock(id), () => retryPostHeld(deps, id, onStage));
}

async function retryPostHeld(deps: RequestsDeps, id: string, onStage?: (stage: SendStage) => void): Promise<Sent> {
  const fee = await privateFeeOrRefuse(deps);
  if (fee) return { ok: false, reason: fee };
  const before = await loadKept(deps.session);
  if (!before.ok) return before;
  const was = before.kept.mine.find((x) => x.id === id);
  if (!was || was.post === "on_chain") return { ok: false, reason: "no_entry" };
  const there = await readRequest(deps.chain, BigInt(was.id), { fresh: true });
  if (!there.ok) return { ok: false, reason: there.reason === "not_deployed" ? "not_live" : "unreadable" };
  if (there.value !== null) {
    await markPosted(deps, id);
    return { ok: true, id, outcome: { kind: "on_chain" } };
  }
  const settings = await readRequestSettings(deps.chain, { fresh: true });
  if (!settings.ok) return { ok: false, reason: settings.reason === "not_deployed" ? "not_live" : "unreadable" };
  if (!settings.value.postingAllowed) return { ok: false, reason: "fee_set" };
  const ready = await change<MyRequest>(deps.session, (k) => {
    const m = k.mine.find((x) => x.id === id);
    if (!m || m.post === "on_chain") return { refused: "no_entry" };
    // Another tab marked it "asking", or ended a try, after this one read it: that tab is sending it.
    if (m.post !== was.post || m.mayHaveLanded !== was.mayHaveLanded) return { refused: "in_progress" };
    // An entry left "asking" was handed to Shield and its result lost: it may still land.
    const asking: MyRequest = { ...m, post: "asking", postProblem: null, mayHaveLanded: m.mayHaveLanded || m.post === "asking" };
    return { kept: withMine(k, asking), value: asking };
  });
  if (!ready.ok) return ready;
  const m = ready.value;
  const secret = secretOf(m);
  const key = fromBase64Url(m.answerKey);
  const body = fromBase64Url(m.body);
  if (secret === null || !key || !body) return { ok: false, reason: "damaged" };
  const call = postRequestInputs(secret, FIELDS_OF_WORK.codeOf(m.fieldOfWork), key, m.days, body);
  if (!call.ok) return { ok: false, reason: "damaged" };
  return sendPost(deps, m, call.value, onStage);
}

/**
 * Forgets a request that surely never reached the chain. One that may have landed, including one
 * still "asking" (Shield was asked and the result is lost), is kept: only its secret can close it,
 * and only its key's private halves open its answers.
 */
export async function giveUpPost(deps: RequestsDeps, id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  return held(deps, requestLock(id), () => giveUpPostHeld(deps, id));
}

async function giveUpPostHeld(deps: RequestsDeps, id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const done = await change(deps.session, (k) => {
    const m = k.mine.find((x) => x.id === id);
    if (!m) return { kept: k, value: null };
    if (mayHaveLanded({ state: m.post, mayHaveLanded: m.mayHaveLanded })) return { refused: "may_have_landed" };
    return { kept: withoutMine(k, id), value: null };
  });
  return done.ok ? { ok: true } : done;
}

/**
 * Closes one of this account's requests: `close` with its secret, with a private fee. The chain is
 * read first, so a request that is not there, or no longer open, is refused before Shield is asked.
 */
export async function closeRequest(deps: RequestsDeps, id: string, onStage?: (stage: SendStage) => void): Promise<Sent> {
  return held(deps, requestLock(id), () => closeRequestHeld(deps, id, onStage));
}

async function closeRequestHeld(deps: RequestsDeps, id: string, onStage?: (stage: SendStage) => void): Promise<Sent> {
  const fee = await privateFeeOrRefuse(deps);
  if (fee) return { ok: false, reason: fee };
  const before = await loadKept(deps.session);
  if (!before.ok) return before;
  const was = before.kept.mine.find((x) => x.id === id);
  if (!was) return { ok: false, reason: "no_entry" };
  if (!mayHaveLanded({ state: was.post, mayHaveLanded: was.mayHaveLanded })) return { ok: false, reason: "not_posted" };
  if (was.close === "on_chain") return { ok: false, reason: "closed" };
  const there = await readRequest(deps.chain, BigInt(was.id), { fresh: true });
  if (!there.ok) return { ok: false, reason: there.reason === "not_deployed" ? "not_live" : "unreadable" };
  if (there.value === null) return { ok: false, reason: "not_posted" };
  if (was.post !== "on_chain") await markPosted(deps, id);
  if (there.value.stored !== "open") {
    if (there.value.stored === "closed") {
      await change(deps.session, (k) => {
        const now = k.mine.find((x) => x.id === id);
        return now ? { kept: withMine(k, { ...now, close: "on_chain", closeProblem: null }), value: null } : { kept: k, value: null };
      });
      return { ok: false, reason: "closed" };
    }
    return { ok: false, reason: "removed" };
  }
  const ready = await change<MyRequest>(deps.session, (k) => {
    const m = k.mine.find((x) => x.id === id);
    if (!m) return { refused: "no_entry" };
    if (m.close === "on_chain") return { refused: "closed" };
    // Another tab marked the close "asking", or ended it, after this one read it: that tab is sending it.
    if (m.close !== was.close) return { refused: "in_progress" };
    const asking: MyRequest = { ...m, close: "asking", closeProblem: null };
    return { kept: withMine(k, asking), value: asking };
  });
  if (!ready.ok) return ready;
  const secret = secretOf(ready.value);
  if (secret === null) return { ok: false, reason: "damaged" };
  const call = closeRequestInputs(secret);
  if (!call.ok) return { ok: false, reason: "damaged" };
  const outcome = await deps.port.send(call.value, quiet(onStage));
  const s = stateOf(outcome);
  const done = await change(deps.session, (k) => {
    const now = k.mine.find((m) => m.id === id);
    return now ? { kept: withMine(k, { ...now, close: s.state, closeProblem: s.problem }), value: null } : { kept: k, value: null };
  });
  if (!done.ok) return done;
  return { ok: true, id, outcome };
}

// ---- The customer: reading their requests and opening answers -------------------------------

export type ReadAnswer =
  | { readonly kind: "opened"; readonly business: string; readonly answeredAt: number; readonly answer: OpenedAnswer }
  | { readonly kind: "unopened"; readonly business: string; readonly answeredAt: number; readonly reason: string }
  /** An entry of the answers list that did not read: listed at its place, never skipped. */
  | { readonly kind: "gap"; readonly index: number; readonly business: string | null };

/** How many answers are read at a time, newest first. */
export const ANSWERS_PAGE_SIZE = 20;

export type MineRow = {
  readonly kept: MyRequest;
  /**
   * What the chain says now: null when it could not be read, or the program is not live. "unread":
   * the request is stored open but the chain's height did not read, so whether it has ended is not
   * known just now.
   */
  readonly onChain: { readonly status: "open" | "expired" | "closed" | "removed" | "absent" | "unread"; readonly expiresAt: number | null } | null;
  readonly answers: readonly ReadAnswer[];
  /** How many answers the chain holds in all, when more than were read. */
  readonly answersTotal: number;
  /** Where older answers start (readOlderAnswers), or null when every answer is read. */
  readonly answersNext: number | null;
};

/**
 * This account's requests with what the chain says of each, and every answer opened with the
 * request's answer key. A request the chain holds is marked posted; one whose `close` reached the
 * chain is marked closed. An answer that does not open is listed as such, never dropped silently.
 */
export async function readMine(deps: RequestsDeps): Promise<{ ok: true; rows: MineRow[] } | { ok: false; reason: string }> {
  const read = await loadKept(deps.session);
  if (!read.ok) return read;
  const live = requestsOpen(deps.chain);
  const height = live ? await deps.chain.explorer.latestHeight({ fresh: true }) : null;
  const rows: MineRow[] = [];
  const learned: { id: string; posted: boolean; closed: boolean }[] = [];
  const none = { answers: [], answersTotal: 0, answersNext: null } as const;
  for (const m of read.kept.mine) {
    if (!live || !mayHaveLanded({ state: m.post, mayHaveLanded: m.mayHaveLanded })) {
      rows.push({ kept: m, onChain: null, ...none });
      continue;
    }
    const id = BigInt(m.id);
    const r = await readRequest(deps.chain, id, { fresh: true });
    if (!r.ok) {
      rows.push({ kept: m, onChain: null, ...none });
      continue;
    }
    if (r.value === null) {
      rows.push({ kept: m, onChain: { status: "absent", expiresAt: null }, ...none });
      continue;
    }
    const req = r.value;
    // Whether an open request has ended depends on the height: when it did not read, nothing is decided.
    const status = req.stored === "closed" ? "closed" : req.stored === "removed" ? "removed" : !height || !height.ok ? "unread" : height.value >= req.expiresAt ? "expired" : "open";
    learned.push({ id: m.id, posted: m.post !== "on_chain", closed: req.stored === "closed" && m.close !== "on_chain" });
    const page = await answersOf(deps, m);
    // The chain holds it: posted, whatever this account was told when it was sent.
    const kept: MyRequest = m.post === "on_chain" ? m : { ...m, post: "on_chain", postProblem: null, mayHaveLanded: true };
    rows.push({ kept, onChain: { status, expiresAt: req.expiresAt }, answers: page.answers, answersTotal: page.total, answersNext: page.next });
  }
  if (learned.some((l) => l.posted || l.closed)) {
    await change(deps.session, (k) => {
      let next = k;
      for (const l of learned) {
        const now = next.mine.find((x) => x.id === l.id);
        if (!now) continue;
        next = withMine(next, { ...now, ...(l.posted ? { post: "on_chain" as const, postProblem: null, mayHaveLanded: true } : {}), ...(l.closed ? { close: "on_chain" as const, closeProblem: null } : {}) });
      }
      return { kept: next, value: null };
    });
  }
  return { ok: true, rows };
}

/** One page of a kept request's answers, newest first, each opened, and every gap kept at its place. */
async function answersOf(deps: Pick<RequestsDeps, "chain">, m: MyRequest, before?: number): Promise<{ answers: ReadAnswer[]; total: number; next: number | null; ok: boolean }> {
  const page = await readAnswersPage(deps.chain, BigInt(m.id), { size: ANSWERS_PAGE_SIZE, fresh: true, ...(before !== undefined ? { before } : {}) });
  if (!page.ok) return { answers: [], total: 0, next: null, ok: false };
  const answers: ReadAnswer[] = [];
  for (const e of page.value.entries) {
    if (e.kind === "gap") {
      // The answers list holds accounts; a gap whose account read names it.
      answers.push({ kind: "gap", index: e.index, business: typeof e.id === "string" && e.id.startsWith("aleo1") ? e.id : null });
      continue;
    }
    answers.push(await openOne(m, e.item));
  }
  // The name each opened answer gives, beside the account that sent it: whether a name this app
  // keeps back is held by the account it was kept for, before the page shows it (chain_names.ts).
  await checkChainNames(deps.chain, answers.flatMap((a) => (a.kind === "opened" ? [{ name: a.answer.from, account: a.business }] : [])));
  return { answers, total: page.value.total, next: page.value.next, ok: true };
}

/** Older answers of one of this account's requests, from `before` (a row's `answersNext`). */
export async function readOlderAnswers(deps: Pick<RequestsDeps, "chain" | "session">, id: string, before: number): Promise<{ ok: true; answers: ReadAnswer[]; next: number | null } | { ok: false; reason: string }> {
  const read = await loadKept(deps.session);
  if (!read.ok) return read;
  const m = read.kept.mine.find((x) => x.id === id);
  if (!m) return { ok: false, reason: "no_entry" };
  if (!Number.isSafeInteger(before) || before < 0) return { ok: false, reason: "unreadable" };
  const page = await answersOf(deps, m, before);
  return page.ok ? { ok: true, answers: page.answers, next: page.next } : { ok: false, reason: "unreadable" };
}

async function openOne(m: MyRequest, a: ChainAnswer): Promise<ReadAnswer> {
  const publicKey = fromBase64Url(m.keyPublic);
  const scalar = fromBase64Url(m.keyScalar);
  const kemSeed = fromBase64Url(m.kemSeed);
  if (!publicKey || !scalar || !kemSeed) return { kind: "unopened", business: a.business, answeredAt: a.answeredAt, reason: "no_key" };
  const pair = await importKeyPair({ publicKey, scalar });
  scalar.fill(0);
  if (!pair.ok) return { kind: "unopened", business: a.business, answeredAt: a.answeredAt, reason: "no_key" };
  const opened = await openAnswer({ request: BigInt(m.id), keyPair: pair.value, kemSeed, sealed: a.sealed, businessKey: a.businessKey });
  kemSeed.fill(0);
  return opened.ok ? { kind: "opened", business: a.business, answeredAt: a.answeredAt, answer: opened.value } : { kind: "unopened", business: a.business, answeredAt: a.answeredAt, reason: opened.reason };
}

// ---- The business: the requests of its field ---------------------------------------------------

export type BoardRow =
  | { readonly kind: "request"; readonly id: string; readonly text: RequestText; readonly fieldOfWork: FieldOfWork | null; readonly postedAt: number; readonly expiresAt: number; readonly answered: Answered | null }
  | { readonly kind: "gap"; readonly index: number; readonly reason: GapReason | "unreadable_words" };

export type BoardPage = { readonly rows: readonly BoardRow[]; readonly hidden: number; readonly total: number; readonly next: number | null; readonly height: number };

export type MyField = { readonly ok: true; readonly code: number; readonly field: FieldOfWork | null } | { readonly ok: false; readonly reason: "no_name" | "not_business" | "not_held" | "not_live" | "unreadable" };

/** This account's field of work, as the names program holds it now. */
export async function myField(deps: Pick<RequestsDeps, "chain" | "me">): Promise<MyField> {
  if (deps.me.kind !== "business") return { ok: false, reason: "not_business" };
  if (deps.me.name === null) return { ok: false, reason: "no_name" };
  const [owner, info] = await Promise.all([readOwnerOf(deps.chain, deps.me.name, { fresh: true }), readNameInfo(deps.chain, deps.me.name, { fresh: true })]);
  if (!owner.ok || !info.ok) return { ok: false, reason: (!owner.ok && owner.reason === "not_deployed") || (!info.ok && info.reason === "not_deployed") ? "not_live" : "unreadable" };
  if (owner.value !== deps.me.address || info.value === null) return { ok: false, reason: "not_held" };
  if (info.value.kind !== "business") return { ok: false, reason: "not_business" };
  return { ok: true, code: info.value.fieldOfWorkCode, field: info.value.fieldOfWork };
}

/**
 * One page of a field's requests, newest first. Closed, removed and expired ones are left out (and
 * counted in `hidden`); one that does not read, or whose words do not decode, is a gap at its place.
 */
export async function readFieldPage(deps: Pick<RequestsDeps, "chain" | "session">, fieldCode: number, before?: number): Promise<{ ok: true; page: BoardPage } | { ok: false; reason: string }> {
  const height = await deps.chain.explorer.latestHeight({ fresh: true });
  if (!height.ok) return { ok: false, reason: "unreadable" };
  const page = await readFieldRequests(deps.chain, fieldCode, { size: PAGE_SIZE, ...(before !== undefined ? { before } : {}) });
  if (!page.ok) return { ok: false, reason: page.reason === "not_deployed" ? "not_live" : page.reason };
  const kept = await loadKept(deps.session);
  const answered = kept.ok ? kept.kept.answered : [];
  const rows: BoardRow[] = [];
  let hidden = 0;
  for (const e of page.value.entries) {
    if (e.kind === "gap") {
      rows.push({ kind: "gap", index: e.index, reason: e.reason });
      continue;
    }
    const r: ChainRequest = e.item;
    if (!takesAnswers(r, height.value)) {
      hidden++;
      continue;
    }
    const text = await readRequestBody(r.body);
    if (!text.ok) {
      rows.push({ kind: "gap", index: e.index, reason: "unreadable_words" });
      continue;
    }
    const id = r.id.toString();
    rows.push({ kind: "request", id, text: text.value, fieldOfWork: FIELDS_OF_WORK.byCode(r.fieldOfWork)?.key ?? null, postedAt: r.postedAt, expiresAt: r.expiresAt, answered: answered.find((a) => a.request === id) ?? null });
  }
  return { ok: true, page: { rows, hidden, total: page.value.total, next: page.value.next, height: height.value } };
}

/**
 * A request id as the list reads give it: decimal with no leading zero (the one way the chain
 * package writes a field), below 2^248. Null for any other text, so one request has one id here,
 * and the ids kept in the vault (answered, mine) are compared with the same text.
 */
export function canonicalRequestId(id: string): bigint | null {
  if (!/^(0|[1-9][0-9]{0,79})$/.test(id)) return null;
  const n = BigInt(id);
  return isRequestId(n) ? n : null;
}

/** One request read fresh, with its words, or why not. The id must be canonical, as the list reads give it. */
export async function readOneRequest(deps: Pick<RequestsDeps, "chain">, id: string): Promise<{ ok: true; request: ChainRequest; text: RequestText; height: number } | { ok: false; reason: string }> {
  const n = canonicalRequestId(id);
  if (n === null) return { ok: false, reason: "bad_id" };
  const [r, height] = await Promise.all([readRequest(deps.chain, n, { fresh: true }), deps.chain.explorer.latestHeight({ fresh: true })]);
  if (!r.ok) return { ok: false, reason: r.reason === "not_deployed" ? "not_live" : r.reason };
  if (r.value === null) return { ok: false, reason: "no_request" };
  if (!height.ok) return { ok: false, reason: "unreadable" };
  const text = await readRequestBody(r.value.body);
  if (!text.ok) return { ok: false, reason: "unreadable_words" };
  return { ok: true, request: r.value, text: text.value, height: height.value };
}

// ---- The business: answering ------------------------------------------------------------------

export type AnswerRefusal = AnswerTextProblem | "not_business" | "no_name" | "not_held" | "not_live" | "unreadable" | "outside_field" | "already_answered" | "no_request" | "closed" | "expired" | "bad_answer_key" | "too_long" | "full";

/**
 * Answers one request, once. Every check that can be made before signing is made here; the
 * program makes them again on chain.
 */
export async function answerRequest(deps: RequestsDeps, id: string, typed: string, onStage?: (stage: SendStage) => void): Promise<Sent> {
  return held(deps, answerLock(id), () => answerRequestHeld(deps, id, typed, onStage));
}

async function answerRequestHeld(deps: RequestsDeps, id: string, typed: string, onStage?: (stage: SendStage) => void): Promise<Sent> {
  if (deps.me.kind !== "business") return { ok: false, reason: "not_business" };
  if (deps.me.name === null) return { ok: false, reason: "no_name" };
  const from = deps.me.name;
  const text = cleanAnswerText(typed);
  if (!text.ok) return { ok: false, reason: text.reason };
  const before = await loadKept(deps.session);
  if (!before.ok) return before;
  if (before.kept.answered.some((a) => a.request === id && (a.state !== "failed" || a.mayHaveLanded))) return { ok: false, reason: "already_answered" };
  const read = await readOneRequest(deps, id);
  if (!read.ok) return { ok: false, reason: read.reason === "unreadable_words" ? "unreadable" : read.reason };
  const req = read.request;
  if (req.stored !== "open") return { ok: false, reason: "closed" };
  if (!takesAnswers(req, read.height)) return { ok: false, reason: "expired" };
  const field = await myField(deps);
  if (!field.ok) return { ok: false, reason: field.reason };
  if (field.code !== req.fieldOfWork) return { ok: false, reason: "outside_field" };
  const given = await readAnswer(deps.chain, req.id, deps.me.address, { fresh: true });
  if (!given.ok) return { ok: false, reason: "unreadable" };
  if (given.value !== null) {
    await change(deps.session, (k) => ({ kept: withAnswered(k, { request: id, title: read.text.title, state: "on_chain", problem: null, sealed: null, mayHaveLanded: true, at: deps.now() }), value: null }));
    return { ok: false, reason: "already_answered" };
  }
  const sealed = await sealAnswer({ request: req.id, answerKey: req.answerKey, from, text: text.text });
  if (!sealed.ok) return { ok: false, reason: sealed.reason === "bad_name" ? "no_name" : sealed.reason };
  const call = answerRequestInputs(req.id, sealed.reply);
  if (!call.ok) return { ok: false, reason: "too_long" };
  const entry: Answered = { request: id, title: read.text.title, state: "asking", problem: null, sealed: toBase64Url(sealed.reply), mayHaveLanded: false, at: deps.now() };
  const kept = await change(deps.session, (k) => {
    if (k.answered.some((a) => a.request === id && (a.state !== "failed" || a.mayHaveLanded))) return { refused: "already_answered" };
    if (k.answered.length >= MAX_ANSWERED) return { refused: "full" };
    return { kept: withAnswered(k, entry), value: null };
  });
  if (!kept.ok) return kept;
  return sendAnswer(deps, entry, call.value, onStage);
}

async function sendAnswer(deps: RequestsDeps, entry: Answered, call: Parameters<RequestsPort["send"]>[0], onStage?: (stage: SendStage) => void): Promise<Sent> {
  const outcome = await deps.port.send(call, quiet(onStage));
  const s = stateOf(outcome);
  const done = await change(deps.session, (k) => {
    const now = k.answered.find((a) => a.request === entry.request);
    if (!now) return { kept: k, value: null };
    // Once on chain the sealed bytes go: nothing kept here opens them, and nothing needs to send them again.
    return { kept: withAnswered(k, { ...now, state: s.state, problem: s.problem, sealed: s.state === "on_chain" ? null : now.sealed, mayHaveLanded: now.mayHaveLanded || s.maybe }), value: null };
  });
  if (!done.ok) return done;
  return { ok: true, id: entry.request, outcome };
}

/** Marks a kept answer with what the chain says of it. */
async function settleAnswer(deps: RequestsDeps, id: string, to: Pick<Answered, "state" | "problem" | "mayHaveLanded">): Promise<void> {
  await change(deps.session, (k) => {
    const now = k.answered.find((a) => a.request === id);
    return now ? { kept: withAnswered(k, { ...now, ...to, sealed: to.state === "on_chain" ? null : now.sealed }), value: null } : { kept: k, value: null };
  });
}

/**
 * Sends a kept answer again: the same sealed bytes, never a second seal. Every check answerRequest
 * makes is made again first, so nothing is signed for an answer the program would refuse: one
 * already on chain (it landed while its result was lost, or came from another device) is marked so
 * and not sent; a request that is closed, removed, ended or outside this business's field is refused.
 */
export async function retryAnswer(deps: RequestsDeps, id: string, onStage?: (stage: SendStage) => void): Promise<Sent> {
  return held(deps, answerLock(id), () => retryAnswerHeld(deps, id, onStage));
}

async function retryAnswerHeld(deps: RequestsDeps, id: string, onStage?: (stage: SendStage) => void): Promise<Sent> {
  if (deps.me.kind !== "business") return { ok: false, reason: "not_business" };
  if (deps.me.name === null) return { ok: false, reason: "no_name" };
  const before = await loadKept(deps.session);
  if (!before.ok) return before;
  const was = before.kept.answered.find((x) => x.request === id);
  if (!was || was.state === "on_chain" || was.sealed === null) return { ok: false, reason: "no_entry" };
  const n = canonicalRequestId(id);
  if (n === null) return { ok: false, reason: "damaged" };
  const given = await readAnswer(deps.chain, n, deps.me.address, { fresh: true });
  if (!given.ok) return { ok: false, reason: given.reason === "not_deployed" ? "not_live" : "unreadable" };
  if (given.value !== null) {
    await settleAnswer(deps, id, { state: "on_chain", problem: null, mayHaveLanded: true });
    return { ok: false, reason: "already_answered" };
  }
  const read = await readOneRequest(deps, id);
  if (!read.ok) return { ok: false, reason: read.reason === "unreadable_words" ? "unreadable" : read.reason };
  const ended = read.request.stored !== "open" ? "closed" : !takesAnswers(read.request, read.height) ? "expired" : null;
  if (ended) {
    // Not on chain, and the request takes no more answers, now or later: nothing kept can land, so it may be given up.
    await settleAnswer(deps, id, { state: "failed", problem: null, mayHaveLanded: false });
    return { ok: false, reason: ended };
  }
  const field = await myField(deps);
  if (!field.ok) return { ok: false, reason: field.reason };
  if (field.code !== read.request.fieldOfWork) return { ok: false, reason: "outside_field" };
  const ready = await change<Answered>(deps.session, (k) => {
    const a = k.answered.find((x) => x.request === id);
    if (!a || a.state === "on_chain" || a.sealed === null) return { refused: "no_entry" };
    // Another tab marked it "asking", or ended a try, after this one read it: that tab is sending it.
    if (a.state !== was.state || a.mayHaveLanded !== was.mayHaveLanded) return { refused: "in_progress" };
    // An entry left "asking" was handed to Shield and its result lost: it may still land.
    const asking: Answered = { ...a, state: "asking", problem: null, mayHaveLanded: a.mayHaveLanded || a.state === "asking" };
    return { kept: withAnswered(k, asking), value: asking };
  });
  if (!ready.ok) return ready;
  const reply = fromBase64Url(ready.value.sealed);
  if (!reply) return { ok: false, reason: "damaged" };
  const call = answerRequestInputs(BigInt(id), reply);
  if (!call.ok) return { ok: false, reason: "damaged" };
  return sendAnswer(deps, ready.value, call.value, onStage);
}

/** Forgets an answer that surely never reached the chain, so the request can be answered afresh. One still "asking" is kept. */
export async function giveUpAnswer(deps: RequestsDeps, id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  return held(deps, answerLock(id), () => giveUpAnswerHeld(deps, id));
}

async function giveUpAnswerHeld(deps: RequestsDeps, id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const done = await change(deps.session, (k) => {
    const a = k.answered.find((x) => x.request === id);
    if (!a) return { kept: k, value: null };
    if (mayHaveLanded(a)) return { refused: "may_have_landed" };
    return { kept: withoutAnswered(k, id), value: null };
  });
  return done.ok ? { ok: true } : done;
}
