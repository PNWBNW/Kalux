// For the tests only: a business account with a posting kept the way the posting slice will keep
// it (the hiring key pair and its ML-KEM seed in `keys`, the posting in `postings`), and a worker and a business over
// the messages' fake chain. Nothing shipped imports this file.

import {
  type AccountKind,
  type HeldCredential,
  type Keys,
  type LocalId,
  type MyPostings,
  type PostingId,
  credentialIdText,
  credentialOpening,
  emptyKeys,
  holderLock,
  messageIdFrom,
  postingIdFrom,
  prepareCredential,
  readCollection,
  validateCredentialFacts,
} from "@kalux/core";
import { exportKeyPair, generateKeyPair, hybridOffer, newKemSeed, toBase64Url } from "@kalux/crypto";
import { type VaultContext, type VaultSession, createAccount } from "@kalux/vault";
import { PASSPHRASE, memoryVault } from "../account/test_support";
import { type FakeChain, localId, me, randomBytes } from "../messages/test_support";
import type { NameLookup } from "../messages/incoming";
import { CREDENTIALS_COLLECTION } from "../credentials/service";
import type { ApplyDeps, PostingToApply } from "./service";

export type Party = { deps: ApplyDeps; ctx: VaultContext; session: VaultSession; username: string; role: "worker" | "business" };

let clock = 1_800_000_000_000;
export const now = () => (clock += 1000);

export async function party(chain: FakeChain, address: string, username: string, kind: AccountKind, lookup: NameLookup, ctx = memoryVault()): Promise<Party> {
  const role = kind === "business" ? "business" : "worker";
  const made = await createAccount(ctx, { username, role, passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  return { ctx, session: made.session, username, role, deps: { session: made.session, me: me(address, username, kind), letters: chain.port(address), lookup, now, random: randomBytes } };
}

export const newPostingId = (): PostingId => {
  const id = postingIdFrom(randomBytes(31));
  if (!id.ok) throw new Error("id");
  return id.value;
};

/** Keeps a posting with a fresh hiring key in a business's vault, and gives what an applicant reads of it on chain. */
export async function keepPosting(business: Party, title: string, postingId = newPostingId()): Promise<PostingToApply> {
  const pair = await generateKeyPair("storable");
  const saved = await exportKeyPair(pair);
  const seed = newKemSeed();
  const hiringOffer = hybridOffer(pair.publicKey, seed);
  await business.session.transaction(async (tx) => {
    const rawKeys = await tx.read("keys");
    let keys: Keys = emptyKeys();
    if (rawKeys !== undefined) {
      const r = readCollection("keys", rawKeys);
      if (!r.ok || r.value.kind !== "keys") throw new Error("keys");
      keys = r.value.value;
    }
    keys = {
      ...keys,
      hiring: { ...keys.hiring, [postingId]: { publicKey: toBase64Url(saved.publicKey), scalar: toBase64Url(saved.scalar) } },
      kemHiring: { ...keys.kemHiring, [postingId]: toBase64Url(seed) },
    };
    tx.write("keys", keys);
    const rawPostings = await tx.read("postings");
    let postings: MyPostings = { v: 1, entries: [] };
    if (rawPostings !== undefined) {
      const r = readCollection("postings", rawPostings);
      if (!r.ok || r.value.kind !== "postings") throw new Error("postings");
      postings = r.value.value;
    }
    tx.write("postings", { v: 1, entries: [...postings.entries, { ref: localId(), postingId, title, createdAt: now() }] });
  });
  saved.scalar.fill(0);
  seed.fill(0);
  return { poster: business.deps.me.address, postingId, business: business.deps.me.name, title, hiringOffer, status: "open", businessName: "held" };
}

/**
 * Keeps a credential in `who`'s vault as keeping one does (the `credentials` collection, a kept
 * entry with its opening): `issuer`, holding `name`, issued it to `subject` with the facts `raw`.
 * Gives its reference and its id, to put the entry on a fake chain.
 */
export async function keepCredential(who: Party, raw: unknown, at: { subject: string; issuer: string; name: string }): Promise<{ ref: LocalId; id: bigint }> {
  const facts = validateCredentialFacts(raw);
  const secret = randomBytes(32);
  const lock = holderLock(secret);
  if (!facts.ok || !lock.ok) throw new Error("fixture");
  const prepared = prepareCredential({ issuer: at.issuer, issuerName: at.name, subject: at.subject, lock: lock.value, facts: facts.value, seed: randomBytes(32) });
  if (!prepared.ok) throw new Error(prepared.reason);
  const request = messageIdFrom(randomBytes(16));
  if (!request.ok) throw new Error("id");
  const ref = localId();
  const entry: HeldCredential = { state: "kept", ref, conversationId: localId(), request: request.value, opening: credentialOpening({ ...prepared.value, secret }), id: credentialIdText(prepared.value.id), keptAt: now() };
  await who.session.transaction(async (tx) => {
    const before = (await tx.read(CREDENTIALS_COLLECTION)) as { v: 1; entries: HeldCredential[] } | undefined;
    tx.write(CREDENTIALS_COLLECTION, { v: 1, entries: [...(before?.entries ?? []), entry] });
  });
  return { ref, id: prepared.value.id };
}
