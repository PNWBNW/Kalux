// ---------------------------------------------------------------------------
// A conversation between two accounts, as plain data and pure functions.
//
// A conversation starts one of two ways:
//
//   hello        two accounts that have not talked say hello (hello.ts); once
//                both hellos are in, the app agrees the pair key and hands
//                this module the side it is on and where the key is kept
//   application  an applicant applies to a posting (the application exchange
//                in @kalux/crypto); the application itself travels under its
//                own key, and after it both sides talk under the pair key the
//                exchange made, each side counting from 0
//
// What a conversation holds: its id, the other party, which side this
// account is (`low` or `high`, from `sideOf`) and the reference of the pair
// key in the vault's key store (never the key), this side's next counter,
// what has been read of the other side's (slots.ts), the hello state, the
// application's state when there is one, and the messages.
//
// Every function here that changes a conversation gives back only a value
// `parseConversation` reads back: it checks every id, every time and the
// number of messages kept before it writes.
//
// Nothing here throws on what the other side sent. `receive` takes whatever
// came out of an envelope, decides, and says what it did:
//
//   added           kept, and any state machine moved
//   conflict        kept, marked, and no state machine moved: the two sides'
//                   actions crossed (see below)
//   duplicate       a slot read before, or a message id already held
//   not_yet         past the read window; it will be read when the window gets there
//   needs_page_out  the conversation holds as many messages as it may; nothing
//                   changes until `pageOut` has moved the oldest out
//   dropped         the slot is used up and the message is not kept, with a reason
//   bad_counter     not a counter at all; nothing changes
//   bad_time        the time the caller gave is not one; nothing changes
//
// Crossing. The two sides of an application act without waiting for each
// other, so one side's step can arrive after the other has moved on: a
// withdrawal that crosses a "closed" reply, or a "closed" reply that arrives
// after the offer was accepted on chain. Such a message is not dropped
// silently. It is kept with `conflict` set and reported as a conflict, so the
// app can show both people that their actions crossed. A step its sender's
// role can never take (an offer from the applicant) is still dropped.
//
// Offers. An `offer` message carries the words of an offer
// (docs/architecture/HANDOFF.md, part 5). In a conversation that began with
// an application it names that posting and moves the application to
// "offered"; in one that began with a hello it names no posting and moves
// nothing. No message accepts an offer: the acceptance is on chain, and
// `recordAcceptance` moves the application to "accepted" when this side reads
// its record of it (application_flow.ts).
// ---------------------------------------------------------------------------

import { MAX_COUNTER, type Side, type Slot, otherSide } from "@kalux/crypto";
import {
  ACCEPTANCE_RECORDS,
  APPLICATION_RULES,
  type AcceptanceRecord,
  type ApplicationAction,
  type ApplicationRole,
  type ApplicationState,
  applicationStep,
  isApplicationState,
} from "./application_flow";
import { CONNECTED, type HelloEvent, type HelloState, STRANGER, helloStep, isHelloState } from "./hello";
import { type LocalId, type MessageId, type PostingId, isLocalId, isMessageId, isPostingId } from "./ids";
import { type Message, type MessageFailure, type MessageKind, parseMessage, postingOf } from "./message";
import { type Name, isName } from "./names";
import { isReservedName } from "./reserved";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { EMPTY_INCOMING, type Incoming, classify, countersToRead, isCounter, isIncoming, markRead } from "./slots";

/** An Aleo address: "aleo1" and 58 characters of bech32. */
export const ADDRESS = /^aleo1[02-9ac-hj-np-z]{58}$/;
export const isAddress = (v: unknown): v is string => typeof v === "string" && ADDRESS.test(v);

/** The messages a conversation keeps after `pageOut`: its newest. */
export const MAX_KEPT_MESSAGES = 200;
/** The messages one page of older messages holds: `pageOut` moves exactly this many. */
export const PAGE_MESSAGES = 200;
/**
 * The most messages a conversation's own collection holds. At this number
 * nothing more is added until `pageOut` has moved the oldest PAGE_MESSAGES to a page.
 */
export const MAX_CONVERSATION_MESSAGES = MAX_KEPT_MESSAGES + PAGE_MESSAGES;

export type Party = { readonly name: Name | null; readonly address: string | null };

