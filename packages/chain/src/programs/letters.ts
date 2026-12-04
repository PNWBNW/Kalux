// The letters program: private records carrying bytes the app has already sealed
// (its section in programs/README.md). Its functions (from the function table), an input builder
// per function, cutting a long message into pages, reading a record's plaintext as the wallet
// returns it, and joining pages back into one sealed byte string. A Hello record also names the
// account that signed it (`from`), set by the program.
//
// The program has no public state, so there is nothing here to read from the explorer. Anyone can
// send any record to any address under any lookup id with any bytes, so every decoder here is
// strict and every refusal is a typed answer: a record whose fields lie is junk to skip, never a
// reason to stop reading the rest.

import { LOOKUP_ID_BYTES } from "@kalux/crypto";
import { isAddress } from "../address";
import { FIELD_BYTES } from "../field";
import { fieldsToLookupId, lookupIdToFields } from "../lookup_id";
import { packBytes, unpackBytes } from "../packing";
import { LETTERS_PROGRAM } from "../program_names";
import { type Result, fail, ok } from "../result";
import { type AleoValue, parseValue } from "../value";
import { FUNCTIONS } from "../function_table";
import { type Call, addressArray, addressIn, fieldArray, fieldsIn, isWhole, lit, smallIn } from "./binding";

/** A whole short letter: 32 fields of 31 bytes. */
export const LETTER_FIELDS = 32;
export const LETTER_BYTES = LETTER_FIELDS * FIELD_BYTES; // 992
/** One page of a longer message: 256 fields of 31 bytes. */
export const PAGE_FIELDS = 256;
export const PAGE_BYTES = PAGE_FIELDS * FIELD_BYTES; // 7,936
export const MAX_PAGES = 16;
/** The largest message the pages carry: 126,976 bytes. */
export const MAX_PAGED_BYTES = MAX_PAGES * PAGE_BYTES;
/** A hello: the first message of a conversation, or the answer to one. 256 fields, as a page. */
export const HELLO_FIELDS = 256;
export const HELLO_BYTES = HELLO_FIELDS * FIELD_BYTES; // 7,936
/** `send_many` always has eight places. */
export const SEND_MANY_PLACES = 8;
/** The zero address. Nobody holds its key; the program refuses it as a recipient. */
export const ZERO_ADDRESS = "aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc";

/** Every function of the letters program, from the function table. All take private inputs. */
export const LETTERS_FUNCTIONS = FUNCTIONS[LETTERS_PROGRAM];

export type LettersFunction = keyof typeof LETTERS_FUNCTIONS;
export type LettersCall = Call<typeof LETTERS_PROGRAM, LettersFunction>;

export type LettersInputFailure =
  | "bad_address"
  | "zero_address"
  | "bad_lookup_id"
  | "zero_lookup_id"
  | "empty"
  | "too_long"
  | "bad_pages"
  | "page_out_of_range"
  | "no_recipients"
  | "too_many_recipients";

const call = (fn: LettersFunction, inputs: string[]): LettersCall => ({ program: LETTERS_PROGRAM, function: fn, inputs });

function recipient(to: unknown): Result<string, LettersInputFailure> {
  if (to === ZERO_ADDRESS) return fail("zero_address");
  return isAddress(to) ? ok(to) : fail("bad_address");
}

function lookupInput(id: unknown): Result<string, LettersInputFailure> {
  if (!(id instanceof Uint8Array) || id.length !== LOOKUP_ID_BYTES) return fail("bad_lookup_id");
  if (id.every((b) => b === 0)) return fail("zero_lookup_id");
  const fields = lookupIdToFields(id);
  return fields.ok ? ok(fieldArray(fields.value)) : fail("bad_lookup_id");
}

function bodyInputs(bytes: unknown, fieldCount: number, capacity: number): Result<[string, string], LettersInputFailure> {
  if (!(bytes instanceof Uint8Array)) return fail("empty");
  if (bytes.length === 0) return fail("empty");
  if (bytes.length > capacity) return fail("too_long");
  const packed = packBytes(bytes, fieldCount);
  if (!packed.ok) return fail("too_long");
  return ok([lit("u16", packed.value.length), fieldArray(packed.value.fields)]);
}

/**
 * `send(to, lookup, length, body)`: one letter of 1 to 992 sealed bytes to `to`, and a copy to the
 * signer. Refuses everything the program refuses (the zero address, an all-zero lookup id, a
 * length of 0 or over 992); the program has no on-chain code.
 */
export function sendInputs(to: string, lookupId: Uint8Array, sealed: Uint8Array): Result<LettersCall, LettersInputFailure> {
  const t = recipient(to);
  if (!t.ok) return t;
  const l = lookupInput(lookupId);
  if (!l.ok) return l;
  const b = bodyInputs(sealed, LETTER_FIELDS, LETTER_BYTES);
  if (!b.ok) return b;
  return ok(call("send", [t.value, l.value, ...b.value]));
}

