// A private opportunity: a business picks up to ten other businesses and sends each one an
// opportunity through the messages flow, as a private request does (app/src/requests/private.ts).
// Nothing goes on the board, the opportunities program is never called, and nothing public names
// the opportunity or the businesses it went to.
//
// How, using only the messages folder's exported functions (nothing there is changed):
//
//   1. Before anything is handed to Shield, the opportunity and the businesses picked are kept in
//      the vault (`opportunity_private`, private_kept.ts), each business at "start".
//   2. For each business: its name is looked up in the names program and refused unless an account
//      other than this one holds it as a business and this app does not keep the name back; then
//      `startConversation` by that name (or the one already held).
//   3. If the two are not yet connected, `sayHello` with a fixed line that says a private
//      opportunity follows. The hello is signed in Shield and names this business's account as its
//      sender, and it is sent with a private fee (the letters port). It carries no word of the
//      opportunity: a hello is not sealed (there is no pair key yet), and Shield's proving service
//      sees it in plain. The hello's keys are kept in the vault before Shield is asked (messages).
//   4. Once the business has answered the hello (the conversation is connected), the opportunity's
//      words go as one text message, sealed under the conversation's pair key (P-256 and
//      ML-KEM-768 together), so only that business can read them. The message's id is written into
//      this collection in the same vault transaction that queues it in the outbox, before Shield is
//      asked, so a reload, a lock or a second tab sends that same message again and never a second.
//      `forwardPrivate` does this for every business whose answer has arrived; it reads new letters
//      first.
//
// Each business is its own conversation, its own approvals and its own fees, and sees only its own
// copy. A send that failed is sent again by `forwardPrivate` (the hello as it was kept, the words as
// the same message); `giveUpPrivate` stops one business's copy, as the messages flow gives up an
// entry.

import { type ChainContext, LETTERS_PROGRAM, NAMES_PROGRAM, programTable, readFieldListings, readListingBoardPage } from "@kalux/chain";
import {
  type AmountCurrency,
  FIELDS_OF_WORK,
  type LocalId,
  type Name,
  OPPORTUNITY_DIRECTIONS,
  OPPORTUNITY_KINDS,
  OPPORTUNITY_PLACES,
  type Opportunity,
  VALUE_TYPES,
  cleanBlock,
  formatAmount,
  isAcceptedCurrency,
  normalizeName,
  opportunityFieldCode,
} from "@kalux/core";
import { fromBase64Url, toBase64Url } from "@kalux/crypto";
import type { VaultSession } from "@kalux/vault";
import { checkChainName, checkChainNames, exemptionKnown, trustOf } from "../account/chain_names";
import type { Me } from "../messages/incoming";
import type { OutboxEntry } from "../messages/outbox";
import { type Deps as MessagesDeps, deliver, giveUp, loadBook, refresh, sayHello, sendMessage, startConversation } from "../messages/service";
import { isOpportunity, MAX_PRIVATE, MAX_PRIVATE_TO, PRIVATE_COLLECTION, type PrivateKept, type PrivateOpportunity, type PrivateTo, parsePrivate, withPrivate } from "./private_kept";

export { MAX_PRIVATE, MAX_PRIVATE_TO, PRIVATE_COLLECTION };
export type { PrivateKept, PrivateOpportunity, PrivateTo };

/** The hello's line: it says an opportunity follows, and nothing of what it is. */
export const PRIVATE_OPPORTUNITY_HELLO_LINE = "I have a private opportunity for your business. Its words follow, sealed, once you answer this hello.";

export type PrivateDeps = {
  readonly session: Pick<VaultSession, "transaction">;
  readonly me: Me;
  /** Where the names and letters programs are read from (and whether they are in the table). */
  readonly chain: ChainContext;
  readonly now: () => number;
  readonly random: (length: number) => Uint8Array;
};

/** Why nothing was kept or sent. Each is decided before anything is handed to Shield. */
export type PrivateRefusal = "not_live" | "not_a_business" | "bad_opportunity" | "no_businesses" | "too_many" | "bad_name" | "own_name" | "bad_id" | "changed" | "full" | "damaged";

