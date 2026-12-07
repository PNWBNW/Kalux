// For the tests only: a fake reviews program over a scripted explorer, and a reviews port over it
// for one account. Nothing shipped imports this file. The test that uses it puts the reviews and
// names programs in chain's table (its deployments are replaced, as the wallet's own tests do).
//
// The fake follows kalux_reviews_v1 as chain's bindings describe it: `offer` gives the customer a
// JobOffer and the business an OfferCopy, both with the offer id (a hash of the nonce and the two
// accounts); `accept` spends the JobOffer and gives the customer a ReviewTicket and the business a
// JobAccepted, both with the job id (a hash of the offer id and the salt). `accept` is refused on
// chain when the height is past its `valid_until` or the record is spent; `offer` when the fee
// setting is not 0. The explorer answers the height, `name_of`, `account_kind`, `settings` and
// the transactions the fake has seen.

import { createHash } from "node:crypto";
import {
  type Explorer,
  NAMES_PROGRAM,
  NETWORKS,
  REVIEWS_FUNCTIONS,
  REVIEWS_PROGRAM,
  type ReviewsCall,
  createExplorer,
  REVIEW_WINDOW,
  decodeAuthoredRecord,
  decodeJobOfferRecord,
  decodeReviewTicketRecord,
  nameKey,
  programTable,
  reviewSlotText,
} from "@kalux/chain";
import type { AccountKind } from "@kalux/core";
import { transactionId } from "../directory/test_support";
import type { ReviewsPort, SendOutcome, SendStage } from "./port";

/** A reviews function found by its inputs' names, so no function name is written out here (K-09). */
function reviewsFn(test: (names: readonly string[]) => boolean): string {
  const found = Object.entries(REVIEWS_FUNCTIONS).find(([, spec]) => !spec.admin && test(spec.inputs.map(([n]) => n)));
  if (!found) throw new Error("no such reviews function");
  return found[0];
}

/** The function that sends a job offer, and the one that accepts it. */
export const OFFER_FN = reviewsFn((n) => n.includes("nonce") && n.includes("about"));
export const ACCEPT_FN = reviewsFn((n) => n.includes("salt") && n.includes("offer"));
/** The functions that write, revise and withdraw a review, and the business's reply. */
export const REVIEW_FN = reviewsFn((n) => n.includes("ticket"));
export const REVISE_FN = reviewsFn((n) => n.includes("authored") && n.includes("stars"));
export const WITHDRAW_FN = reviewsFn((n) => n.length === 1 && n[0] === "authored");
export const REPLY_FN = reviewsFn((n) => n.includes("job") && n.includes("text"));

/** A review as the fake program keeps it: the Review struct's members, the Text literal, and the reply. */
export type FakeReview = {
  business: string;
  reviewedAt: number;
  updatedAt: number;
  revision: 0 | 1;
  status: 1 | 2 | 3;
  stars: number;
  tags: number;
  text: string;
  reply: { revision: 0 | 1; repliedAt: number; status: 1 | 2 | 3; text: string } | null;
};

/** The Text literal of no words: what withdrawal and removal leave. */
export const CLEARED_TEXT = `{ length: 0u16, words: [${Array(32).fill("0field").join(", ")}] }`;

export const idOf = (program: typeof REVIEWS_PROGRAM | typeof NAMES_PROGRAM): string => {
  const e = programTable("testnet")[program];
  if (!e.present) throw new Error(`${program} is not in the test's table`);
  return e.id;
};

/** The text the explorer gives for the reviews program in the real write path test; its SHA-256 is that test's pin. */
export const reviewsText = (): string => `program ${idOf(REVIEWS_PROGRAM)};\n`;

/** The text the explorer gives for the names program, which a review also touches; its SHA-256 is the reviews test's pin. */
export const namesText = (): string => `program ${idOf(NAMES_PROGRAM)};\n`;

export type Held = { readonly owner: string; readonly recordName: string; readonly plaintext: string; spent: boolean };

const hashField = (...parts: string[]): bigint => {
  const h = createHash("sha256").update(parts.join("|")).digest();
  let n = 0n;
  for (let i = 0; i < 31; i++) n |= BigInt(h[i]!) << BigInt(8 * i);
  return n === 0n ? 1n : n;
};

let nonceCounter = 1000;

