// ---------------------------------------------------------------------------
// The messages two accounts send each other, as the JSON object the crypto
// package's envelope seals:
//
//   { "v": 1, "id": "<32 hex>", "kind": "<kind>", "body": { ... } }
//
// `kind` is one of a closed set and `v` is the version of that kind's body.
// A message that is not exactly one of these, with exactly the fields its
// kind takes, is refused with a reason; nothing here throws on it. The id
// names the message for good: the same id seen twice is one message.
//
// A message carries no time. The order of a conversation is the order this
// device saw its messages in, by this device's clock, so a sender cannot
// place a message before one already read.
// ---------------------------------------------------------------------------

import { type JsonObject, MAX_MESSAGE_BYTES, PUBLIC_KEY_BYTES, fromBase64Url, isPublicKey } from "@kalux/crypto";
import { type MessageId, type PostingId, isMessageId, isPostingId } from "./ids";
import { type Name, isName } from "./names";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { MAX_RESUME_FACTS, MAX_RESUME_TEXT_BYTES, type ResumeFact, factTextBytes, parseResumeFact } from "./resume";
import { type TextRule, byteLength, isClean, textProblems } from "./text";
import { ACCOUNT_KINDS, type AccountKind } from "./vocabulary";

export const MESSAGE_VERSION = 1;

/** The most bytes of UTF-8 in a plain message. */
export const MAX_TEXT_BYTES = 4_000;
/** The note sent with an application, a reply, an acceptance, a refusal or a withdrawal. */
export const MAX_NOTE_BYTES = 2_000;
/** The terms of an offer. */
export const MAX_TERMS_BYTES = 4_000;
/** When and where of an interview, each. */
export const MAX_INTERVIEW_LINE_BYTES = 200;
/** The one line a hello may carry. */
export const MAX_HELLO_LINE_BYTES = 300;
/** A note this app writes into a conversation for its own person. */
export const MAX_SYSTEM_NOTE_BYTES = 500;

export const MESSAGE_KINDS = [
  "text",
  "application",
  "application_reply",
  "interview",
  "offer",
  "accept",
  "decline",
  "withdraw",
  "hello",
  "note",
] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** What the business may answer an application with, short of an interview or an offer. */
export const APPLICATION_REPLIES = ["seen", "closed"] as const;
export type ApplicationReply = (typeof APPLICATION_REPLIES)[number];

export type MessageBody = {
  text: { readonly text: string };
  application: { readonly postingId: PostingId; readonly name: Name; readonly note: string; readonly facts: readonly ResumeFact[] };
  application_reply: { readonly postingId: PostingId; readonly reply: ApplicationReply; readonly note: string };
  interview: { readonly postingId: PostingId; readonly when: string; readonly where: string; readonly note: string };
  offer: { readonly postingId: PostingId; readonly terms: string };
  /** `offerId` is the id of the offer being accepted: the latest one the applicant has read. */
  accept: { readonly postingId: PostingId; readonly offerId: MessageId; readonly note: string };
  /** `offerId` is the offer an applicant turns down; null for a decline that answers no offer. */
  decline: { readonly postingId: PostingId; readonly offerId: MessageId | null; readonly note: string };
  withdraw: { readonly postingId: PostingId; readonly note: string };
  /** A public key as unpadded base64url of its 33 bytes. */
  hello: { readonly name: Name; readonly accountKind: AccountKind; readonly publicKey: string; readonly line: string };
  note: { readonly text: string };
};

export type Message<K extends MessageKind = MessageKind> = K extends MessageKind
  ? { readonly v: 1; readonly id: MessageId; readonly kind: K; readonly body: MessageBody[K] }
  : never;

export type MessageFailure = "malformed" | "unknown_kind" | "unsupported_version" | "bad_body" | "too_large";

const block = (maxBytes: number, required: boolean): TextRule => ({ maxBytes, required, multiline: true });
const line = (maxBytes: number, required: boolean): TextRule => ({ maxBytes, required, multiline: false });
const isText = (v: unknown, rule: TextRule): v is string => typeof v === "string" && isClean(v, rule) && textProblems("x", "x", v, rule).length === 0;
const NOTE = block(MAX_NOTE_BYTES, false);

function isPublicKeyText(v: unknown): v is string {
  const bytes = fromBase64Url(v);
  return bytes !== null && bytes.length === PUBLIC_KEY_BYTES && isPublicKey(bytes);
}

function isFactList(v: unknown): v is ResumeFact[] {
  if (!Array.isArray(v) || v.length > MAX_RESUME_FACTS) return false;
  const facts: ResumeFact[] = [];
  for (let i = 0; i < v.length; i++) {
    if (!Object.hasOwn(v, i)) return false;
    const fact = parseResumeFact(v[i]);
    if (!fact.ok) return false;
    facts.push(fact.value);
  }
  return factTextBytes(facts) <= MAX_RESUME_TEXT_BYTES;
}

