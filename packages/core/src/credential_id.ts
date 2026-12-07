// ---------------------------------------------------------------------------
// A credential's holder commitment, its root, its id, and the opening the
// worker keeps.
//
// The worker asks first. Their app makes a 32-byte secret `ws` for one ask,
// keeps it in the vault, and sends the business only its lock:
//
//   lock = taggedHash(CREDENTIAL_SECRET, ws)
//
// The business's app makes the holder commitment itself, from the lock and
// the account it is talking to (the conversation's other account, which the
// signed hello named):
//
//   wc   = taggedHash(CREDENTIAL_HOLDER, utf8(the worker's address), lock)
//
// So the commitment names the account the business's app saw, never one the
// asker chose: a lock handed over by another account's owner makes a
// commitment that other account cannot open as its own. The business writes
// the facts; its app commits to them (credential.ts) under a fresh 32-byte
// seed and computes the id:
//
//   root = commitFacts(credentialRecords(facts), seed).root
//   id   = the first 31 bytes of
//          taggedHash(CREDENTIAL_ID, utf8(the issuer's address), wc, root),
//          read as a little-endian unsigned number (below 2^248)
//
// The business signs kalux_credentials_v1's `issue(id)`, which stores an
// entry under { issuer: the signer, id }. The program never computes the id:
// to it the id is an opaque field, refused only when 0.
//
// An address goes in as its text, `aleo1` and 58 lower-case bech32m
// characters (63 bytes). That text is the one encoding of an address, so
// hashing it is as good as hashing the decoded bytes. Only the shape is
// checked here (anything out of shape, an upper-case address included, is
// refused before hashing); the checksum is chain's `isAddress`, which the app
// runs on the issuer and on a bound subject before it reads the chain or
// calls `judgeCredential`. A string of the right shape with a wrong checksum
// is no account, and is hashed here all the same.
//
// The business never receives `ws`, so neither it nor a thief of its vault
// can make a presentation that names the worker's account. A business that
// changes its own app can still make its own secret, for the worker's
// account or for any other, and issue a credential under it: the commitment
// holds against an honest app only.
//
// The opening, as the worker keeps it (in the `credentials` collection):
//
//   { "format": "kalux-credential", "v": 1,
//     "issuer": "aleo1...", "issuerName": "<name>",
//     "subject": "aleo1...", "secret": b64(32),
//     "seed": b64(32), "facts": [ b64(record) x 8 ] }
//
// Every byte string in unpadded base64url. Whoever holds the seed can show
// any of the facts. The business holds it in its `vouched` entry, which
// `vouchedAfterKept` removes once the worker says it kept the opening
// (`credential_kept`). The `credential` message carries it only sealed to a
// hybrid offer whose private halves the worker alone holds (the request's
// `offer`; app/src/credentials/seed_seal.ts), so neither that message, nor
// what the business's account can read back of its own transaction, opens
// it once the entry's copy is gone; `recordCredentialSent` still keeps a
// note in the conversation in the message's place.
// ---------------------------------------------------------------------------

import { FACT_SEED_BYTES, type FactRecord, HASH_BYTES, MAX_RECORD_BYTES, TAGS, commitFacts, decodeRecord, encodeRecord, equalBytes, fromBase64Url, taggedHash, toBase64Url, utf8 } from "@kalux/crypto";
import { type Conversation, type SendRefusal, isAddress, recordSent } from "./conversation";
import { CREDENTIAL_PLACES, type CredentialFacts, type CredentialKind, credentialFactsOf, credentialRecords } from "./credential";
import { type Message } from "./message";
import { type Name, isName } from "./names";
import { type Result, fail, hasOnlyKeys, isRecord, ok } from "./result";

/** The worker's secret behind one holder commitment. */
export const CREDENTIAL_SECRET_BYTES = 32;
/** The lock of a secret: its hash, which is all of the secret a business is given. */
export const CREDENTIAL_LOCK_BYTES = HASH_BYTES;
/** A holder commitment. */
export const CREDENTIAL_HOLDER_BYTES = HASH_BYTES;
/** The bytes of a hash an id keeps: 31, so it is always below 2^248 and fits one Aleo field. */
export const CREDENTIAL_ID_BYTES = 31;

export const CREDENTIAL_OPENING_FORMAT = "kalux-credential";
export const CREDENTIAL_OPENING_VERSION = 1;

const isBytes = (v: unknown, length: number): v is Uint8Array => v instanceof Uint8Array && v.length === length;

/** The lock of a secret: what a `vouch_request` carries in the secret's place. Refuses a secret that is not 32 bytes. */
export function holderLock(secret: unknown): Result<Uint8Array, "bad_secret"> {
  if (!isBytes(secret, CREDENTIAL_SECRET_BYTES)) return fail("bad_secret");
  return ok(taggedHash(TAGS.CREDENTIAL_SECRET, secret));
}