export type ApplicationTrack = {
  readonly postingId: PostingId;
  readonly role: ApplicationRole;
  readonly state: ApplicationState;
  /** The latest offer the business sent (on the business's side) or this applicant read (on the applicant's). */
  readonly lastOfferId: MessageId | null;
};

export type ConversationKeys = { readonly mySide: Side; readonly pairKeyRef: LocalId };

/** Why a kept message moved nothing: the two sides' actions crossed. */
export type ConflictReason = "crossed";

export type StoredMessage = {
  readonly message: Message;
  readonly mine: boolean;
  /** The writer's counter it travelled in, or null for a hello, an application or a note of this app's. */
  readonly counter: number | null;
  /** When this device sent or read it, in milliseconds by this device's clock. */
  readonly at: number;
  /** Set only on a message kept from the other side that crossed this side's own step. */
  readonly conflict?: ConflictReason;
};

export type Conversation = {
  readonly v: 1;
  readonly id: LocalId;
  readonly link: "hello" | "application";
  readonly them: Party;
  readonly keys: ConversationKeys | null;
  /** This side's next unused counter. */
  readonly nextOut: number;
  readonly incoming: Incoming;
  readonly hello: HelloState;
  readonly application: ApplicationTrack | null;
  readonly messages: readonly StoredMessage[];
};

export type DropReason =
  | MessageFailure
  | "unreadable"
  | "blocked"
  | "not_connected"
  | "hello_in_slot"
  | "local_only"
  | "not_expected"
  | "wrong_posting"
  | "wrong_sender"
  | "reserved_name"
  | "key_changed"
  | "stale_offer"
  | "illegal_transition";

export type Outcome =
  | { readonly kind: "added" }
  | { readonly kind: "conflict"; readonly reason: ConflictReason }
  | { readonly kind: "duplicate" }
  | { readonly kind: "not_yet" }
  | { readonly kind: "needs_page_out" }
  | { readonly kind: "dropped"; readonly reason: DropReason }
  | { readonly kind: "bad_counter" }
  | { readonly kind: "bad_time" };

export type Receipt = { readonly conversation: Conversation; readonly outcome: Outcome };

/** Why a reducer refused a value of the caller's own: an id, a party, keys or a time not in the shape stored. */
export type BadValue = "bad_value";

export type SendRefusal =
  | Exclude<DropReason, "unreadable" | MessageFailure>
  | MessageFailure
  | BadValue
  | "no_keys"
  | "bad_counter"
  | "counters_used_up"
  | "duplicate_id"
  | "needs_page_out";

// ---- Checks shared by the reducers and the reader --------------------------------

const isAt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function isParty(v: unknown): v is Party {
  return isRecord(v) && hasOnlyKeys(v, ["name", "address"]) && (v.name === null || isName(v.name)) && (v.address === null || isAddress(v.address));
}

function isKeys(v: unknown): v is ConversationKeys {
  return isRecord(v) && hasOnlyKeys(v, ["mySide", "pairKeyRef"]) && (v.mySide === "low" || v.mySide === "high") && isLocalId(v.pairKeyRef);
}

const copyParty = (p: Party): Party => ({ name: p.name, address: p.address });
const copyKeys = (k: ConversationKeys): ConversationKeys => ({ mySide: k.mySide, pairKeyRef: k.pairKeyRef });

const holds = (conversation: Conversation, id: string): boolean => conversation.messages.some((m) => m.message.id === id);
const isFull = (conversation: Conversation): boolean => conversation.messages.length >= MAX_CONVERSATION_MESSAGES;

/** The checks every reducer that adds a message of this side's runs first. */
function addable(conversation: Conversation, message: Message, at: unknown): Result<true, BadValue | "duplicate_id" | "needs_page_out"> {
  if (!isAt(at)) return fail("bad_value");
  if (holds(conversation, message.id)) return fail("duplicate_id");
  if (isFull(conversation)) return fail("needs_page_out");
  return ok(true);
}

// ---- Starting ----------------------------------------------------------------

const fresh = (id: LocalId, link: Conversation["link"], them: Party, hello: HelloState, application: ApplicationTrack | null): Conversation => ({
  v: 1,
  id,
  link,
  them: copyParty(them),
  keys: null,
  nextOut: 0,
  incoming: EMPTY_INCOMING,
  hello,
  application,
  messages: [],
});