/** A record's plaintext as the wallet hands it over: every member private, then `_nonce` and `_version`. */
export function plaintext(members: readonly (readonly [string, string])[]): string {
  const priv = (v: string) => (v.startsWith("[") ? `[\n${v.slice(1, -1).split(", ").map((x) => `    ${x}.private`).join(",\n")}\n  ]` : `${v}.private`);
  const all: [string, string][] = [...members.map(([n, v]): [string, string] => [n, priv(v)]), ["_nonce", `${nonceCounter++}group.public`], ["_version", "1u8.public"]];
  return `{\n${all.map(([n, v]) => `  ${n}: ${v}`).join(",\n")}\n}`;
}

export type QueuedEnd = { readonly outcome: SendOutcome; readonly lands: boolean };

export type FakeReviews = {
  height: number;
  offerFee: bigint;
  readonly names: Map<string, { key: bigint | null; kind: AccountKind | null }>;
  readonly held: Held[];
  readonly txs: Map<string, "accepted" | "rejected">;
  readonly explorer: Explorer;
  readonly asked: string[];
  /** The reviews on chain, by job id (decimal text). */
  readonly reviews: Map<string, FakeReview>;
  /** Each business account's reviews, in the order they were written. */
  readonly index: Map<string, string[]>;
  /** `released`, by name key (decimal text). */
  readonly released: Map<string, { by: string; height: number }>;
  /** Reads that fail, by a part of their path: the explorer answers 500. */
  readonly failing: Set<string>;
  /** Runs a call as its signer would: the records it makes, or "rejected". */
  run(signer: string, call: { readonly function: string; readonly inputs: readonly unknown[] }): "accepted" | "rejected";
  /** The port for the account at `address`. */
  port(address: string): ReviewsPort & { readonly sent: ReviewsCall[]; ends: QueuedEnd[]; before?: (call: ReviewsCall) => Promise<void> | void; recordsFail: boolean };
  /** Gives the account a name and kind on chain. */
  setName(address: string, name: string | null, kind: AccountKind | null): void;
  /** The listed records of one account, as Shield lists them. */
  listed(owner: string): unknown[];
};

