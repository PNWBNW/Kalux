// ---------------------------------------------------------------------------
// The canonical bytes of a small typed record: one fact of a resume, say.
// The same record always encodes to the same bytes, and no two different
// records encode to the same bytes, so a hash of the bytes stands for the
// record.
//
//   record = 0x01                                  the format
//          ‖ u32be(len kind) ‖ kind                ASCII
//          ‖ u32be(number of fields)
//          ‖ for each field, in ascending order of name:
//              u32be(len name) ‖ name              ASCII
//              ‖ type(1)
//              ‖ u32be(len value) ‖ value
//
//   type 0x01 text     UTF-8 of the string in Unicode form NFC
//        0x02 integer  8 bytes, big end first, two's complement (-2^63 to 2^63 - 1)
//        0x03 boolean  one byte, 0x00 or 0x01
//        0x04 bytes    as they are
//
// A kind or a name is 1 to 64 characters: a lower-case letter, then
// lower-case letters, digits and underscores. A record has 1 to 64 fields,
// a value is 4096 bytes at most, and the whole record 16384.
//
// `encodeRecord` puts text into NFC, so the same words typed two ways
// commit the same. `decodeRecord` accepts only bytes that `encodeRecord`
// would produce (it encodes what it read and compares), so there is one
// byte string per record and nothing can hide in a second spelling.
// ---------------------------------------------------------------------------

import { type Bytes, concatBytes, copyBytes, equalBytes, isBytes, readU32be, u32be, utf8, utf8ToText } from "./bytes";
import { CryptoError } from "./errors";

export type FactValue = string | bigint | boolean | Uint8Array;

/** A small typed record. An integer is a bigint; a number is refused, so 1 and 1.0 can't be confused. */
export type FactRecord = { readonly kind: string; readonly fields: { readonly [name: string]: FactValue } };

export const RECORD_FORMAT = 0x01;
export const MAX_RECORD_FIELDS = 64;
export const MAX_VALUE_BYTES = 4096;
export const MAX_RECORD_BYTES = 16384;

const NAME_SHAPE = /^[a-z][a-z0-9_]{0,63}$/;
const TYPE_TEXT = 0x01;
const TYPE_INTEGER = 0x02;
const TYPE_BOOLEAN = 0x03;
const TYPE_BYTES = 0x04;
const I64_MIN = -(2n ** 63n);
const I64_MAX = 2n ** 63n - 1n;

const bad = (message: string): never => {
  throw new CryptoError("bad_record", message);
};

function checkName(name: unknown, what: string): string {
  if (typeof name !== "string" || !NAME_SHAPE.test(name)) {
    return bad(`A record's ${what} is 1 to 64 characters: a lower-case letter, then lower-case letters, digits and underscores`);
  }
  return name;
}

function encodeValue(value: FactValue): { type: number; bytes: Bytes } {
  if (typeof value === "string") {
    let bytes: Bytes;
    try {
      bytes = utf8(value.normalize("NFC"));
    } catch {
      return bad("A text value must be well-formed Unicode");
    }
    return { type: TYPE_TEXT, bytes };
  }
  if (typeof value === "bigint") {
    if (value < I64_MIN || value > I64_MAX) return bad("An integer value must fit in 64 bits");
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setBigInt64(0, value, false);
    return { type: TYPE_INTEGER, bytes };
  }
  if (typeof value === "boolean") return { type: TYPE_BOOLEAN, bytes: new Uint8Array([value ? 0x01 : 0x00]) };
  if (isBytes(value)) return { type: TYPE_BYTES, bytes: copyBytes(value) };
  return bad("A value is text, a bigint, a boolean or bytes");
}

/** The canonical bytes of a record. Throws a CryptoError ("bad_record") for anything outside the rules above. */
export function encodeRecord(record: FactRecord): Bytes {
  if (typeof record !== "object" || record === null || typeof record.fields !== "object" || record.fields === null) {
    return bad("A record has a kind and fields");
  }
  const kind = checkName(record.kind, "kind");
  const names = Object.keys(record.fields).sort();
  if (names.length < 1 || names.length > MAX_RECORD_FIELDS) return bad(`A record has 1 to ${MAX_RECORD_FIELDS} fields`);
  const parts: Uint8Array[] = [new Uint8Array([RECORD_FORMAT]), u32be(kind.length), utf8(kind), u32be(names.length)];
  for (const name of names) {
    checkName(name, "field name");
    const { type, bytes } = encodeValue(record.fields[name] as FactValue);
    if (bytes.length > MAX_VALUE_BYTES) return bad(`A value is ${MAX_VALUE_BYTES} bytes at most`);
    parts.push(u32be(name.length), utf8(name), new Uint8Array([type]), u32be(bytes.length), bytes);
  }
  const out = concatBytes(...parts);
  if (out.length > MAX_RECORD_BYTES) return bad(`A record is ${MAX_RECORD_BYTES} bytes at most`);
  return out;
}

function decodeValue(type: number, bytes: Uint8Array): FactValue | undefined {
  switch (type) {
    case TYPE_TEXT:
      return utf8ToText(bytes) ?? undefined;
    case TYPE_INTEGER:
      return bytes.length === 8 ? new DataView(bytes.buffer, bytes.byteOffset, 8).getBigInt64(0, false) : undefined;
    case TYPE_BOOLEAN:
      return bytes.length === 1 && (bytes[0] === 0x00 || bytes[0] === 0x01) ? bytes[0] === 0x01 : undefined;
    case TYPE_BYTES:
      return copyBytes(bytes);
    default:
      return undefined;
  }
}

/** The record a canonical byte string stands for, or null when the bytes aren't canonical. Never throws. */
export function decodeRecord(bytes: unknown): FactRecord | null {
  if (!isBytes(bytes) || bytes.length > MAX_RECORD_BYTES || bytes[0] !== RECORD_FORMAT) return null;
  let at = 1;
  const take = (length: number): Uint8Array | null => {
    if (length > bytes.length - at) return null;
    const out = bytes.subarray(at, at + length);
    at += length;
    return out;
  };
  const takeLength = (): number | null => {
    const four = take(4);
    return four === null ? null : readU32be(four, 0);
  };
  const takeText = (): string | null => {
    const length = takeLength();
    const raw = length === null ? null : take(length);
    return raw === null ? null : utf8ToText(raw);
  };

  const kind = takeText();
  const count = takeLength();
  if (kind === null || count === null || count < 1 || count > MAX_RECORD_FIELDS) return null;
  // No prototype: a field may be called "constructor" or "__proto__"-like names without touching the object's own.
  const fields: { [name: string]: FactValue } = Object.create(null);
  for (let i = 0; i < count; i++) {
    const name = takeText();
    const type = take(1);
    const length = takeLength();
    const raw = length === null ? null : take(length);
    if (name === null || type === null || raw === null || Object.hasOwn(fields, name)) return null;
    const value = decodeValue(type[0] ?? 0, raw);
    if (value === undefined) return null;
    fields[name] = value;
  }
  if (at !== bytes.length) return null;
  const record: FactRecord = { kind, fields };
  try {
    return equalBytes(encodeRecord(record), bytes) ? record : null;
  } catch {
    return null;
  }
}