/** A conversation with an account found by name or address, before any hello. */
export function startWithHello(id: LocalId, them: Party): Result<Conversation, BadValue> {
  if (!isLocalId(id) || !isParty(them)) return fail("bad_value");
  return ok(fresh(id, "hello", them, STRANGER, null));
}

/** The applicant's side, while the application is a draft. */
export function startApplication(id: LocalId, postingId: PostingId, them: Party): Result<Conversation, BadValue> {
  if (!isLocalId(id) || !isPostingId(postingId) || !isParty(them)) return fail("bad_value");
  return ok(fresh(id, "application", them, CONNECTED, { postingId, role: "applicant", state: "drafted", lastOfferId: null }));
}

/**
 * The applicant's side once `sealApplication` has sealed the application and
 * it has been sent: the application is kept as the first message, and the
 * pair key the exchange made is where the conversation goes on.
 */
export function recordApplicationSent(conversation: Conversation, message: unknown, keys: ConversationKeys, at: number): Result<Conversation, SendRefusal> {
  const parsed = parseMessage(message);
  if (!parsed.ok) return fail(parsed.reason);
  if (!isKeys(keys)) return fail("bad_value");
  const app = conversation.application;
  if (parsed.value.kind !== "application" || !app || app.role !== "applicant") return fail("not_expected");
  if (postingOf(parsed.value) !== app.postingId) return fail("wrong_posting");
  const room = addable(conversation, parsed.value, at);
  if (!room.ok) return room;
  const step = applicationStep(app.state, { action: "send", by: "applicant" });
  if (!step.ok) return fail(step.reason);
  return ok({
    ...conversation,
    keys: copyKeys(keys),
    application: { ...app, state: step.value },
    messages: [...conversation.messages, { message: parsed.value, mine: true, counter: null, at }],
  });
}

export type StartFromApplicationRefusal = MessageFailure | BadValue | "not_an_application" | "wrong_posting" | "name_mismatch" | "reserved_name";

export type ApplicationStart = {
  /** The new conversation's id. */
  readonly id: LocalId;
  /** What `openApplication` opened. */
  readonly application: unknown;
  /** The posting whose hiring key and id `openApplication` was called with. */
  readonly openedFor: PostingId;
  readonly keys: ConversationKeys;
  /** Who sent it, as far as the caller knows. A name given here must be the name in the application. */
  readonly them: Party;
  readonly at: number;
};

/**
 * The business's side: a conversation made from an application `openApplication`
 * opened. The posting is the one the parcel was opened under; an application
 * whose body names another posting is refused. Whether this application was
 * seen before is the applicant list's question: `admitAndStart` (applicants.ts)
 * asks it and calls this, and is the way to use it.
 */
export function startFromApplication(start: ApplicationStart): Result<Conversation, StartFromApplicationRefusal> {
  const parsed = parseMessage(start.application);
  if (!parsed.ok) return fail(parsed.reason);
  if (!isLocalId(start.id) || !isPostingId(start.openedFor) || !isKeys(start.keys) || !isParty(start.them) || !isAt(start.at)) return fail("bad_value");
  const message = parsed.value;
  if (message.kind !== "application") return fail("not_an_application");
  if (message.body.postingId !== start.openedFor) return fail("wrong_posting");
  if (start.them.name !== null && start.them.name !== message.body.name) return fail("name_mismatch");
  if (isReservedName(message.body.name)) return fail("reserved_name");
  const base = fresh(start.id, "application", { name: message.body.name, address: start.them.address }, CONNECTED, {
    postingId: start.openedFor,
    role: "business",
    state: "sent",
    lastOfferId: null,
  });
  return ok({ ...base, keys: copyKeys(start.keys), messages: [{ message, mine: false, counter: null, at: start.at }] });
}

// ---- The hello -------------------------------------------------------------

function helloMove(conversation: Conversation, event: HelloEvent): Result<Conversation, "illegal_transition" | "not_expected"> {
  if (conversation.link !== "hello" && (event === "my_hello" || event === "their_hello")) return fail("not_expected");
  const step = helloStep(conversation.hello, event);
  return step.ok ? ok({ ...conversation, hello: step.value }) : fail(step.reason);
}

