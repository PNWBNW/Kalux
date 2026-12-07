// A private request: for something sensitive, the customer picks businesses and sends each one the
// request through the existing messages flow. Nothing goes on the board, and the requests program
// is never called.
//
// How, using only the messages folder's exported functions (nothing there is changed):
//
//   1. For each business, `startConversation` by its registered name (or the one already held).
//   2. If the two are not yet connected, `sayHello` with a fixed line that says a private request
//      follows. The hello is signed in Shield and names the customer's account as its sender: the
//      business sees which account it came from. It carries no word of the request: a hello is not
//      sealed (there is no pair key yet), and Shield's proving service sees it in plain.
//   3. Once the business has answered the hello (the conversation is connected), `sendText` sends
//      the request's words, sealed under the conversation's pair key (P-256 and ML-KEM-768
//      together), so only that business can read them. `forwardPrivate` does this for every
//      business whose answer has arrived; the page runs it after reading new letters.
//
// A request can go to at most ten businesses at once. Each one is its own conversation, its own
// approvals and its own fees, and each business sees only its own copy.

import { type ChainContext, readFieldListings } from "@kalux/chain";
import { FIELDS_OF_WORK, type LocalId, type Name, normalizeName, validateRequest, type RequestInput } from "@kalux/core";
import { toBase64Url } from "@kalux/crypto";
import { loadBook } from "../messages/service";
import { type Deps as MessagesDeps, sayHello, sendText, startConversation } from "../messages/service";
import { type PrivateRequest, type PrivateTo, MAX_PRIVATE, MAX_PRIVATE_TO, REQUESTS_COLLECTION, parseKept, withPrivate } from "./kept";
import type { RequestsDeps } from "./service";
import { checkChainNames, trustOf } from "../account/chain_names";

/** The hello's line: it says a request follows, and nothing of what it is. */
export const PRIVATE_HELLO_LINE = "I have a private request for you. Its words follow, sealed, once you answer this hello.";

/** The text message that carries a private request, sealed in the conversation. */
export function privateRequestText(r: Pick<PrivateRequest, "title" | "fieldOfWork" | "area" | "description">): string {
  const field = FIELDS_OF_WORK.byKey(r.fieldOfWork)?.label ?? r.fieldOfWork;
  return `Private request: ${r.title}\nField of work: ${field}\nArea: ${r.area}\n\n${r.description}`;
}

export type PrivateRefusal = "bad_request" | "no_businesses" | "too_many" | "bad_name" | "full" | "damaged" | "no_name";

type Deps = Pick<RequestsDeps, "session" | "now" | "random">;

async function update(deps: Deps, fn: (p: PrivateRequest) => PrivateRequest | null, id: string): Promise<PrivateRequest | null> {
  return deps.session.transaction(async (tx) => {
    const kept = parseKept(await tx.read(REQUESTS_COLLECTION));
    if (kept === null) return null;
    const now = kept.private.find((p) => p.id === id);
    if (!now) return null;
    const next = fn(now);
    if (next === null) return now;
    tx.write(REQUESTS_COLLECTION, withPrivate(kept, next));
    return next;
  });
}

const setTo = (p: PrivateRequest, i: number, to: PrivateTo): PrivateRequest => ({ ...p, to: p.to.map((t, j) => (j === i ? to : t)) });

/**
 * Sends a request privately to each business named. The request and where each copy is are kept
 * first; then each business is taken in turn: its conversation started, and its hello or (when the
 * two are already connected) the request itself sent. Never touches the board.
 */
export async function sendPrivately(deps: Deps, messages: MessagesDeps, input: RequestInput, typedNames: readonly string[]): Promise<{ ok: true; request: PrivateRequest } | { ok: false; reason: PrivateRefusal | string }> {
  const checked = validateRequest(input);
  if (!checked.ok) return { ok: false, reason: "bad_request" };
  const names: Name[] = [];
  for (const typed of typedNames) {
    const n = normalizeName(typed);
    if (!n.ok) return { ok: false, reason: "bad_name" };
    if (!names.includes(n.value)) names.push(n.value);
  }
  if (names.length === 0) return { ok: false, reason: "no_businesses" };
  if (names.length > MAX_PRIVATE_TO) return { ok: false, reason: "too_many" };
  const r = checked.value;
  const request: PrivateRequest = {
    id: toBase64Url(deps.random(16)),
    fieldOfWork: r.fieldOfWork,
    title: r.title,
    area: r.area,
    description: r.description,
    to: names.map((name) => ({ name, conversationId: null, state: "start", problem: null })),
    at: deps.now(),
  };
  const kept = await deps.session.transaction(async (tx) => {
    const k = parseKept(await tx.read(REQUESTS_COLLECTION));
    if (k === null) return "damaged" as const;
    if (k.private.length >= MAX_PRIVATE) return "full" as const;
    tx.write(REQUESTS_COLLECTION, withPrivate(k, request));
    return null;
  });
  if (kept) return { ok: false, reason: kept };
  let now = request;
  for (let i = 0; i < now.to.length; i++) now = await advance(deps, messages, now, i);
  return { ok: true, request: now };
}