/**
 * `send_page(to, lookup, page, pages, length, body)`: page `page` (from 0) of `pages` (1 to 16), of
 * 1 to 7,936 bytes. No copy comes back to the sender. Refuses everything the program refuses.
 */
export function sendPageInputs(to: string, lookupId: Uint8Array, page: number, pages: number, bytes: Uint8Array): Result<LettersCall, LettersInputFailure> {
  const t = recipient(to);
  if (!t.ok) return t;
  const l = lookupInput(lookupId);
  if (!l.ok) return l;
  if (!isWhole(pages, 1, MAX_PAGES)) return fail("bad_pages");
  if (!isWhole(page, 0, pages - 1)) return fail("page_out_of_range");
  const b = bodyInputs(bytes, PAGE_FIELDS, PAGE_BYTES);
  if (!b.ok) return b;
  return ok(call("send_page", [t.value, l.value, lit("u8", page), lit("u8", pages), ...b.value]));
}

/**
 * `send_many(to, lookup, length, body)`: one letter to each of 1 to 8 recipients and a copy to the
 * signer. The unused places are filled with the signer's own address, so nothing on chain shows how
 * many are real. Refuses everything the program refuses.
 */
export function sendManyInputs(recipients: readonly string[], signer: string, lookupId: Uint8Array, sealed: Uint8Array): Result<LettersCall, LettersInputFailure> {
  if (!Array.isArray(recipients) || recipients.length === 0) return fail("no_recipients");
  if (recipients.length > SEND_MANY_PLACES) return fail("too_many_recipients");
  const to: string[] = [];
  for (const r of recipients) {
    const t = recipient(r);
    if (!t.ok) return t;
    to.push(t.value);
  }
  const s = recipient(signer);
  if (!s.ok) return s;
  while (to.length < SEND_MANY_PLACES) to.push(s.value);
  const l = lookupInput(lookupId);
  if (!l.ok) return l;
  const b = bodyInputs(sealed, LETTER_FIELDS, LETTER_BYTES);
  if (!b.ok) return b;
  return ok(call("send_many", [addressArray(to), l.value, ...b.value]));
}

/**
 * `hello(to, lookup, length, body)`: the first message of a conversation, or the answer to one, of
 * 1 to 7,936 bytes, to `to`, and a copy to the signer. The program sets each record's `from` to the
 * transaction's signer, and refuses any caller but the signer (a program in the middle), so the
 * recipient holds a record naming the account that sent it and called `hello` directly. Refuses
 * everything the program refuses that a builder can know (the zero address, an all-zero lookup id,
 * a length of 0 or over 7,936); the program has no on-chain code.
 */
export function helloInputs(to: string, lookupId: Uint8Array, sealed: Uint8Array): Result<LettersCall, LettersInputFailure> {
  const t = recipient(to);
  if (!t.ok) return t;
  const l = lookupInput(lookupId);
  if (!l.ok) return l;
  const b = bodyInputs(sealed, HELLO_FIELDS, HELLO_BYTES);
  if (!b.ok) return b;
  return ok(call("hello", [t.value, l.value, ...b.value]));
}

/** A long message cut into pages of at most 7,936 bytes, in order. Refuses an empty message and one over 16 pages. */
export function splitPages(sealed: Uint8Array): Result<Uint8Array[], "empty" | "too_long"> {
  if (!(sealed instanceof Uint8Array) || sealed.length === 0) return fail("empty");
  if (sealed.length > MAX_PAGED_BYTES) return fail("too_long");
  const pages: Uint8Array[] = [];
  for (let at = 0; at < sealed.length; at += PAGE_BYTES) pages.push(sealed.slice(at, at + PAGE_BYTES));
  return ok(pages);
}

/**
 * The calls that carry `sealed` to `to`: one `send` when it fits a letter (and the sender keeps a
 * copy), otherwise one `send_page` per page, each its own transaction and approval.
 *
 * A retry must resend these same calls, from the same sealed bytes, until every page has landed.
 * Sealing again makes different bytes (each seal has its own nonce), and nothing on chain can be
 * taken back, so pages of two seals under one lookup id can never be joined (`joinPages` refuses
 * them as `conflicting_page`). The app keeps the sealed bytes until the whole message has landed,
 * and never seals a second message under a lookup id it has already sent pages under.
 */
export function messageCalls(to: string, lookupId: Uint8Array, sealed: Uint8Array): Result<LettersCall[], LettersInputFailure> {
  if (sealed instanceof Uint8Array && sealed.length <= LETTER_BYTES) {
    const one = sendInputs(to, lookupId, sealed);
    return one.ok ? ok([one.value]) : one;
  }
  const pages = splitPages(sealed);
  if (!pages.ok) return pages;
  const calls: LettersCall[] = [];
  for (let i = 0; i < pages.value.length; i++) {
    const c = sendPageInputs(to, lookupId, i, pages.value.length, pages.value[i]!);
    if (!c.ok) return c;
    calls.push(c.value);
  }
  return ok(calls);
}