/** Records this side's hello as sent. */
export function recordHelloSent(conversation: Conversation, message: unknown, at: number): Result<Conversation, SendRefusal> {
  const parsed = parseMessage(message);
  if (!parsed.ok) return fail(parsed.reason);
  if (parsed.value.kind !== "hello") return fail("not_expected");
  const room = addable(conversation, parsed.value, at);
  if (!room.ok) return room;
  const moved = helloMove(conversation, "my_hello");
  if (!moved.ok) return fail(moved.reason);
  return ok({ ...moved.value, messages: [...moved.value.messages, { message: parsed.value, mine: true, counter: null, at }] });
}

/** The latest hello the other side sent that this conversation holds: the one whose key the pair key is agreed with. */
export function theirHello(conversation: Conversation): Message<"hello"> | null {
  for (let i = conversation.messages.length - 1; i >= 0; i--) {
    const m = conversation.messages[i] as StoredMessage;
    if (!m.mine && m.message.kind === "hello") return m.message;
  }
  return null;
}

/**
 * Takes the other side's hello. `from` is the address of the account that
 * sent the record, as the chain package read it. Dropped: a hello from
 * another address than the one this conversation is with, under another
 * name, under a reserved name, or, while their first hello waits, one with
 * another key than that one (the first key is the one used). The name and
 * kind of account a hello gives are what its sender wrote; checking them
 * against the names program is the chain package's work.
 */
export function receiveHello(conversation: Conversation, raw: unknown, from: string, at: number): Receipt {
  const same = (outcome: Outcome): Receipt => ({ conversation, outcome });
  if (!isAt(at)) return same({ kind: "bad_time" });
  const parsed = parseMessage(raw);
  if (!parsed.ok) return same({ kind: "dropped", reason: parsed.reason });
  const message = parsed.value;
  if (message.kind !== "hello") return same({ kind: "dropped", reason: "not_expected" });
  if (holds(conversation, message.id)) return same({ kind: "duplicate" });
  if (!isAddress(from) || (conversation.them.address !== null && from !== conversation.them.address)) return same({ kind: "dropped", reason: "wrong_sender" });
  if (conversation.them.name !== null && message.body.name !== conversation.them.name) return same({ kind: "dropped", reason: "not_expected" });
  if (isReservedName(message.body.name)) return same({ kind: "dropped", reason: "reserved_name" });
  if (conversation.hello.status === "blocked") return same({ kind: "dropped", reason: "blocked" });
  if (conversation.keys !== null) return same({ kind: "dropped", reason: "illegal_transition" });
  if (conversation.hello.status === "requested" && conversation.hello.by === "them") {
    const held = theirHello(conversation);
    if (held && held.body.publicKey === message.body.publicKey) return same({ kind: "duplicate" });
    if (held) return same({ kind: "dropped", reason: "key_changed" });
  }
  if (isFull(conversation)) return same({ kind: "needs_page_out" });
  const moved = helloMove(conversation, "their_hello");
  if (!moved.ok) return same({ kind: "dropped", reason: moved.reason });
  return {
    conversation: {
      ...moved.value,
      them: { name: message.body.name, address: from },
      messages: [...conversation.messages, { message, mine: false, counter: null, at }],
    },
    outcome: { kind: "added" },
  };
}

/** Declines a request, blocks, or unblocks. Unblocking goes back to the state the block was made from. */
export const changeHello = (conversation: Conversation, event: "decline" | "block" | "unblock"): Result<Conversation, "illegal_transition" | "not_expected"> =>
  helloMove(conversation, event);

/** Sets the side and the key reference once the two are connected and the pair key is agreed. */
export function setKeys(conversation: Conversation, keys: ConversationKeys): Result<Conversation, "not_connected" | "keys_already_set" | BadValue> {
  if (!isKeys(keys)) return fail("bad_value");
  if (conversation.hello.status !== "connected") return fail("not_connected");
  if (conversation.keys) return fail("keys_already_set");
  return ok({ ...conversation, keys: copyKeys(keys) });
}

// ---- Slots -------------------------------------------------------------------

/** Where this side's next message goes, or null with no keys yet or no counters left. */
export function sendSlot(conversation: Conversation): Slot | null {
  if (!conversation.keys || conversation.nextOut > MAX_COUNTER) return null;
  return { writer: conversation.keys.mySide, counter: conversation.nextOut };
}

