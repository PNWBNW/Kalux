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

import { ENVELOPE_OVERHEAD, HYBRID_ANSWER_BYTES, HYBRID_OFFER_BYTES, type JsonObject, MAX_MESSAGE_BYTES, MAX_RECORD_BYTES, PUBLIC_KEY_BYTES, fromBase64Url, isPublicKey, toBase64Url } from "@kalux/crypto";
import { CREDENTIAL_PLACES, type CredentialKind, isCredentialIdText, isCredentialKind } from "./credential";
import { type MessageId, type PostingId, isMessageId, isPostingId } from "./ids";
import { type Name, isName } from "./names";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";
import { TERMS_FIELDS_MAX_BYTES, TERMS_LETTER_MAX_BYTES, type Terms, type TermsFailure, joinTerms, splitTerms } from "./terms";
import { type TextRule, byteLength, isClean, textProblems } from "./text";
import { ACCOUNT_KINDS, type AccountKind } from "./vocabulary";

export const MESSAGE_VERSION = 1;

/** The most bytes of UTF-8 in a plain message. */
export const MAX_TEXT_BYTES = 4_000;
/**
 * The most credential presentations one application carries. A ceiling only: what really limits
 * them is the one signed hello the application goes in, measured in bytes before it is sealed.
 */
export const MAX_APPLICATION_CREDENTIALS = 4;
/** The note sent with an application, a reply, an interview, a refusal or a withdrawal. */
export const MAX_NOTE_BYTES = 2_000;
/**
 * An offer's fields as base64url without padding: the most characters the longest fields
 * (TERMS_FIELDS_MAX_BYTES, 4,180) take, 5,574.
 */
export const MAX_OFFER_FIELDS_CHARS = Math.ceil((TERMS_FIELDS_MAX_BYTES * 4) / 3);
/** An offer's letter, in bytes of UTF-8: the terms' own limit, 16,000. */
export const MAX_OFFER_LETTER_BYTES = TERMS_LETTER_MAX_BYTES;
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
  "decline",
  "withdraw",
  "hello",
  "note",
  "vouch_request",
  "credential",
  "credential_kept",
  "opportunity_response",
] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** What the business may answer an application with, short of an interview or an offer. */
export const APPLICATION_REPLIES = ["seen", "closed"] as const;
export type ApplicationReply = (typeof APPLICATION_REPLIES)[number];