/** Why one business's copy cannot go. Kept on the copy; nothing was sent to that business. */
export type CopyRefusal = "not_held" | "not_a_business" | "own_name" | "refused_name" | "reserved" | "blocked" | "no_conversation" | "bad_name" | "name_moved";

/** Whether the letters program and the names program it relies on are both in the table. */
export function privateLive(chain: ChainContext): boolean {
  const table = chain.table ?? programTable(chain.explorer.network);
  return table[LETTERS_PROGRAM].present && table[NAMES_PROGRAM].present;
}

/** The value as one line: "$4,000 to $6,500, for the whole job (US dollars)". Null when not shown. */
function valueLine(o: Opportunity): string | null {
  const v = o.value;
  if (v.type === "not-shown" || !isAcceptedCurrency(v.currency)) return null;
  const money = (units: number) => formatAmount(v.currency as AmountCurrency, units);
  const amount = v.min === v.max ? money(v.max) : v.min === 0 ? `up to ${money(v.max)}` : `${money(v.min)} to ${money(v.max)}`;
  const per = (VALUE_TYPES.byKey(v.type)?.label ?? "").toLowerCase();
  return `${amount}, ${per}`;
}

/** The text message that carries a private opportunity, sealed in the conversation. */
export function privateOpportunityText(o: Opportunity): string {
  const field = o.fieldOfWork === "none" ? "Any field of work" : (FIELDS_OF_WORK.byKey(o.fieldOfWork)?.label ?? o.fieldOfWork);
  const lines = [
    `Private opportunity: ${o.title}`,
    `${OPPORTUNITY_DIRECTIONS.byKey(o.direction)?.label ?? o.direction}: ${OPPORTUNITY_KINDS.byKey(o.kind)?.label ?? o.kind}`,
    `Field of work: ${field}`,
    `Place: ${OPPORTUNITY_PLACES.byKey(o.place)?.label ?? o.place}`,
  ];
  if (o.area.length > 0) lines.push(`Area: ${o.area}`);
  const value = valueLine(o);
  if (value !== null) lines.push(`Value: ${value}`);
  return cleanBlock(`${lines.join("\n")}\n\n${o.description}`);
}

// ---- The collection --------------------------------------------------------------------------

export type PrivateRead = { readonly ok: true; readonly kept: PrivateKept } | { readonly ok: false; readonly reason: "damaged" };

/** The private opportunities kept, read once. Nothing is written. */
export async function loadPrivate(session: PrivateDeps["session"]): Promise<PrivateRead> {
  return session.transaction(async (tx) => {
    const kept = parsePrivate(await tx.read(PRIVATE_COLLECTION));
    return kept === null ? { ok: false as const, reason: "damaged" as const } : { ok: true as const, kept };
  });
}

/** Changes one business's copy in one transaction, as it is in the vault now. Null when it is not there. */
async function setCopy(session: PrivateDeps["session"], id: string, name: Name, fn: (to: PrivateTo) => PrivateTo): Promise<PrivateTo | null> {
  return session.transaction(async (tx) => {
    const kept = parsePrivate(await tx.read(PRIVATE_COLLECTION));
    const p = kept?.sent.find((x) => x.id === id);
    const now = p?.to.find((t) => t.name === name);
    if (!kept || !p || !now) return null;
    const next = fn(now);
    if (next !== now) tx.write(PRIVATE_COLLECTION, withPrivate(kept, { ...p, to: p.to.map((t) => (t.name === name ? next : t)) }));
    return next;
  });
}

const copyOf = async (session: PrivateDeps["session"], id: string, name: Name): Promise<{ p: PrivateOpportunity; to: PrivateTo } | null> => {
  const read = await loadPrivate(session);
  const p = read.ok ? read.kept.sent.find((x) => x.id === id) : undefined;
  const to = p?.to.find((t) => t.name === name);
  return p && to ? { p, to } : null;
};

const problemOf = (reason: string): string => (reason.length > 0 && reason.length <= 40 ? reason : "unexpected");

// ---- Sending ---------------------------------------------------------------------------------