/**
 * The other side's slots to look at next: every gap, then a small window
 * ahead. None while blocked, before the two are connected, or while the
 * conversation is full and waits for `pageOut`.
 */
export function slotsToRead(conversation: Conversation): Slot[] {
  if (!conversation.keys || conversation.hello.status !== "connected" || isFull(conversation)) return [];
  const writer = otherSide(conversation.keys.mySide);
  return countersToRead(conversation.incoming).map((counter) => ({ writer, counter }));
}

// ---- The rules both directions share ----------------------------------------------

const ACTION_OF: Partial<Record<MessageKind, (m: Message) => ApplicationAction>> = {
  application: () => "send",
  application_reply: (m) => ((m.body as { reply: string }).reply === "seen" ? "seen" : "close"),
  interview: () => "interview",
  offer: () => "offer",
  decline: () => "decline",
  withdraw: () => "withdraw",
};

type ApplyRefusal = Exclude<DropReason, MessageFailure | "unreadable" | "wrong_sender" | "reserved_name" | "key_changed">;

/** Whether `by` may ever take `action` once an application is sent: then a refusal of it is a crossing, not a misuse. */
const isCrossing = (action: ApplicationAction, by: ApplicationRole): boolean =>
  action !== "send" && APPLICATION_RULES.some((r) => r.action === action && r.by === by);

/**
 * What a message does to the conversation, or why it may not, for the side
 * `mine` says. On refusal `crossing` says whether the refusal is two sides'
 * actions crossing (kept as a conflict when received) rather than a misuse.
 */
function apply(
  conversation: Conversation,
  message: Message,
  mine: boolean,
): { readonly ok: true; readonly value: Conversation } | { readonly ok: false; readonly reason: ApplyRefusal; readonly crossing: boolean } {
  const refuse = (reason: ApplyRefusal, crossing = false) => ({ ok: false, reason, crossing }) as const;
  if (conversation.hello.status === "blocked") return refuse("blocked");
  if (message.kind === "hello") return refuse("hello_in_slot");
  if (message.kind === "note") return refuse("local_only");
  // A response to an opportunity is only ever the first message, sealed to the opportunity's key.
  if (message.kind === "opportunity_response") return refuse("not_expected");
  if (conversation.hello.status !== "connected") return refuse("not_connected");
  const actionOf = ACTION_OF[message.kind];
  if (!actionOf) return { ok: true, value: conversation };
  const app = conversation.application;
  // An offer outside a posting belongs to a conversation that began with a hello, and moves nothing there.
  if (message.kind === "offer" && message.body.postingId === null) return app ? refuse("wrong_posting") : { ok: true, value: conversation };
  if (!app) return refuse("not_expected");
  if (postingOf(message) !== app.postingId) return refuse("wrong_posting");
  const action = actionOf(message);
  const by: ApplicationRole = mine ? app.role : app.role === "applicant" ? "business" : "applicant";
  const step = applicationStep(app.state, { action, by });
  if (!step.ok) return refuse("illegal_transition", isCrossing(action, by));
  if (message.kind === "decline" && mine) {
    // This side's decline names the offer it turns down, and only then. A received
    // decline is taken whatever offer it names: a no to an earlier offer is still a no.
    const expected = app.role === "applicant" && app.state === "offered" ? app.lastOfferId : null;
    if (message.body.offerId !== expected) return refuse("stale_offer");
  }
  const lastOfferId = action === "offer" ? message.id : app.lastOfferId;
  return { ok: true, value: { ...conversation, application: { ...app, state: step.value, lastOfferId } } };
}

// ---- Sending -----------------------------------------------------------------------

/** Whether this side may send `message` now, without recording anything. */
export function canSend(conversation: Conversation, message: unknown): Result<Message, SendRefusal> {
  const parsed = parseMessage(message);
  if (!parsed.ok) return fail(parsed.reason);
  if (!conversation.keys) return fail("no_keys");
  if (conversation.nextOut > MAX_COUNTER) return fail("counters_used_up");
  if (holds(conversation, parsed.value.id)) return fail("duplicate_id");
  if (isFull(conversation)) return fail("needs_page_out");
  const applied = apply(conversation, parsed.value, true);
  return applied.ok ? ok(parsed.value) : fail(applied.reason);
}

/**
 * Records a message this side sent at `counter`. The counter is at least
 * `nextOut`: the chain package may have found a slot already used (by this
 * account on another device) and moved past it.
 */