// Reading records

/** A whole letter, one page of a longer message, or a hello, read from a record. */
export type LetterPiece =
  | { readonly kind: "letter"; readonly owner: string; readonly lookupId: Uint8Array; readonly bytes: Uint8Array }
  | { readonly kind: "page"; readonly owner: string; readonly lookupId: Uint8Array; readonly page: number; readonly pages: number; readonly bytes: Uint8Array }
  /** `from` is the account that signed the transaction that made it and called `hello` directly: the program sets it, no caller chooses it. */
  | { readonly kind: "signed_hello"; readonly owner: string; readonly from: string; readonly lookupId: Uint8Array; readonly bytes: Uint8Array };

export type RecordFailure =
  | "not_a_record"
  | "unknown_record"
  | "wrong_members"
  | "wrong_type"
  | "bad_lookup_id"
  | "zero_lookup_id"
  | "bad_length"
  | "bad_pages"
  | "page_out_of_range"
  | "bytes_past_length"
  | "nonzero_padding"
  | "field_out_of_range";

const PRIVATE = ["private", undefined] as const;
/** The program's two records: each data member's name and Leo type, in order. The decoder reads their shapes from here. */
export const LETTER_RECORD = { owner: "address", lookup: "[field; 2]", length: "u16", body: `[field; ${LETTER_FIELDS}]` } as const;
export const PAGE_RECORD = { owner: "address", lookup: "[field; 2]", page: "u8", pages: "u8", length: "u16", body: `[field; ${PAGE_FIELDS}]` } as const;
export const HELLO_RECORD = { owner: "address", from: "address", lookup: "[field; 2]", length: "u16", body: `[field; ${HELLO_FIELDS}]` } as const;
const LETTER_MEMBERS = Object.keys(LETTER_RECORD);
const PAGE_MEMBERS = Object.keys(PAGE_RECORD);
const HELLO_MEMBERS = Object.keys(HELLO_RECORD);

/**
 * A record of the letters program, from its plaintext as the wallet returns it: either the text,
 * or an object with `recordName` ("Letter", "Page" or "Hello") and `recordPlaintext`. Which record
 * it is follows from its members (a Page has `page`, a Hello has `from`), and a `recordName`
 * that disagrees is refused. Each data member must
 * be private (or carry no visibility), `_nonce` must be there and public, `_version` may be.
 * Refuses a record whose fields lie: a member missing or extra, a length of 0 or beyond the
 * capacity, bytes past the length or a non-zero field after it, an all-zero lookup id, a page
 * count outside 1 to 16, a page at or beyond the count.
 */