/** Whether two kept opportunities are the same words and facts. */
const sameOpportunity = (a: Opportunity, b: Opportunity): boolean =>
  a.title === b.title &&
  a.area === b.area &&
  a.description === b.description &&
  a.fieldOfWork === b.fieldOfWork &&
  a.kind === b.kind &&
  a.direction === b.direction &&
  a.place === b.place &&
  a.value.type === b.value.type &&
  a.value.currency === b.value.currency &&
  a.value.min === b.value.min &&
  a.value.max === b.value.max;

/**
 * Sends an opportunity privately to each business named. Refused before anything is kept when the
 * programs are absent, this account is not a business, the opportunity does not check, no name or
 * more than ten are given, a name is not a name, or a name is this business's own. Then the
 * opportunity and where each copy is are kept, and each business is taken in turn. Never touches
 * the board.
 *
 * `id`, when given, is this attempt's own id (base64url of 16 bytes), made once by the page. A
 * second call with the same id, after the first stopped part way (a lookup threw, the vault
 * locked), keeps nothing new: it moves on the copies already kept under that id, so the words never
 * go twice. It is refused as "changed" when the words or the names differ from what was kept.
 */
export async function sendPrivately(
  deps: PrivateDeps,
  messages: MessagesDeps,
  opportunity: Opportunity,
  typedNames: readonly string[],
  id?: string,
): Promise<{ ok: true; sent: PrivateOpportunity } | { ok: false; reason: PrivateRefusal }> {
  if (!privateLive(deps.chain)) return { ok: false, reason: "not_live" };
  if (deps.me.kind !== "business") return { ok: false, reason: "not_a_business" };
  if (id !== undefined && fromBase64Url(id)?.length !== 16) return { ok: false, reason: "bad_id" };
  if (!isOpportunity(opportunity)) return { ok: false, reason: "bad_opportunity" };
  const names: Name[] = [];
  for (const typed of typedNames) {
    if (typed.trim() === "") continue;
    const n = normalizeName(typed);
    if (!n.ok) return { ok: false, reason: "bad_name" };
    if (n.value === deps.me.name) return { ok: false, reason: "own_name" };
    if (!names.includes(n.value)) names.push(n.value);
  }
  if (names.length === 0) return { ok: false, reason: "no_businesses" };
  if (names.length > MAX_PRIVATE_TO) return { ok: false, reason: "too_many" };
  const sent: PrivateOpportunity = {
    id: id ?? toBase64Url(deps.random(16)),
    opportunity,
    to: names.map((name) => ({ name, conversationId: null, state: "start", words: null, problem: null })),
    at: deps.now(),
  };
  const refused = await deps.session.transaction(async (tx) => {
    const k = parsePrivate(await tx.read(PRIVATE_COLLECTION));
    if (k === null) return "damaged" as const;
    const before = k.sent.find((x) => x.id === sent.id);
    if (before) {
      // The same attempt again: nothing new is kept, and the copies already kept move on.
      const same = sameOpportunity(before.opportunity, opportunity) && before.to.length === names.length && before.to.every((t, i) => t.name === names[i]);
      return same ? null : ("changed" as const);
    }
    if (k.sent.length >= MAX_PRIVATE) return "full" as const;
    tx.write(PRIVATE_COLLECTION, withPrivate(k, sent));
    return null;
  });
  if (refused) return { ok: false, reason: refused };
  for (const to of sent.to) await advance(deps, messages, sent.id, to.name);
  const after = await loadPrivate(deps.session);
  return { ok: true, sent: (after.ok ? after.kept.sent.find((x) => x.id === sent.id) : undefined) ?? sent };
}

/**
 * Whether a name may get a copy: held, by an account other than this one, as a business, and not a
 * name this app keeps back. "unreadable" when the names program could not be read (tried again
 * later); the account that holds it when it may.
 */