export function recordSent(conversation: Conversation, message: unknown, counter: number, at: number): Result<Conversation, SendRefusal> {
  if (!isCounter(counter) || counter < conversation.nextOut) return fail("bad_counter");
  if (!isAt(at)) return fail("bad_value");
  const allowed = canSend(conversation, message);
  if (!allowed.ok) return allowed;
  const applied = apply(conversation, allowed.value, true);
  if (!applied.ok) return fail(applied.reason);
  return ok({ ...applied.value, nextOut: counter + 1, messages: [...applied.value.messages, { message: allowed.value, mine: true, counter, at }] });
}

/** Adds a note this app writes for its own person ("The posting was closed"). It never travels. */
export function addNote(conversation: Conversation, message: unknown, at: number): Result<Conversation, MessageFailure | BadValue | "not_a_note" | "duplicate_id" | "needs_page_out"> {
  const parsed = parseMessage(message);
  if (!parsed.ok) return fail(parsed.reason);
  if (parsed.value.kind !== "note") return fail("not_a_note");
  const room = addable(conversation, parsed.value, at);
  if (!room.ok) return room;
  return ok({ ...conversation, messages: [...conversation.messages, { message: parsed.value, mine: true, counter: null, at }] });
}

// ---- The acceptance, read on chain ----------------------------------------------------

/**
 * The offer was accepted on chain, and this side has read its own record of it: the acceptor's
 * review ticket, the business's `JobAccepted` (`ACCEPTANCE_RECORDS`). Moves the application to
 * "accepted" from any state but the draft; reading it again changes nothing. Which conversation
 * the record belongs to (its `about`) and that its terms hash to an `offer` message here are the
 * caller's checks, made before this is called. Refused: a conversation with no application
 * (`not_expected`) and the other side's record (`wrong_record`).
 */
export function recordAcceptance(conversation: Conversation, record: AcceptanceRecord): Result<Conversation, "not_expected" | "wrong_record" | "illegal_transition"> {
  const app = conversation.application;
  if (!app) return fail("not_expected");
  if (ACCEPTANCE_RECORDS[app.role] !== record) return fail("wrong_record");
  const step = applicationStep(app.state, { record, side: app.role });
  if (!step.ok) return fail(step.reason);
  return ok({ ...conversation, application: { ...app, state: step.value } });
}

// ---- Receiving ---------------------------------------------------------------------

/** Takes what was in the other side's slot `counter`: the object its envelope opened to. Never throws. */
export function receive(conversation: Conversation, counter: number, raw: unknown, at: number): Receipt {
  const same = (outcome: Outcome): Receipt => ({ conversation, outcome });
  switch (classify(conversation.incoming, counter)) {
    case "bad":
      return same({ kind: "bad_counter" });
    case "seen":
      return same({ kind: "duplicate" });
    case "beyond":
      return same({ kind: "not_yet" });
  }
  if (!isAt(at)) return same({ kind: "bad_time" });
  if (isFull(conversation)) return same({ kind: "needs_page_out" });
  const consumed: Conversation = { ...conversation, incoming: markRead(conversation.incoming, counter) };
  const dropped = (reason: DropReason): Receipt => ({ conversation: consumed, outcome: { kind: "dropped", reason } });
  const parsed = parseMessage(raw);
  if (!parsed.ok) return dropped(parsed.reason);
  const message = parsed.value;
  if (holds(conversation, message.id)) return { conversation: consumed, outcome: { kind: "duplicate" } };
  const applied = apply(consumed, message, false);
  if (!applied.ok) {
    if (!applied.crossing) return dropped(applied.reason);
    const conflict: ConflictReason = "crossed";
    return {
      conversation: { ...consumed, messages: [...consumed.messages, { message, mine: false, counter, at, conflict }] },
      outcome: { kind: "conflict", reason: conflict },
    };
  }
  return { conversation: { ...applied.value, messages: [...applied.value.messages, { message, mine: false, counter, at }] }, outcome: { kind: "added" } };
}