/** The check for each kind's body at version 1. Each takes exactly its own fields and no others. */
const BODY: { readonly [K in MessageKind]: (b: Record<string, unknown>) => boolean } = {
  text: (b) => hasOnlyKeys(b, ["text"]) && isText(b.text, block(MAX_TEXT_BYTES, true)),
  application: (b) =>
    hasOnlyKeys(b, ["postingId", "name", "note", "facts"]) && isPostingId(b.postingId) && isName(b.name) && isText(b.note, NOTE) && isFactList(b.facts),
  application_reply: (b) =>
    hasOnlyKeys(b, ["postingId", "reply", "note"]) &&
    isPostingId(b.postingId) &&
    (APPLICATION_REPLIES as readonly unknown[]).includes(b.reply) &&
    isText(b.note, NOTE),
  interview: (b) =>
    hasOnlyKeys(b, ["postingId", "when", "where", "note"]) &&
    isPostingId(b.postingId) &&
    isText(b.when, line(MAX_INTERVIEW_LINE_BYTES, true)) &&
    isText(b.where, line(MAX_INTERVIEW_LINE_BYTES, true)) &&
    isText(b.note, NOTE),
  offer: (b) => hasOnlyKeys(b, ["postingId", "terms"]) && isPostingId(b.postingId) && isText(b.terms, block(MAX_TERMS_BYTES, true)),
  accept: (b) => hasOnlyKeys(b, ["postingId", "offerId", "note"]) && isPostingId(b.postingId) && isMessageId(b.offerId) && isText(b.note, NOTE),
  decline: (b) =>
    hasOnlyKeys(b, ["postingId", "offerId", "note"]) && isPostingId(b.postingId) && (b.offerId === null || isMessageId(b.offerId)) && isText(b.note, NOTE),
  withdraw: (b) => hasOnlyKeys(b, ["postingId", "note"]) && isPostingId(b.postingId) && isText(b.note, NOTE),
  hello: (b) =>
    hasOnlyKeys(b, ["name", "accountKind", "publicKey", "line"]) &&
    isName(b.name) &&
    ACCOUNT_KINDS.isKey(b.accountKind) &&
    isPublicKeyText(b.publicKey) &&
    isText(b.line, line(MAX_HELLO_LINE_BYTES, false)),
  note: (b) => hasOnlyKeys(b, ["text"]) && isText(b.text, line(MAX_SYSTEM_NOTE_BYTES, true)),
};

export const isMessageKind = (k: unknown): k is MessageKind => typeof k === "string" && (MESSAGE_KINDS as readonly string[]).includes(k);

/** The size of a message as the envelope will hold it: bytes of its JSON text. */
export const messageBytes = (message: JsonObject): number => byteLength(JSON.stringify(message));

/**
 * A message as it arrived, or why it was refused. The checks run in order:
 * the outer shape, the kind, the version, the body, the size. Never throws,
 * whatever `raw` is.
 */
export function parseMessage(raw: unknown): Result<Message, MessageFailure> {
  try {
    if (!isRecord(raw) || !hasOnlyKeys(raw, ["v", "id", "kind", "body"]) || !isMessageId(raw.id) || !isRecord(raw.body)) return fail("malformed");
    if (!isMessageKind(raw.kind)) return fail("unknown_kind");
    if (raw.v !== MESSAGE_VERSION) return fail("unsupported_version");
    if (!BODY[raw.kind](raw.body)) return fail("bad_body");
    if (messageBytes(raw) > MAX_MESSAGE_BYTES) return fail("too_large");
    return ok(structuredCopy(raw) as Message);
  } catch {
    return fail("malformed");
  }
}

/** Builds a message to send, checked as a reader would check it. */
export function makeMessage<K extends MessageKind>(id: MessageId, kind: K, body: MessageBody[K]): Result<Message<K>, MessageFailure> {
  const checked = parseMessage({ v: MESSAGE_VERSION, id, kind, body });
  return checked as Result<Message<K>, MessageFailure>;
}

/** The posting a message is about, for the kinds that name one. */
export function postingOf(message: Message): PostingId | null {
  const body = message.body as { postingId?: unknown };
  return isPostingId(body.postingId) ? body.postingId : null;
}

/** The offer an accept or a decline answers, or null. */
export function offerOf(message: Message): MessageId | null {
  if (message.kind !== "accept" && message.kind !== "decline") return null;
  return message.body.offerId;
}

/** A deep copy of plain JSON data, so what was parsed shares nothing with what came in. */
function structuredCopy(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}