async function checkCopy(
  deps: PrivateDeps,
  messages: MessagesDeps,
  name: Name,
): Promise<{ ok: true; account: string } | { ok: false; refused: CopyRefusal } | { ok: false; failed: "unreadable" }> {
  if (name === deps.me.name) return { ok: false, refused: "own_name" };
  const owner = await messages.lookup(name);
  if (owner === "unreadable") return { ok: false, failed: "unreadable" };
  if (owner === null) return { ok: false, refused: "not_held" };
  if (owner.address === deps.me.address) return { ok: false, refused: "own_name" };
  if (owner.kind !== "business") return { ok: false, refused: "not_a_business" };
  if ((await checkChainName(deps.chain, name, owner.address)) === "refused") {
    // Refused for good only when the names program was read; a read that failed is tried again.
    return exemptionKnown(name, owner.address) ? { ok: false, refused: "refused_name" } : { ok: false, failed: "unreadable" };
  }
  return { ok: true, account: owner.address };
}

/** Moves one business's copy one step on: check and start the conversation, say hello, or send the words. */
async function advance(deps: PrivateDeps, messages: MessagesDeps, id: string, name: Name, again = true): Promise<void> {
  const found = await copyOf(deps.session, id, name);
  if (!found) return;
  const { p } = found;
  let to = found.to;
  if (to.state === "sent" || to.state === "refused" || to.state === "given_up") return;
  const set = (state: PrivateTo["state"], problem: string | null, extra: Partial<PrivateTo> = {}) =>
    setCopy(deps.session, id, name, (now) => (now.state === "given_up" || now.state === "sent" ? now : { ...now, ...extra, state, problem }));

  // The account that holds the name now, once checked in this call. Nothing new (a hello or the
  // words) goes in a conversation unless its account is that one: a conversation kept under the
  // name may have been made while another account held it.
  let holder: string | null = null;
  const heldBy = async (account: string | null): Promise<boolean> => {
    if (holder === null) {
      const checked = await checkCopy(deps, messages, name);
      if (!checked.ok) {
        await ("refused" in checked ? set("refused", checked.refused) : set("failed", checked.failed));
        return false;
      }
      holder = checked.account;
    }
    if (account === holder) return true;
    await set("refused", "name_moved");
    return false;
  };

  if (to.conversationId === null) {
    const checked = await checkCopy(deps, messages, name);
    if (!checked.ok) {
      await ("refused" in checked ? set("refused", checked.refused) : set("failed", checked.failed));
      return;
    }
    holder = checked.account;
    const started = await startConversation(messages, name);
    if (!started.ok) {
      const temporary = started.reason === "unreadable" || started.reason === "full";
      await set(temporary ? "failed" : "refused", problemOf(started.reason === "not_found" ? "not_held" : started.reason));
      return;
    }
    // startConversation hands back a conversation already kept under this name when there is one.
    const held = await loadBook(messages.session);
    if (!held.ok) {
      await set("failed", "damaged");
      return;
    }
    if (!(await heldBy(held.book.conversations.get(started.id)?.them.address ?? null))) return;
    const conversationId: LocalId = started.id;
    const next = await setCopy(deps.session, id, name, (now) => (now.conversationId === null ? { ...now, conversationId } : now));
    if (!next) return;
    to = next;
  }
  const conversationId = to.conversationId as LocalId;
  const book = await loadBook(messages.session);
  if (!book.ok) {
    await set("failed", "damaged");
    return;
  }
  const c = book.book.conversations.get(conversationId);
  if (!c) {
    await set("refused", "no_conversation");
    return;
  }

  // The words were queued already: on chain, waiting in the outbox, or given up in the conversation.
  if (to.words !== null) {
    const words = to.words;
    if (c.messages.some((m) => m.message.id === words)) {
      await set("sent", null);
      return;
    }
    const entry = book.book.outbox.entries.find((e) => e.id === words);
    if (!entry || entry.status === "given_up") {
      await set("given_up", entry ? "uncertain" : "given_up_in_thread");
      return;
    }
    const d = await deliver(messages, entry.id);
    if (!d.ok) {
      if (d.reason !== "in_progress") await set("failed", problemOf(d.reason));
      return;
    }
    await (d.outcome.kind === "on_chain" ? set("sent", null) : set("failed", d.outcome.kind === "not_sent" ? d.outcome.problem : "uncertain"));
    return;
  }

  if (c.hello.status === "blocked") {
    await set("refused", "blocked");
    return;
  }
  if (c.hello.status === "connected") {
    if (await heldBy(c.them.address)) await sendWords(deps, messages, p, name, conversationId, set);
    return;
  }
  if (c.hello.status === "requested" && c.hello.by === "me") {
    // Our hello is on chain: the words wait for their answer.
    if (to.state !== "hello") await set("hello", null);
    return;
  }
  // Strangers, or they said hello first: this hello is the offer, or the answer to theirs.
  if (!(await heldBy(c.them.address))) return;
  const hello = await sayHello(messages, conversationId, PRIVATE_OPPORTUNITY_HELLO_LINE);
  if (!hello.ok) {
    if (hello.reason !== "in_progress") await set("failed", problemOf(hello.reason));
    return;
  }
  if (hello.outcome.kind !== "on_chain") {
    await set("failed", hello.outcome.kind === "not_sent" ? hello.outcome.problem : "uncertain");
    return;
  }
  await set("hello", null);
  // Answering their hello connects the two at once: the words can go now.
  if (again) {
    const after = await loadBook(messages.session);
    if (after.ok && after.book.conversations.get(conversationId)?.hello.status === "connected") await advance(deps, messages, id, name, false);
  }
}

