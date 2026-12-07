// What ties a job offer to the conversation it was made in: the offer's `about`, 32 bytes the
// program carries in the JobOffer and the OfferCopy and never reads.
//
//   about = r ‖ first 16 bytes of HMAC-SHA256(pair key, "KALUX::JOB_ABOUT::v1" ‖ 0x00 ‖ r)
//
// `r` is 16 random bytes made for each offer, so two offers in one conversation never share an
// `about` and nothing ties one offer to another. Only the two accounts of the conversation hold its
// pair key (messages/keys.ts), so only they can make an `about` that checks, and the customer's app
// finds the conversation an offer belongs to by checking it against each conversation's pair key.
// An offer whose `about` checks against none came from outside every conversation this account
// has, and is ignored, as junk letters are. The pair key never leaves the vault: only the HMAC of
// it goes in the record, which Shield's proving service sees while it proves.

import { concatBytes, equalBytes, utf8 } from "@kalux/crypto";

const ABOUT_TAG = "KALUX::JOB_ABOUT::v1";
export const ABOUT_BYTES = 32;
const HALF = 16;

async function mac(pairKey: Uint8Array, r: Uint8Array): Promise<Uint8Array> {
  const subtle = globalThis.crypto.subtle;
  const key = await subtle.importKey("raw", new Uint8Array(pairKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const data = concatBytes(utf8(ABOUT_TAG), Uint8Array.of(0), r);
  return new Uint8Array(await subtle.sign("HMAC", key, data)).slice(0, HALF);
}

/** A fresh `about` for an offer in the conversation whose pair key this is. `random16` is 16 random bytes. */
export async function aboutFor(pairKey: Uint8Array, random16: Uint8Array): Promise<Uint8Array> {
  if (pairKey.length !== 32 || random16.length !== HALF) throw new Error("about: bad input");
  return concatBytes(random16, await mac(pairKey, random16));
}

/** Whether an `about` was made with this pair key. */
export async function aboutMatches(pairKey: Uint8Array, about: Uint8Array): Promise<boolean> {
  if (pairKey.length !== 32 || about.length !== ABOUT_BYTES) return false;
  return equalBytes(about.subarray(HALF), await mac(pairKey, about.slice(0, HALF)));
}
