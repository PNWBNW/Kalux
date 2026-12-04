// Bech32m (BIP-350), the text form of Aleo addresses (`aleo1...`) and transaction ids (`at1...`).
//
// Only what this package needs: decoding a lowercase string with a known prefix into its bytes,
// with the checksum, the character set, the length and the padding bits all checked.

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32M_CONST = 0x2bc830a3;
const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

const VALUE_OF: ReadonlyMap<string, number> = new Map([...CHARSET].map((c, i) => [c, i]));

function polymod(values: readonly number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ GENERATOR[i]!) >>> 0;
  }
  return chk;
}

function expandPrefix(prefix: string): number[] {
  const out: number[] = [];
  for (const c of prefix) out.push(c.charCodeAt(0) >>> 5);
  out.push(0);
  for (const c of prefix) out.push(c.charCodeAt(0) & 31);
  return out;
}

/** The six checksum characters' values for a prefix and data, used by the tests to build cases. */
export function bech32mChecksum(prefix: string, data: readonly number[]): number[] {
  const mod = polymod([...expandPrefix(prefix), ...data, 0, 0, 0, 0, 0, 0]) ^ BECH32M_CONST;
  return [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
}

/** Bytes as bech32m text with the given prefix. */
export function bech32mEncode(prefix: string, bytes: Uint8Array): string {
  const data: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      data.push((acc >>> bits) & 31);
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) data.push((acc << (5 - bits)) & 31);
  return `${prefix}1${[...data, ...bech32mChecksum(prefix, data)].map((v) => CHARSET[v]).join("")}`;
}

/**
 * The bytes inside `text`, when it is `<prefix>1<data><checksum>` in lowercase bech32m carrying
 * exactly `byteLength` bytes. Null for anything else: a wrong prefix, upper case, a character
 * outside the set, a wrong length, a bad checksum, or padding bits that are not zero.
 */
export function bech32mDecode(text: string, prefix: string, byteLength: number): Uint8Array<ArrayBuffer> | null {
  const dataChars = Math.ceil((byteLength * 8) / 5);
  if (typeof text !== "string" || text.length !== prefix.length + 1 + dataChars + 6) return null;
  if (!text.startsWith(`${prefix}1`)) return null;
  const values: number[] = [];
  for (const c of text.slice(prefix.length + 1)) {
    const v = VALUE_OF.get(c);
    if (v === undefined) return null;
    values.push(v);
  }
  if (polymod([...expandPrefix(prefix), ...values]) !== BECH32M_CONST) return null;
  const out = new Uint8Array(byteLength);
  let acc = 0;
  let bits = 0;
  let at = 0;
  for (const v of values.slice(0, dataChars)) {
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (acc >>> bits) & 0xff;
    }
    acc &= (1 << bits) - 1;
  }
  if (at !== byteLength || acc !== 0) return null;
  return out;
}