/**
 * Queues the words as one text message and hands it to Shield. The message's id is written into
 * this collection inside the messages' own vault transaction, before the outbox entry is written
 * and before Shield is asked; a copy that has words already (another tab queued them) is left.
 */
async function sendWords(
  deps: PrivateDeps,
  messages: MessagesDeps,
  p: PrivateOpportunity,
  name: Name,
  conversationId: LocalId,
  set: (state: PrivateTo["state"], problem: string | null) => Promise<PrivateTo | null>,
): Promise<void> {
  const d = await sendMessage(messages, conversationId, "text", { text: privateOpportunityText(p.opportunity) }, async (tx, message) => {
    const kept = parsePrivate(await tx.read(PRIVATE_COLLECTION));
    const now = kept?.sent.find((x) => x.id === p.id);
    const to = now?.to.find((t) => t.name === name);
    if (!kept || !now || !to) return "no_copy";
    if (to.words !== null || to.state === "given_up" || to.state === "sent") return "already_queued";
    tx.write(PRIVATE_COLLECTION, withPrivate(kept, { ...now, to: now.to.map((t) => (t.name === name ? { ...t, words: message.id } : t)) }));
    return null;
  });
  if (!d.ok) {
    if (d.reason !== "already_queued" && d.reason !== "in_progress" && d.reason !== "no_copy") await set("failed", problemOf(d.reason));
    return;
  }
  await (d.outcome.kind === "on_chain" ? set("sent", null) : set("failed", d.outcome.kind === "not_sent" ? d.outcome.problem : "uncertain"));
}

/**
 * Reads new letters, then moves every business's copy of every private opportunity on: a hello or
 * words that failed are sent again (the same hello, the same message), and a business that has
 * answered the hello gets the words. Copies that were sent, refused or given up are left.
 */
export async function forwardPrivate(deps: PrivateDeps, messages: MessagesDeps): Promise<{ ok: true; sent: number; read: boolean } | { ok: false; reason: "damaged" | "not_live" }> {
  if (!privateLive(deps.chain)) return { ok: false, reason: "not_live" };
  const read = await refresh(messages);
  const before = await loadPrivate(deps.session);
  if (!before.ok) return before;
  for (const p of before.kept.sent) for (const to of p.to) await advance(deps, messages, p.id, to.name);
  const after = await loadPrivate(deps.session);
  if (!after.ok) return after;
  const wasSent = new Set(before.kept.sent.flatMap((p) => p.to.filter((t) => t.state === "sent").map((t) => `${p.id} ${t.name}`)));
  const sent = after.kept.sent.reduce((n, p) => n + p.to.filter((t) => t.state === "sent" && !wasSent.has(`${p.id} ${t.name}`)).length, 0);
  return { ok: true, sent, read: read.ok };
}