/**
 * The holder commitment of an account and a lock: the business's step. The
 * account is the one the business's app is talking to, never one the ask
 * names. Refuses an address out of shape, and a lock that is not 32 bytes.
 */
export function holderFromLock(subject: unknown, lock: unknown): Result<Uint8Array, "bad_address" | "bad_lock"> {
  if (!isAddress(subject)) return fail("bad_address");
  if (!isBytes(lock, CREDENTIAL_LOCK_BYTES)) return fail("bad_lock");
  return ok(taggedHash(TAGS.CREDENTIAL_HOLDER, utf8(subject), lock));
}

/**
 * The holder commitment of an account and its secret, both steps: what the
 * worker's app and a reader compute. Refuses an address out of shape, and a
 * secret that is not 32 bytes.
 */
export function holderCommitment(subject: unknown, secret: unknown): Result<Uint8Array, "bad_address" | "bad_secret"> {
  if (!isAddress(subject)) return fail("bad_address");
  const lock = holderLock(secret);
  if (!lock.ok) return lock;
  const made = holderFromLock(subject, lock.value);
  // A lock made here is always 32 bytes, so only the address could be refused, and it was checked.
  return made.ok ? made : fail("bad_address");
}

/** The 31 bytes of an id, before they are read as a number. */
export function credentialIdBytes(issuer: unknown, holder: unknown, root: unknown): Result<Uint8Array, "bad_address" | "bad_holder" | "bad_root"> {
  if (!isAddress(issuer)) return fail("bad_address");
  if (!isBytes(holder, CREDENTIAL_HOLDER_BYTES)) return fail("bad_holder");
  if (!isBytes(root, HASH_BYTES)) return fail("bad_root");
  return ok(taggedHash(TAGS.CREDENTIAL_ID, utf8(issuer), holder, root).slice(0, CREDENTIAL_ID_BYTES));
}

/** Bytes read as a little-endian unsigned number. */
function littleEndian(bytes: Uint8Array): bigint {
  let n = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i] as number);
  return n;
}

/**
 * The id kalux_credentials_v1 stores the credential under (with the issuer).
 * "zero" for the one id in 2^248 the program refuses; an app that meets it
 * makes a new seed.
 */
export function credentialId(issuer: unknown, holder: unknown, root: unknown): Result<bigint, "bad_address" | "bad_holder" | "bad_root" | "zero"> {
  const bytes = credentialIdBytes(issuer, holder, root);
  if (!bytes.ok) return bytes;
  const id = littleEndian(bytes.value);
  return id === 0n ? fail("zero") : ok(id);
}

// ---- Issuing (the business's app) ---------------------------------------------------------

/** What the business's app works out before Shield is asked: the records, their root and the id. */
export type PreparedCredential = {
  readonly issuer: string;
  readonly issuerName: Name;
  readonly subject: string;
  /** The lock the ask carried. */
  readonly lock: Uint8Array;
  /** The holder commitment made here from `subject` and `lock`. */
  readonly holder: Uint8Array;
  readonly seed: Uint8Array;
  readonly facts: CredentialFacts;
  /** The 8 records' canonical bytes, place by place. */
  readonly records: readonly Uint8Array[];
  readonly root: Uint8Array;
  readonly id: bigint;
};

/**
 * The root and id of a credential the business vouches, over facts already
 * checked (`validateCredentialFacts`) and a fresh seed from the caller (never
 * one used before). The business's own address is `issuer`; `subject` is the
 * conversation's other account, as this app knows it from the signed hello,
 * and `lock` what its ask carried. The holder commitment is made here from
 * those two, so it names that account and no other. An account cannot vouch
 * for itself.
 */
export function prepareCredential(input: {
  readonly issuer: string;
  readonly issuerName: string;
  readonly subject: string;
  readonly lock: Uint8Array;
  readonly facts: CredentialFacts;
  readonly seed: Uint8Array;
}): Result<PreparedCredential, "bad_address" | "bad_name" | "bad_lock" | "bad_seed" | "bad_facts" | "zero"> {
  try {
    const { issuer, issuerName, subject, lock, facts, seed } = input;
    if (!isAddress(issuer) || !isAddress(subject) || issuer === subject) return fail("bad_address");
    if (!isName(issuerName)) return fail("bad_name");
    const holder = holderFromLock(subject, lock);
    if (!holder.ok) return fail("bad_lock");
    if (!isBytes(seed, FACT_SEED_BYTES)) return fail("bad_seed");
    const records = credentialRecords(facts);
    const encoded = records.map((r) => encodeRecord(r));
    // The facts must read back as the same facts: what the form checks (each value in its kept
    // form, an end not before its start) is checked again here, on the records themselves.
    const back = credentialFactsOf(encoded.map((b) => decodeRecord(b) as FactRecord));
    if (!back.ok) return fail("bad_facts");
    const root = commitFacts(records, seed).root;
    const id = credentialId(issuer, holder.value, root);
    if (!id.ok) return id.reason === "zero" ? fail("zero") : fail("bad_lock");
    return ok({ issuer, issuerName, subject, lock: lock.slice(), holder: holder.value, seed: seed.slice(), facts: back.value, records: encoded, root, id: id.value });
  } catch {
    return fail("bad_facts");
  }
}