export function fakeReviews(height = 2_000_000): FakeReviews {
  const asked: string[] = [];
  const base = `${NETWORKS.testnet.explorerBase}/`;
  let txSeed = 1;
  const fake = {} as FakeReviews;
  const fetch = async (url: string) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url);
    asked.push(path);
    const reviews = idOf(REVIEWS_PROGRAM);
    const names = idOf(NAMES_PROGRAM);
    let body: unknown = null;
    for (const f of fake.failing) if (path.includes(f)) return new Response("{}", { status: 500 });
    const rev = `program/${reviews}/mapping/`;
    if (path.startsWith(rev)) {
      const rest = path.slice(rev.length);
      const slash = rest.indexOf("/");
      const [mapping, key] = [rest.slice(0, slash), rest.slice(slash + 1)];
      const job = key.replace(/field$/, "");
      const r = fake.reviews.get(job);
      if (mapping === "reviews" && r) body = `{\n  business: ${r.business},\n  reviewed_at: ${r.reviewedAt}u32,\n  updated_at: ${r.updatedAt}u32,\n  revision: ${r.revision}u8,\n  status: ${r.status}u8,\n  stars: ${r.stars}u8,\n  tags: ${r.tags}u8\n}`;
      else if (mapping === "texts" && r) body = r.text;
      else if (mapping === "replies" && r?.reply) {
        const p = r.reply;
        const inner = p.text.trim().replace(/^\{/, "").replace(/\}$/, "");
        body = `{ revision: ${p.revision}u8, replied_at: ${p.repliedAt}u32, status: ${p.status}u8, ${inner} }`;
      } else if (mapping === "business_count") {
        const list = fake.index.get(key);
        body = list ? `${list.length}u32` : null;
      } else if (mapping === "business_at") {
        for (const [business, list] of fake.index) {
          list.forEach((j, i) => {
            if (reviewSlotText(business, i) === key) body = `${j}field`;
          });
        }
      } else if (mapping === "settings" && key === "0u8") body = fake.offerFee === 0n ? null : `${fake.offerFee}u64`;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (path.startsWith(`program/${names}/mapping/owner_of/`)) {
      const key = path.split("/").pop()!.replace(/field$/, "");
      for (const [address, n] of fake.names) if (n.key !== null && n.key.toString() === key) body = address;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (path.startsWith(`program/${names}/mapping/released/`)) {
      const r = fake.released.get(path.split("/").pop()!.replace(/field$/, ""));
      body = r ? `{ by: ${r.by}, height: ${r.height}u32 }` : null;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (path === "block/height/latest") body = fake.height;
    else if (path === `program/${reviews}/latest_edition`) body = 0;
    else if (path === `program/${reviews}`) body = reviewsText();
    else if (path === `program/${names}/latest_edition`) body = 0;
    else if (path === `program/${names}`) body = namesText();
    else if (path === `program/${reviews}/mapping/settings/0u8`) body = fake.offerFee === 0n ? null : `${fake.offerFee}u64`;
    else if (path.startsWith(`program/${names}/mapping/name_of/`)) {
      const n = fake.names.get(path.split("/").pop()!);
      body = n?.key ? `${n.key}field` : null;
    } else if (path.startsWith(`program/${names}/mapping/account_kind/`)) {
      const n = fake.names.get(path.split("/").pop()!);
      body = n?.kind === "business" ? "1u8" : n?.kind === "person" ? "2u8" : null;
    } else if (path.startsWith("transaction/confirmed/")) {
      const s = fake.txs.get(path.slice("transaction/confirmed/".length));
      body = s ? { status: s, type: "execute" } : null;
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, cacheMs: { mapping: 0, height: 0 } });

  const literal = (v: unknown, suffix: string): string | null => (typeof v === "string" && v.endsWith(suffix) ? v.slice(0, -suffix.length) : null);

  Object.assign(fake, {
    height,
    offerFee: 0n,
    names: new Map(),
    held: [] as Held[],
    txs: new Map(),
    explorer,
    asked,
    reviews: new Map(),
    index: new Map(),
    released: new Map(),
    failing: new Set(),
    setName(address: string, name: string | null, kind: AccountKind | null) {
      const key = name === null ? null : nameKey(name);
      fake.names.set(address, { key: key && key.ok ? key.value : null, kind });
    },
    listed(owner: string) {
      const programName = idOf(REVIEWS_PROGRAM);
      return fake.held.filter((r) => r.owner === owner).map((r) => ({ programName, recordName: r.recordName, recordPlaintext: r.plaintext, spent: r.spent }));
    },
    run(signer: string, call: { readonly function: string; readonly inputs: readonly unknown[] }): "accepted" | "rejected" {
      if (call.function === OFFER_FN) {
        if (fake.offerFee !== 0n) return "rejected";
        const [to, nonce, acceptBy, about] = call.inputs as string[];
        const offerId = hashField("offer", nonce!, to!, signer).toString();
        const u32 = literal(acceptBy, "u32")!;
        fake.held.push({ owner: to!, recordName: "JobOffer", plaintext: plaintext([["owner", to!], ["business", signer], ["offer_id", `${offerId}field`], ["accept_by", `${u32}u32`], ["about", about!]]), spent: false });
        fake.held.push({ owner: signer, recordName: "OfferCopy", plaintext: plaintext([["owner", signer], ["to", to!], ["offer_id", `${offerId}field`], ["accept_by", `${u32}u32`], ["about", about!]]), spent: false });
        return "accepted";
      }
      if (call.function === ACCEPT_FN) {
        const [record, salt, validUntil] = call.inputs;
        const text = typeof record === "string" ? record : (record as { recordPlaintext: string }).recordPlaintext;
        const squeeze = (t: string) => t.replace(/\s+/g, "");
        const held = fake.held.find((r) => r.recordName === "JobOffer" && squeeze(r.plaintext) === squeeze(text) && r.owner === signer);
        const offer = decodeJobOfferRecord(text);
        const until = Number(literal(validUntil, "u32"));
        if (!held || held.spent || !offer.ok || fake.height > until || until > offer.value.acceptBy) return "rejected";
        held.spent = true;
        const offerId = offer.value.offerId.toString();
        const job = hashField("job", offerId, String(salt)).toString();
        fake.held.push({ owner: signer, recordName: "ReviewTicket", plaintext: plaintext([["owner", signer], ["business", offer.value.business], ["offer_id", `${offerId}field`], ["job", `${job}field`], ["accept_by", `${offer.value.acceptBy}u32`]]), spent: false });
        fake.held.push({ owner: offer.value.business, recordName: "JobAccepted", plaintext: plaintext([["owner", offer.value.business], ["offer_id", `${offerId}field`], ["job", `${job}field`]]), spent: false });
        return "accepted";
      }
      return runReview(signer, call);
    },
    port(address: string) {
      const port = {
        sent: [] as ReviewsCall[],
        ends: [] as QueuedEnd[],
        before: undefined as ((call: ReviewsCall) => Promise<void> | void) | undefined,
        recordsFail: false,
        async send(call: ReviewsCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome> {
          onStage?.("checking");
          port.sent.push(call);
          if (port.before) await port.before(call);
          onStage?.("asking");
          const queued = port.ends.shift();
          const id = transactionId(txSeed++);
          if (queued) {
            if (queued.lands) fake.txs.set(id, fake.run(address, call));
            const o = queued.outcome;
            return o.kind === "maybe" ? { ...o, transactionId: o.transactionId === null ? null : id } : o;
          }
          const result = fake.run(address, call);
          fake.txs.set(id, result);
          return result === "accepted" ? { kind: "on_chain" } : { kind: "not_sent", problem: "rejected", detail: "rejected" };
        },
        async records() {
          if (port.recordsFail) return { ok: false as const, reason: "declined" };
          return { ok: true as const, records: fake.listed(address) };
        },
      };
      return port;
    },
  });
  const squeeze = (t: string) => t.replace(/\s+/g, "");
  const textOf = (r: unknown) => (typeof r === "string" ? r : (r as { recordPlaintext: string }).recordPlaintext);
  const heldOf = (name: string, r: unknown, signer: string) => fake.held.find((h) => h.recordName === name && squeeze(h.plaintext) === squeeze(textOf(r)) && h.owner === signer && !h.spent);
  const textLength = (t: string) => Number(/length:\s*(\d+)u16/.exec(t)?.[1] ?? "-1");
  const fieldsOk = (stars: string, text: string) => {
    const n = Number(literal(stars, "u8"));
    const len = textLength(text);
    return n >= 1 && n <= 5 && len >= 0 && len <= 992;
  };
  function runReview(signer: string, call: { readonly function: string; readonly inputs: readonly unknown[] }): "accepted" | "rejected" {
    const h = fake.height;
    if (call.function === REVIEW_FN) {
      const [record, stars, tags, text, validUntil] = call.inputs as [unknown, string, string, string, string];
      const ticket = heldOf("ReviewTicket", record, signer);
      const t = decodeReviewTicketRecord(textOf(record));
      const until = Number(literal(validUntil, "u32"));
      if (!ticket || !t.ok || !fieldsOk(stars, text) || h > until || until > t.value.acceptBy + REVIEW_WINDOW) return "rejected";
      const job = t.value.job.toString();
      if (fake.reviews.has(job) || fake.names.get(t.value.business)?.kind !== "business") return "rejected";
      ticket.spent = true;
      fake.reviews.set(job, { business: t.value.business, reviewedAt: h, updatedAt: h, revision: 0, status: 1, stars: Number(literal(stars, "u8")), tags: Number(literal(tags, "u8")), text, reply: null });
      fake.index.set(t.value.business, [...(fake.index.get(t.value.business) ?? []), job]);
      fake.held.push({ owner: signer, recordName: "Authored", plaintext: plaintext([["owner", signer], ["job", `${job}field`], ["revision", "0u8"]]), spent: false });
      return "accepted";
    }
    if (call.function === REVISE_FN || call.function === WITHDRAW_FN) {
      const record = call.inputs[0];
      const authored = heldOf("Authored", record, signer);
      const a = decodeAuthoredRecord(textOf(record));
      if (!authored || !a.ok) return "rejected";
      const job = a.value.job.toString();
      const r = fake.reviews.get(job);
      if (!r || r.status !== 1) return "rejected";
      if (call.function === REVISE_FN) {
        const [, stars, tags, text] = call.inputs as [unknown, string, string, string];
        if (a.value.revision !== 0 || r.revision !== 0 || !fieldsOk(stars, text)) return "rejected";
        Object.assign(r, { revision: 1, updatedAt: h, stars: Number(literal(stars, "u8")), tags: Number(literal(tags, "u8")), text });
        authored.spent = true;
        fake.held.push({ owner: signer, recordName: "Authored", plaintext: plaintext([["owner", signer], ["job", `${job}field`], ["revision", "1u8"]]), spent: false });
        return "accepted";
      }
      Object.assign(r, { status: 2, updatedAt: h, stars: 0, tags: 0, text: CLEARED_TEXT });
      if (r.reply && r.reply.status === 1) r.reply = { ...r.reply, status: 2, text: CLEARED_TEXT };
      authored.spent = true;
      return "accepted";
    }
    if (call.function === REPLY_FN) {
      const [jobLit, text] = call.inputs as [string, string];
      const job = literal(jobLit, "field");
      const r = job === null ? undefined : fake.reviews.get(job);
      if (!r || r.status !== 1 || r.business !== signer || textLength(text) < 1 || textLength(text) > 992) return "rejected";
      if (r.reply && r.reply.revision === r.revision) return "rejected";
      r.reply = { revision: r.revision, repliedAt: h, status: 1, text };
      return "accepted";
    }
    return "rejected";
  }
  return fake;
}