/** Moves one business's copy one step on: start the conversation, say hello, or send the words. */
async function advance(deps: Deps, messages: MessagesDeps, p: PrivateRequest, i: number): Promise<PrivateRequest> {
  let to = p.to[i] as PrivateTo;
  if (to.state === "sent" || to.state === "refused") return p;
  let conversationId: LocalId | null = to.conversationId;
  if (conversationId === null) {
    // Only a business's name: a private request is for businesses the customer picks.
    const owner = await messages.lookup(to.name);
    if (owner === "unreadable") return (await update(deps, (now) => setTo(now, i, { ...to, state: "failed", problem: "unreadable" }), p.id)) ?? p;
    if (owner === null || owner.kind !== "business") return (await update(deps, (now) => setTo(now, i, { ...to, state: "refused", problem: owner === null ? "not_found" : "not_a_business" }), p.id)) ?? p;
    const started = await startConversation(messages, to.name);
    if (!started.ok) return (await update(deps, (now) => setTo(now, i, { ...to, state: "refused", problem: started.reason }), p.id)) ?? p;
    conversationId = started.id;
    to = { ...to, conversationId };
    p = (await update(deps, (now) => setTo(now, i, to), p.id)) ?? setTo(p, i, to);
  }
  const book = await loadBook(messages.session);
  if (!book.ok) return p;
  const c = book.book.conversations.get(conversationId);
  if (!c) return (await update(deps, (now) => setTo(now, i, { ...to, state: "refused", problem: "no_conversation" }), p.id)) ?? p;
  if (c.hello.status === "connected") {
    const sent = await sendText(messages, conversationId, privateRequestText(p));
    const landed = sent.ok && sent.outcome.kind === "on_chain";
    const problem = sent.ok ? (sent.outcome.kind === "not_sent" ? sent.outcome.problem : sent.outcome.kind === "maybe" ? "uncertain" : null) : sent.reason;
    return (await update(deps, (now) => setTo(now, i, { ...to, state: landed ? "sent" : "failed", problem: landed ? null : problem }), p.id)) ?? p;
  }
  if (c.hello.status === "blocked") return (await update(deps, (now) => setTo(now, i, { ...to, state: "refused", problem: "blocked" }), p.id)) ?? p;
  if (to.state === "hello") return p; // waiting for their answer
  // Strangers, or they said hello first: this hello is the offer, or the answer to theirs.
  const hello = await sayHello(messages, conversationId, PRIVATE_HELLO_LINE);
  const landed = hello.ok && hello.outcome.kind === "on_chain";
  const problem = hello.ok ? (hello.outcome.kind === "not_sent" ? hello.outcome.problem : hello.outcome.kind === "maybe" ? "uncertain" : null) : hello.reason;
  const next = (await update(deps, (now) => setTo(now, i, { ...to, state: landed ? "hello" : "failed", problem: landed ? null : problem }), p.id)) ?? p;
  // Answering their hello connects the two at once: the words can go now.
  if (landed) {
    const after = await loadBook(messages.session);
    if (after.ok && after.book.conversations.get(conversationId)?.hello.status === "connected") return advance(deps, messages, next, i);
  }
  return next;
}

/**
 * For every private request, moves each business's copy on: a hello that failed is tried again, and
 * a business that has answered the hello gets the request's words. Run after reading new letters.
 */
export async function forwardPrivate(deps: Deps, messages: MessagesDeps): Promise<{ ok: true; sent: number } | { ok: false; reason: string }> {
  const kept = await deps.session.transaction(async (tx) => parseKept(await tx.read(REQUESTS_COLLECTION)));
  if (kept === null) return { ok: false, reason: "damaged" };
  let sent = 0;
  for (const p of kept.private) {
    let now = p;
    for (let i = 0; i < now.to.length; i++) {
      const was = now.to[i]?.state;
      now = await advance(deps, messages, now, i);
      if (was !== "sent" && now.to[i]?.state === "sent") sent++;
    }
  }
  return { ok: true, sent };
}

/**
 * Businesses to pick from, out of the directory's listings in one field of work: the newest page,
 * only listings still listed, taking clients, and whose name its poster still holds. One bad
 * listing is skipped, never the page. Each name once.
 */
export async function businessesInField(chain: ChainContext, fieldCode: number, size = 20): Promise<{ ok: true; names: Name[]; keptBack: number } | { ok: false; reason: string }> {
  const page = await readFieldListings(chain, fieldCode, { size });
  if (!page.ok) return { ok: false, reason: page.reason === "not_deployed" ? "not_live" : page.reason };
  const items = page.value.entries.flatMap((e) => (e.kind === "item" ? [e.item] : []));
  await checkChainNames(chain, items.map((l) => ({ name: l.business, account: l.key.poster })));
  const names: Name[] = [];
  const refused = new Set<string>();
  for (const l of items) {
    if (l.stored !== "listed" || !l.takingClients || l.businessName !== "held") continue;
    // A name this app keeps back is left out of the list to pick from, as from the directory (D14).
    if (trustOf(l.business, l.key.poster) === "refused") {
      refused.add(l.business);
      continue;
    }
    const n = normalizeName(l.business);
    if (n.ok && !names.includes(n.value)) names.push(n.value);
  }
  return { ok: true, names, keptBack: refused.size };
}

export type { PrivateRequest, PrivateTo };
