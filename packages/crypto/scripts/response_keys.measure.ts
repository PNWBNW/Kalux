// How long the poster's app takes to try its response keys on one parcel (README, "Trying every
// key"). Not part of `pnpm test` (its name does not end in .test.ts); run it with
//
//   pnpm --filter @kalux/crypto exec vitest run --config scripts/measure.config.ts
//
// Ten response keys and one parcel under the poster's lookup id, 1,000-byte note. "none opens" is a
// parcel sealed to an eleventh key: all ten are tried and refused, the cost of a hello that is not a
// response to any of this poster's keys (or junk that parses). "the tenth opens" tries nine that
// fail, then the one that opens. "the first opens" is the best case. Each case runs ROUNDS times
// after WARM rounds not counted; the median and the slowest are printed per parcel.

import { expect, it } from "vitest";
import { generateKeyPair } from "../src/keys";
import { hybridOffer, newKemSeed } from "../src/hybrid";
import { type HeldResponseKey, openResponse, sealResponse } from "../src/opportunity";

const POSTER = `aleo1${"q".repeat(58)}`;
const ROUNDS = 200;
const WARM = 20;
const id = (n: number) => Uint8Array.from({ length: 31 }, (_, i) => (i === 30 ? n : 0));

async function held(n: number): Promise<{ key: HeldResponseKey; offer: Uint8Array }> {
  const pair = await generateKeyPair("storable");
  const kemSeed = newKemSeed();
  return { key: { opportunityId: id(n), pair, kemSeed }, offer: hybridOffer(pair.publicKey, kemSeed) };
}

async function sealTo(t: { key: HeldResponseKey; offer: Uint8Array }): Promise<Uint8Array> {
  const sealed = await sealResponse({ poster: POSTER, opportunityId: t.key.opportunityId, responseKey: t.offer, response: { note: "x".repeat(1000) } });
  if (!sealed.ok) throw new Error(sealed.reason);
  return sealed.value.parcel;
}

async function time(keys: readonly HeldResponseKey[], parcel: Uint8Array, opens: number | null): Promise<{ median: number; slowest: number }> {
  const ms: number[] = [];
  for (let i = 0; i < WARM + ROUNDS; i++) {
    const start = performance.now();
    const r = await openResponse({ poster: POSTER, keys, parcel });
    const took = performance.now() - start;
    expect(r.ok ? r.value.keyIndex : null).toBe(opens);
    if (i >= WARM) ms.push(took);
  }
  ms.sort((a, b) => a - b);
  return { median: ms[Math.floor(ms.length / 2)] as number, slowest: ms[ms.length - 1] as number };
}

it("measures ten response keys on one parcel", { timeout: 600_000 }, async () => {
  const ten = await Promise.all(Array.from({ length: 10 }, (_, i) => held(i + 1)));
  const keys = ten.map((t) => t.key);
  const one = [keys[0] as HeldResponseKey];
  const cases: [string, readonly HeldResponseKey[], Uint8Array, number | null][] = [
    ["ten keys, none opens", keys, await sealTo(await held(11)), null],
    ["ten keys, the tenth opens", keys, await sealTo(ten[9] as (typeof ten)[number]), 9],
    ["ten keys, the first opens", keys, await sealTo(ten[0] as (typeof ten)[number]), 0],
    ["one key, it opens", one, await sealTo(ten[0] as (typeof ten)[number]), 0],
  ];
  for (const [name, k, parcel, opens] of cases) {
    const t = await time(k, parcel, opens);
    console.log(`${name}: median ${t.median.toFixed(2)} ms, slowest ${t.slowest.toFixed(2)} ms (${ROUNDS} runs, Node ${process.version})`);
  }
});