export type MessageBody = {
  text: { readonly text: string };
  /**
   * `disclosure`: resume facts shown under the resume's root (`resume_disclosure.ts`), as the
   * JSON object a disclosure is, or null when the applicant attached none. Only its outer shape is
   * checked here: a reader runs `checkResumeDisclosure` on it, so a disclosure that fails that
   * check is shown as failed and the rest of the application is still read.
   *
   * `credentials`: presentations of credentials the applicant keeps (credential_disclosure.ts),
   * each the JSON object a presentation is, 1 to MAX_APPLICATION_CREDENTIALS of them; absent when
   * the applicant attached none (never an empty list, so "none" has one form). As with the
   * disclosure only the outer shape is checked here: the business runs the reader's check on each,
   * with the hello's sender as the account it must be bound to, and one that fails is shown as
   * failed beside the rest.
   */
  application: {
    readonly postingId: PostingId;
    readonly name: Name;
    readonly note: string;
    readonly disclosure: JsonObject | null;
    readonly credentials?: readonly JsonObject[];
  };
  application_reply: { readonly postingId: PostingId; readonly reply: ApplicationReply; readonly note: string };
  interview: { readonly postingId: PostingId; readonly when: string; readonly where: string; readonly note: string };
  /**
   * The words of a job offer (docs/architecture/HANDOFF.md, part 5). `postingId` is the posting
   * the offer answers, or null for an offer outside a posting. `fields` is base64url, without
   * padding, of the terms' fields (part 4: the bytes before the letter's length), at most
   * MAX_OFFER_FIELDS_CHARS characters; `letter` is the letter as text, at most
   * MAX_OFFER_LETTER_BYTES bytes of UTF-8. The terms bytes are `fields ‖ u16(length of the letter
   * in bytes) ‖ utf8(letter)`, and an offer message is read only when they read strictly by part
   * 4's format rule (not core's writing rule: Kalux reads what a partner app reads), to the same
   * letter. `offerBody` makes one from terms bytes and `offerTerms` gives them back. The message
   * is not the offer: the `JobOffer` record is, and the acceptor's app draws terms only when their
   * hash is the record's. There is no `accept` message: the acceptance is on chain.
   */
  offer: { readonly postingId: PostingId | null; readonly fields: string; readonly letter: string };
  /** `offerId` is the `offer` message an applicant turns down; null for a decline that answers no offer. */
  decline: { readonly postingId: PostingId; readonly offerId: MessageId | null; readonly note: string };
  withdraw: { readonly postingId: PostingId; readonly note: string };
  /** A public key as unpadded base64url of its 33 bytes. */
  hello: { readonly name: Name; readonly accountKind: AccountKind; readonly publicKey: string; readonly line: string };
  note: { readonly text: string };
  /**
   * A worker asks the business for a credential (credential_id.ts): the kind, the lock of the
   * worker's secret (32 bytes, base64url) and never the secret itself, a note, and `offer`: a
   * hybrid offer (crypto's `hybridOffer`, P-256 and ML-KEM-768, HYBRID_OFFER_BYTES, base64url)
   * whose private halves only the worker's account holds, to which the business seals the seed.
   * It names no account: the business's app makes the holder commitment from the lock and the
   * account this conversation is with.
   */
  vouch_request: { readonly kind: CredentialKind; readonly lock: string; readonly note: string; readonly offer: string };
  /**
   * The business sends the opening's parts the worker does not have: the business name it issued
   * under, the seed sealed to the request's offer (`sealedSeed`: the hybrid answer, then an
   * envelope holding the seed, base64url) and the 8 records (base64url), answering the
   * `vouch_request` with id `request`. Only the outer shape is checked here; the worker's app
   * opens the seed and runs `openDelivery` on it. The sender records it with
   * `recordCredentialSent`, which keeps a note in its place.
   */
  credential: { readonly request: MessageId; readonly issuerName: Name; readonly sealedSeed: string; readonly facts: readonly string[] };
  /** The worker kept the credential with this id (decimal text): the business's app may delete its seed. */
  credential_kept: { readonly id: string };
  /**
   * A business's response to an opportunity (opportunity.ts), the first message of the conversation
   * it starts, sealed with crypto's `sealResponse` to the opportunity's response key and sent in one
   * signed hello. `poster` and `opportunityId` name the opportunity (ids are per account); `name` is
   * the responder's business name, which the poster's app checks the hello's sender holds; `listing`
   * is the id (decimal text) of one of the responder's own directory listings, whose key is the
   * sender's account and this id, or null. The poster's app checks that the message names the
   * opportunity whose key opened it (`respondsTo`).
   */
  opportunity_response: {
    readonly poster: string;
    readonly opportunityId: PostingId;
    readonly name: Name;
    readonly note: string;
    readonly listing: string | null;
  };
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

/** An account's address text: the shape conversation.ts's ADDRESS checks (message.test.ts holds the two equal). */
const ADDRESS_TEXT = /^aleo1[02-9ac-hj-np-z]{58}$/;
/** A listing's id as decimal text: 1 to 2^248 - 1, the ids kalux_listings_v1 keeps (a field below 2^248), with no leading zero. */
const isListingIdText = (v: unknown): v is string => typeof v === "string" && /^[1-9][0-9]{0,74}$/.test(v) && BigInt(v) < 1n << 248n;

/** Base64url text of exactly `length` bytes. */
const isB64 = (v: unknown, length: number): v is string => fromBase64Url(v)?.length === length;

/** The fewest bytes of a `credential`'s sealed seed: a hybrid answer and the smallest envelope. */
export const MIN_SEALED_SEED_BYTES = HYBRID_ANSWER_BYTES + ENVELOPE_OVERHEAD + 1;
/** The most: a hybrid answer and an envelope with room for the seed as this app writes it, and more. */
export const MAX_SEALED_SEED_BYTES = HYBRID_ANSWER_BYTES + ENVELOPE_OVERHEAD + 256;
const isSealedSeed = (v: unknown): v is string => {
  const n = fromBase64Url(v)?.length;
  return n !== undefined && n >= MIN_SEALED_SEED_BYTES && n <= MAX_SEALED_SEED_BYTES;
};
/** Base64url text of one record's bytes, at most a record's limit. */
const isRecordText = (v: unknown): v is string => {
  const bytes = fromBase64Url(v);
  return bytes !== null && bytes.length > 0 && bytes.length <= MAX_RECORD_BYTES;
};

/** An attached disclosure's outer shape: null, or one JSON object (never an array). */
const isAttachment = (v: unknown): boolean => v === null || isRecord(v);

/** Attached credentials' outer shape: a list of 1 to MAX_APPLICATION_CREDENTIALS JSON objects, no gaps. */
const isCredentialList = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.length >= 1 &&
  v.length <= MAX_APPLICATION_CREDENTIALS &&
  Array.from({ length: v.length }, (_, i) => i).every((i) => Object.hasOwn(v, i) && isRecord(v[i]));

/** The check for each kind's body at version 1. Each takes exactly its own fields and no others. */
const BODY: { readonly [K in MessageKind]: (b: Record<string, unknown>) => boolean } = {
  text: (b) => hasOnlyKeys(b, ["text"]) && isText(b.text, block(MAX_TEXT_BYTES, true)),
  application: (b) =>
    hasOnlyKeys(b, ["postingId", "name", "note", "disclosure"], ["credentials"]) &&
    isPostingId(b.postingId) &&
    isName(b.name) &&
    isText(b.note, NOTE) &&
    isAttachment(b.disclosure) &&
    (!Object.hasOwn(b, "credentials") || isCredentialList(b.credentials)),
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
  offer: (b) => hasOnlyKeys(b, ["postingId", "fields", "letter"]) && (b.postingId === null || isPostingId(b.postingId)) && termsOfBody(b.fields, b.letter) !== null,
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
  vouch_request: (b) =>
    hasOnlyKeys(b, ["kind", "lock", "note", "offer"]) && isCredentialKind(b.kind) && isB64(b.lock, 32) && isText(b.note, NOTE) && isB64(b.offer, HYBRID_OFFER_BYTES),
  credential: (b) =>
    hasOnlyKeys(b, ["request", "issuerName", "sealedSeed", "facts"]) &&
    isMessageId(b.request) &&
    isName(b.issuerName) &&
    isSealedSeed(b.sealedSeed) &&
    Array.isArray(b.facts) &&
    b.facts.length === CREDENTIAL_PLACES &&
    Array.from({ length: CREDENTIAL_PLACES }, (_, i) => i).every((i) => Object.hasOwn(b.facts as unknown[], i) && isRecordText((b.facts as unknown[])[i])),
  credential_kept: (b) => hasOnlyKeys(b, ["id"]) && isCredentialIdText(b.id),
  opportunity_response: (b) =>
    hasOnlyKeys(b, ["poster", "opportunityId", "name", "note", "listing"]) &&
    typeof b.poster === "string" &&
    ADDRESS_TEXT.test(b.poster) &&
    isPostingId(b.opportunityId) &&
    isName(b.name) &&
    isText(b.note, NOTE) &&
    (b.listing === null || isListingIdText(b.listing)),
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

/**
 * Whether a message is a response to this poster's opportunity with this id: the poster's app asks
 * it of every response its key for that opportunity opened, and sets aside any other.
 */
export function respondsTo(message: Message, poster: string, opportunityId: PostingId): boolean {
  return message.kind === "opportunity_response" && message.body.poster === poster && message.body.opportunityId === opportunityId;
}

/** The posting a message is about, for the kinds that name one. */
export function postingOf(message: Message): PostingId | null {
  const body = message.body as { postingId?: unknown };
  return isPostingId(body.postingId) ? body.postingId : null;
}

/**
 * The terms an offer's `fields` and `letter` carry, or null: the limits first (the characters of
 * `fields`, the bytes of `letter`), then canonical base64url, then the rebuilt bytes read strictly
 * to the same letter (terms.ts, `joinTerms`).
 */
function termsOfBody(fields: unknown, letter: unknown): { readonly bytes: Uint8Array; readonly terms: Terms } | null {
  if (typeof fields !== "string" || fields.length > MAX_OFFER_FIELDS_CHARS) return null;
  // A UTF-16 unit is at least one byte of UTF-8, so more units than the limit is more bytes; the read checks the bytes.
  if (typeof letter !== "string" || letter.length > MAX_OFFER_LETTER_BYTES) return null;
  const bytes = fromBase64Url(fields);
  if (bytes === null) return null;
  const joined = joinTerms(bytes, letter);
  return joined.ok ? joined.value : null;
}

/**
 * The body of an `offer` message that carries these terms bytes, for the posting it answers or
 * null. Refuses bytes a reader refuses, with the reader's reason. Never throws.
 */
export function offerBody(postingId: PostingId | null, terms: Uint8Array): Result<MessageBody["offer"], TermsFailure | "bad_posting"> {
  if (postingId !== null && !isPostingId(postingId)) return fail("bad_posting");
  const split = splitTerms(terms);
  if (!split.ok) return split;
  return ok({ postingId, fields: toBase64Url(split.value.fields), letter: split.value.letter });
}

/**
 * The terms bytes an `offer` message carries, rebuilt as part 5 says, and what they read as. A
 * message `parseMessage` gave back always has them; anything else is `bad_body`. The bytes are
 * what the hash is taken of (`termsHash`).
 */
export function offerTerms(message: Message<"offer">): Result<{ readonly bytes: Uint8Array; readonly terms: Terms }, "bad_body"> {
  const body: unknown = message?.body;
  if (message?.kind !== "offer" || !isRecord(body)) return fail("bad_body");
  const read = termsOfBody(body.fields, body.letter);
  return read ? ok(read) : fail("bad_body");
}

/** A deep copy of plain JSON data, so what was parsed shares nothing with what came in. */
function structuredCopy(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}