// ---- The opening (the worker's) ------------------------------------------------------------

/** The opening as it is kept and sent: all text. */
export type CredentialOpening = {
  readonly format: typeof CREDENTIAL_OPENING_FORMAT;
  readonly v: typeof CREDENTIAL_OPENING_VERSION;
  readonly issuer: string;
  readonly issuerName: Name;
  readonly subject: string;
  readonly secret: string;
  readonly seed: string;
  readonly facts: readonly string[];
};

/** An opening read back: its parts as bytes, the words, and what follows from them. */
export type OpenedCredential = {
  readonly issuer: string;
  readonly issuerName: Name;
  readonly subject: string;
  readonly secret: Uint8Array;
  readonly seed: Uint8Array;
  readonly records: readonly Uint8Array[];
  readonly facts: CredentialFacts;
  readonly holder: Uint8Array;
  readonly root: Uint8Array;
  readonly id: bigint;
};

const b64 = (v: unknown, length?: number): Uint8Array | null => {
  const bytes = fromBase64Url(v);
  return bytes !== null && (length === undefined || bytes.length === length) ? bytes : null;
};

/** 8 records as base64url text, each a canonical record. Null when any is not. */
export function recordsFromText(raw: unknown): { records: Uint8Array[]; decoded: FactRecord[] } | null {
  if (!Array.isArray(raw) || raw.length !== CREDENTIAL_PLACES) return null;
  const records: Uint8Array[] = [];
  const decoded: FactRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (!Object.hasOwn(raw, i)) return null;
    const bytes = b64(raw[i]);
    if (bytes === null || bytes.length === 0 || bytes.length > MAX_RECORD_BYTES) return null;
    const record = decodeRecord(bytes);
    if (record === null) return null;
    records.push(bytes);
    decoded.push(record);
  }
  return { records, decoded };
}

/** Everything an opening's parts lead to, or why they do not fit together. */
function openParts(parts: {
  issuer: unknown;
  issuerName: unknown;
  subject: unknown;
  secret: Uint8Array | null;
  seed: Uint8Array | null;
  facts: unknown;
}): Result<OpenedCredential, "malformed" | "bad_facts"> {
  const { issuer, issuerName, subject, secret, seed } = parts;
  if (!isAddress(issuer) || !isAddress(subject) || !isName(issuerName) || secret === null || seed === null) return fail("malformed");
  // No account vouches for itself: the form refuses it, and so does an opening.
  if (issuer === subject) return fail("malformed");
  const records = recordsFromText(parts.facts);
  if (records === null) return fail("malformed");
  const facts = credentialFactsOf(records.decoded);
  if (!facts.ok) return fail("bad_facts");
  const holder = holderCommitment(subject, secret);
  if (!holder.ok) return fail("malformed");
  const root = commitFacts(records.decoded, seed).root;
  const id = credentialId(issuer, holder.value, root);
  if (!id.ok) return fail("malformed");
  return ok({ issuer, issuerName, subject, secret, seed, records: records.records, facts: facts.value, holder: holder.value, root, id: id.value });
}

/**
 * An opening as kept or received, checked: the format and version, both
 * addresses (two different accounts), the name, a secret and a seed of 32
 * bytes, and exactly 8 records that are a credential's, place by place.
 * Never throws.
 */
export function parseCredentialOpening(raw: unknown): Result<OpenedCredential, "malformed" | "bad_facts"> {
  try {
    if (!isRecord(raw) || !hasOnlyKeys(raw, ["format", "v", "issuer", "issuerName", "subject", "secret", "seed", "facts"])) return fail("malformed");
    if (raw.format !== CREDENTIAL_OPENING_FORMAT || raw.v !== CREDENTIAL_OPENING_VERSION) return fail("malformed");
    return openParts({
      issuer: raw.issuer,
      issuerName: raw.issuerName,
      subject: raw.subject,
      secret: b64(raw.secret, CREDENTIAL_SECRET_BYTES),
      seed: b64(raw.seed, FACT_SEED_BYTES),
      facts: raw.facts,
    });
  } catch {
    return fail("malformed");
  }
}

