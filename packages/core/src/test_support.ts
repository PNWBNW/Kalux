// Tests only: a seeded generator, so property-style tests give the same cases on every run, and
// small builders. index.ts does not export this file.

import { generateKeyPair } from "@kalux/crypto";
import { type LocalId, type MessageId, type PostingId, localIdFrom, postingIdFrom } from "./ids";

/** Mulberry32: a small seeded generator of numbers in [0, 1). Not for anything secret. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const intBelow = (rand: () => number, n: number): number => Math.floor(rand() * n);
export const pick = <T>(rand: () => number, items: readonly T[]): T => items[intBelow(rand, items.length)] as T;

export function bytesFrom(rand: () => number, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = intBelow(rand, 256);
  return out;
}

let counter = 0;
/** A fresh id that is never all zero. */
export function localId(n = ++counter): LocalId {
  const bytes = new Uint8Array(16);
  new DataView(bytes.buffer).setUint32(12, n);
  bytes[0] = 0x5a;
  const r = localIdFrom(bytes);
  if (!r.ok) throw new Error("test id");
  return r.value;
}
export const messageId = (n?: number): MessageId => localId(n) as unknown as MessageId;

export function postingId(n = 1): PostingId {
  const bytes = new Uint8Array(31);
  new DataView(bytes.buffer).setUint32(27, n);
  bytes[0] = 0x11;
  const r = postingIdFrom(bytes);
  if (!r.ok) throw new Error("test posting id");
  return r.value;
}

/** The P-256 base point, compressed: a valid public key that needs no key generation. */
export const BASE_POINT = Uint8Array.from(
  "036b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296".match(/../g)!.map((h) => Number.parseInt(h, 16)),
);

export async function publicKey(): Promise<Uint8Array> {
  return (await generateKeyPair("session")).publicKey;
}