export function decodeLetterRecord(raw: unknown): Result<LetterPiece, RecordFailure> {
  let text: unknown = raw;
  let name: unknown;
  if (typeof raw === "object" && raw !== null) {
    name = (raw as { recordName?: unknown }).recordName;
    text = (raw as { recordPlaintext?: unknown }).recordPlaintext;
    if (name !== "Letter" && name !== "Page" && name !== "Hello") return fail("unknown_record");
  }
  if (typeof text !== "string") return fail("not_a_record");
  const parsed = parseValue(text);
  if (!parsed.ok || parsed.value.kind !== "struct") return fail("not_a_record");
  const members = new Map<string, AleoValue>(parsed.value.members.map(([n, v]) => [n, v] as const));
  const nonce = members.get("_nonce");
  if (!nonce || nonce.kind !== "literal" || nonce.literal.type !== "group" || nonce.visibility !== "public") return fail("not_a_record");
  const version = members.get("_version");
  if (version !== undefined && (version.kind !== "literal" || version.literal.type !== "u8" || version.visibility !== "public")) return fail("not_a_record");
  members.delete("_nonce");
  members.delete("_version");
  const names = [...members.keys()];
  const isPage = names.includes("page");
  const isHello = names.includes("from");
  if (isPage && isHello) return fail("wrong_members");
  const kind = isPage ? "Page" : isHello ? "Hello" : "Letter";
  if (name !== undefined && name !== kind) return fail("unknown_record");
  const expected = isPage ? PAGE_MEMBERS : isHello ? HELLO_MEMBERS : LETTER_MEMBERS;
  if (names.length !== expected.length || !expected.every((n, i) => names[i] === n)) return fail("wrong_members");

  const owner = addressIn(members.get("owner"), PRIVATE);
  const lookupFields = fieldsIn(members.get("lookup"), 2, PRIVATE);
  const length = smallIn(members.get("length"), (isPage ? PAGE_RECORD : isHello ? HELLO_RECORD : LETTER_RECORD).length, PRIVATE);
  const body = fieldsIn(members.get("body"), isPage ? PAGE_FIELDS : isHello ? HELLO_FIELDS : LETTER_FIELDS, PRIVATE);
  if (owner === null || lookupFields === null || length === null || body === null) return fail("wrong_type");
  let from: string | null = null;
  if (isHello) {
    from = addressIn(members.get("from"), PRIVATE);
    if (from === null) return fail("wrong_type");
  }
  const lookupId = fieldsToLookupId(lookupFields);
  if (!lookupId.ok) return fail("bad_lookup_id");
  if (lookupId.value.every((b) => b === 0)) return fail("zero_lookup_id");
  const capacity = isPage ? PAGE_BYTES : isHello ? HELLO_BYTES : LETTER_BYTES;
  if (length < 1 || length > capacity) return fail("bad_length");
  let page = 0;
  let pages = 1;
  if (isPage) {
    const p = smallIn(members.get("page"), PAGE_RECORD.page, PRIVATE);
    const ps = smallIn(members.get("pages"), PAGE_RECORD.pages, PRIVATE);
    if (p === null || ps === null) return fail("wrong_type");
    if (ps < 1 || ps > MAX_PAGES) return fail("bad_pages");
    if (p >= ps) return fail("page_out_of_range");
    page = p;
    pages = ps;
  }
  const bytes = unpackBytes(body, length);
  if (!bytes.ok) return fail(bytes.reason === "bad_length" ? "bad_length" : bytes.reason);
  if (from !== null) return ok({ kind: "signed_hello", owner, from, lookupId: lookupId.value, bytes: bytes.value });
  return ok(isPage ? { kind: "page", owner, lookupId: lookupId.value, page, pages, bytes: bytes.value } : { kind: "letter", owner, lookupId: lookupId.value, bytes: bytes.value });
}

export type JoinFailure =
  | "no_pages"
  | "not_a_page"
  | "different_owners"
  | "different_lookup_ids"
  | "bad_pages"
  | "different_counts"
  | "page_out_of_range"
  | "bad_length"
  | "conflicting_page"
  | "missing_page"
  | "short_page"
  | "fits_a_letter";

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The sealed bytes of a paged message, from its pages in any order. Every page must be owned by
 * the same account and carry the same lookup id and the same count (1 to 16), every page must be
 * below the count, and every page from 0 to the count less one must be there. The same page twice
 * with the same bytes counts once (a page sent again after a timeout can land twice); the same page
 * twice with different bytes is refused, and so a message sealed twice under one lookup id can
 * never be joined (`messageCalls` says why a retry resends the same bytes). Pages of two seals
 * that happen not to overlap do join, into bytes that will not open; only opening the seal tells.
 * Every page but the
 * last must be full (7,936 bytes) and no page empty, as `splitPages` cuts them, and a message of
 * one page must be longer than a letter, since a shorter one goes as a letter: so the join is the
 * one message `messageCalls` cut. The pieces need not come from `decodeLetterRecord`; each is
 * checked here.
 */
export function joinPages(pieces: readonly LetterPiece[]): Result<Uint8Array, JoinFailure> {
  if (!Array.isArray(pieces) || pieces.length === 0) return fail("no_pages");
  const first = pieces[0]!;
  if (first.kind !== "page") return fail("not_a_page");
  if (!isWhole(first.pages, 1, MAX_PAGES)) return fail("bad_pages");
  const byPage = new Map<number, Uint8Array>();
  for (const p of pieces) {
    if (p.kind !== "page") return fail("not_a_page");
    if (p.owner !== first.owner) return fail("different_owners");
    if (!(p.lookupId instanceof Uint8Array) || !sameBytes(p.lookupId, first.lookupId)) return fail("different_lookup_ids");
    if (p.pages !== first.pages) return fail("different_counts");
    if (!isWhole(p.page, 0, p.pages - 1)) return fail("page_out_of_range");
    if (!(p.bytes instanceof Uint8Array) || p.bytes.length === 0 || p.bytes.length > PAGE_BYTES) return fail("bad_length");
    const seen = byPage.get(p.page);
    if (seen && !sameBytes(seen, p.bytes)) return fail("conflicting_page");
    byPage.set(p.page, p.bytes);
  }
  const parts: Uint8Array[] = [];
  for (let i = 0; i < first.pages; i++) {
    const part = byPage.get(i);
    if (!part) return fail("missing_page");
    if (i < first.pages - 1 && part.length !== PAGE_BYTES) return fail("short_page");
    parts.push(part);
  }
  if (first.pages === 1 && parts[0]!.length <= LETTER_BYTES) return fail("fits_a_letter");
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return ok(out);
}