/** Uses up a slot whose envelope would not open, so it is not looked at again. */
export function markUnreadable(conversation: Conversation, counter: number): Receipt {
  const cls = classify(conversation.incoming, counter);
  if (cls === "bad") return { conversation, outcome: { kind: "bad_counter" } };
  if (cls === "seen") return { conversation, outcome: { kind: "duplicate" } };
  if (cls === "beyond") return { conversation, outcome: { kind: "not_yet" } };
  return { conversation: { ...conversation, incoming: markRead(conversation.incoming, counter) }, outcome: { kind: "dropped", reason: "unreadable" } };
}

// ---- Size ----------------------------------------------------------------------

/**
 * Once a conversation holds MAX_CONVERSATION_MESSAGES, splits off its oldest
 * PAGE_MESSAGES, so every page is the same size and a long conversation's
 * collection stays small. The app stores the page in a collection of its own
 * (`conversationPageCollection` names it) and keeps the rest here. Null until
 * the conversation is full; until then there is nothing to do.
 */
export function pageOut(conversation: Conversation): { conversation: Conversation; page: StoredMessage[] } | null {
  if (conversation.messages.length < MAX_CONVERSATION_MESSAGES) return null;
  return { conversation: { ...conversation, messages: conversation.messages.slice(PAGE_MESSAGES) }, page: conversation.messages.slice(0, PAGE_MESSAGES) };
}

// ---- Reading back from storage -------------------------------------------------------

export function parseStoredMessage(raw: unknown): Result<StoredMessage, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["message", "mine", "counter", "at"], ["conflict"])) return fail("damaged");
  const message = parseMessage(raw.message);
  if (!message.ok || typeof raw.mine !== "boolean" || !isAt(raw.at)) return fail("damaged");
  if (raw.counter !== null && !isCounter(raw.counter)) return fail("damaged");
  const stored: StoredMessage = { message: message.value, mine: raw.mine, counter: raw.counter as number | null, at: raw.at };
  if (!Object.hasOwn(raw, "conflict")) return ok(stored);
  if (raw.conflict !== "crossed" || raw.mine) return fail("damaged");
  return ok({ ...stored, conflict: raw.conflict });
}

function isTrack(v: unknown): v is ApplicationTrack {
  return (
    isRecord(v) &&
    hasOnlyKeys(v, ["postingId", "role", "state", "lastOfferId"]) &&
    isPostingId(v.postingId) &&
    (v.role === "applicant" || v.role === "business") &&
    isApplicationState(v.state) &&
    (v.lastOfferId === null || isMessageId(v.lastOfferId))
  );
}

const copyHello = (h: HelloState): HelloState => JSON.parse(JSON.stringify(h)) as HelloState;

/** A conversation read back from the vault. Anything that is not exactly one is "damaged". */
export function parseConversation(raw: unknown): Result<Conversation, "damaged"> {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "id", "link", "them", "keys", "nextOut", "incoming", "hello", "application", "messages"])) return fail("damaged");
  if (raw.v !== 1 || !isLocalId(raw.id) || (raw.link !== "hello" && raw.link !== "application")) return fail("damaged");
  if (!isParty(raw.them) || !(raw.keys === null || isKeys(raw.keys))) return fail("damaged");
  if (!(isCounter(raw.nextOut) || raw.nextOut === MAX_COUNTER + 1) || !isIncoming(raw.incoming) || !isHelloState(raw.hello)) return fail("damaged");
  if (!(raw.application === null || isTrack(raw.application))) return fail("damaged");
  if (raw.link === "application" && raw.application === null) return fail("damaged");
  if (!Array.isArray(raw.messages) || raw.messages.length > MAX_CONVERSATION_MESSAGES) return fail("damaged");
  const messages: StoredMessage[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < raw.messages.length; i++) {
    if (!Object.hasOwn(raw.messages, i)) return fail("damaged");
    const m = parseStoredMessage(raw.messages[i]);
    if (!m.ok || ids.has(m.value.message.id)) return fail("damaged");
    ids.add(m.value.message.id);
    messages.push(m.value);
  }
  return ok({
    v: 1,
    id: raw.id,
    link: raw.link,
    them: copyParty(raw.them),
    keys: raw.keys === null ? null : copyKeys(raw.keys),
    nextOut: raw.nextOut as number,
    incoming: { nextIn: raw.incoming.nextIn, gaps: [...raw.incoming.gaps] },
    hello: copyHello(raw.hello),
    application: raw.application === null ? null : { ...raw.application },
    messages,
  });
}