/**
 * Stops one business's copy. Its words still waiting in the outbox are given up as the messages
 * flow gives up an entry (words that may have landed are kept there as given up, so their place in
 * the conversation is never used again). The hello waiting in that conversation is given up too,
 * but only when this flow made it (it carries PRIVATE_OPPORTUNITY_HELLO_LINE) and no other private
 * opportunity's copy in the same conversation still waits on it; a hello typed in Messages is left.
 * The copy is kept as given up, marked "uncertain" when its words may still reach the business. A
 * copy already sent cannot be taken back.
 */
export async function giveUpPrivate(deps: PrivateDeps, messages: MessagesDeps, id: string, typedName: string): Promise<{ ok: true } | { ok: false; reason: "no_copy" | "already_sent" | "damaged" | string }> {
  const n = normalizeName(typedName);
  if (!n.ok) return { ok: false, reason: "no_copy" };
  const name = n.value;
  const read = await loadPrivate(deps.session);
  if (!read.ok) return read;
  const to = read.kept.sent.find((x) => x.id === id)?.to.find((t) => t.name === name);
  if (!to) return { ok: false, reason: "no_copy" };
  if (to.state === "sent") return { ok: false, reason: "already_sent" };
  if (to.state === "given_up" || to.state === "refused") return { ok: true };
  let maybe = false;
  if (to.conversationId !== null) {
    const book = await loadBook(messages.session);
    if (!book.ok) return { ok: false, reason: "damaged" };
    // Another private opportunity whose copy in this conversation still waits for the same hello.
    const shared = read.kept.sent.some((p) => p.id !== id && p.to.some((t) => t.conversationId === to.conversationId && (t.state === "start" || t.state === "hello" || t.state === "failed")));
    const ours = (e: OutboxEntry) => e.kind === "hello" && (e.message.body as { line?: unknown }).line === PRIVATE_OPPORTUNITY_HELLO_LINE;
    const waiting = book.book.outbox.entries.filter((e) => e.conversationId === to.conversationId && (e.id === to.words || (ours(e) && !shared)));
    for (const e of waiting) {
      if (e.kind === "message" && (e.problem === "uncertain" || e.status === "asking" || e.done > 0)) maybe = true;
      const r = await giveUp(messages, e.id);
      if (!r.ok) return r;
    }
  }
  const done = await setCopy(deps.session, id, name, (now) => (now.state === "sent" ? now : { ...now, state: "given_up", problem: maybe ? "uncertain" : null }));
  if (!done) return { ok: false, reason: "no_copy" };
  return done.state === "sent" ? { ok: false, reason: "already_sent" } : { ok: true };
}

// ---- Businesses to pick from -------------------------------------------------------------------

/**
 * Businesses to pick from, out of the directory's listings: in the opportunity's field of work, or
 * the whole directory for one open to any field. The newest page, only listings still listed,
 * taking clients, whose name its poster still holds as a business, and not this business's own.
 * A name this app keeps back is left out and counted. One bad listing is skipped, never the page.
 */
export async function businessesToPick(
  chain: ChainContext,
  me: Pick<Me, "address" | "name">,
  field: Opportunity["fieldOfWork"],
  size = 20,
): Promise<{ ok: true; names: Name[]; keptBack: number } | { ok: false; reason: string }> {
  const code = opportunityFieldCode(field);
  const page = code === 0 ? await readListingBoardPage(chain, { size }) : await readFieldListings(chain, code, { size });
  if (!page.ok) return { ok: false, reason: page.reason === "not_deployed" ? "not_live" : page.reason };
  const items = page.value.entries.flatMap((e) => (e.kind === "item" ? [e.item] : []));
  await checkChainNames(chain, items.map((l) => ({ name: l.business, account: l.key.poster })));
  const names: Name[] = [];
  const refused = new Set<string>();
  for (const l of items) {
    if (l.stored !== "listed" || !l.takingClients || l.businessName !== "held") continue;
    if (l.key.poster === me.address || l.business === me.name) continue;
    if (trustOf(l.business, l.key.poster) === "refused") {
      refused.add(l.business);
      continue;
    }
    const n = normalizeName(l.business);
    if (n.ok && !names.includes(n.value)) names.push(n.value);
  }
  return { ok: true, names, keptBack: refused.size };
}