/** An opened credential as the text kept in the vault. */
export function credentialOpening(opened: OpenedCredential): CredentialOpening {
  return {
    format: CREDENTIAL_OPENING_FORMAT,
    v: CREDENTIAL_OPENING_VERSION,
    issuer: opened.issuer,
    issuerName: opened.issuerName,
    subject: opened.subject,
    secret: toBase64Url(opened.secret),
    seed: toBase64Url(opened.seed),
    facts: opened.records.map((r) => toBase64Url(r)),
  };
}

// ---- Receiving (the worker's app) -----------------------------------------------------------

/** The worker's own ask, as their vault keeps it. */
export type AskForCheck = {
  readonly kind: CredentialKind;
  /** The worker's account when it asked. */
  readonly subject: string;
  /** The ask's secret, base64url. */
  readonly secret: string;
  /** The account the ask went to: the conversation's other side. */
  readonly issuer: string;
};

export type DeliveryRefusal =
  /** The `credential` message's parts are not an opening (a bad name, seed or record). */
  | "malformed"
  /** The records are not a credential's, place by place. */
  | "bad_facts"
  /** The ask is not one this app wrote (a secret or address out of shape). */
  | "bad_ask"
  /** The credential is of another kind than the one asked for. */
  | "other_kind";

/**
 * The opening a `credential` message gives, put together with the ask it
 * answers: the issuer is the ask's (the conversation's other account), the
 * subject and secret are the worker's own, so the holder commitment is the
 * ask's by construction. The app still reads the chain for the id under
 * { issuer, id } before keeping it. Never throws.
 */
export function openDelivery(ask: AskForCheck, body: { readonly issuerName: unknown; readonly seed: unknown; readonly facts: unknown }): Result<OpenedCredential, DeliveryRefusal> {
  try {
    const secret = b64(ask.secret, CREDENTIAL_SECRET_BYTES);
    if (secret === null || !isAddress(ask.subject) || !isAddress(ask.issuer) || ask.issuer === ask.subject) return fail("bad_ask");
    const opened = openParts({ issuer: ask.issuer, issuerName: body.issuerName, subject: ask.subject, secret, seed: b64(body.seed, FACT_SEED_BYTES), facts: body.facts });
    if (!opened.ok) return opened;
    if (opened.value.facts.kind !== ask.kind) return fail("other_kind");
    return opened;
  } catch {
    return fail("malformed");
  }
}

/** The lock an ask's secret makes, as base64url: what its `vouch_request` carries. Null for a secret out of shape. */
export function lockOfAsk(ask: Pick<AskForCheck, "secret">): string | null {
  const secret = b64(ask.secret, CREDENTIAL_SECRET_BYTES);
  const lock = secret === null ? null : holderLock(secret);
  return lock !== null && lock.ok ? toBase64Url(lock.value) : null;
}

/** Whether a holder commitment is the one an ask's account and secret make. */
export function isAsksHolder(ask: Pick<AskForCheck, "subject" | "secret">, holder: Uint8Array): boolean {
  const secret = b64(ask.secret, CREDENTIAL_SECRET_BYTES);
  const made = secret === null ? null : holderCommitment(ask.subject, secret);
  return made !== null && made.ok && holder instanceof Uint8Array && equalBytes(made.value, holder);
}

// ---- Sending the opening (the business's app) ------------------------------------------------

/** What the business's conversation keeps where the `credential` message it sent would be. */
export const CREDENTIAL_SENT_NOTE = "You sent a credential here.";

/**
 * Records a `credential` message this side sent, without keeping it: every
 * check `recordSent` makes runs on the message itself, and what is stored in
 * its place is a note under the same message id (so sending it twice is still
 * refused) at the same counter. The seed and the records never reach the
 * conversation's collection or, later, its pages: the words stay in
 * `vouched`, and the seed there goes when the worker's `credential_kept`
 * arrives. Use this, never `recordSent`, for a `credential`. Any other kind
 * is refused as "not_a_credential".
 */
export function recordCredentialSent(conversation: Conversation, message: unknown, counter: number, at: number): Result<Conversation, SendRefusal | "not_a_credential"> {
  const recorded = recordSent(conversation, message, counter, at);
  if (!recorded.ok) return recorded;
  const last = recorded.value.messages[recorded.value.messages.length - 1];
  if (last === undefined || last.message.kind !== "credential") return fail("not_a_credential");
  const note: Message<"note"> = { v: last.message.v, id: last.message.id, kind: "note", body: { text: CREDENTIAL_SENT_NOTE } };
  return ok({ ...recorded.value, messages: [...recorded.value.messages.slice(0, -1), { message: note, mine: true, counter: last.counter, at: last.at }] });
}
