// For the tests only: a fake reviews program over a scripted explorer, and a reviews port over it
// for one account. Nothing shipped imports this file. The test that uses it puts the reviews and
// names programs in chain's table (its deployments are replaced, as the wallet's own tests do).
//
// The fake follows kalux_reviews_v1 as chain's bindings describe it (the hand-off's shape,
// docs/architecture/HANDOFF.md, part 3): `offer` gives the acceptor a JobOffer and the business an
// OfferCopy, both with the offer id (here a hash of the nonce, the two accounts, `about`, the kind,
// the terms hash and the partner, not the deadline) and the kind, terms hash and partner;
// `accept` spends the JobOffer and gives the acceptor a ReviewTicket, the business a JobAccepted
// and the onward account an Accepted, the first two with the job id (a hash of the offer id and
// the salt) and the last two with the hand-off value (a hash of the offer id, the salt and the
// partner). `accept` is refused on chain when the height is past its `valid_until`, the record is
// spent, or the onward account is the business or the zero address; `offer` when the fee setting
// is not 0 or its kind, terms or `ext` are ones the program refuses. `extend` spends the
// business's OfferCopy and gives the acceptor an Extension (a slip) and the business a new copy
// with the later deadline; refused when the copy is spent or not the signer's, or the deadline is
// not later or past MAX_ACCEPT_BY. `accept_extended` spends a JobOffer and a slip of the same offer
// and business, later than the offer's own deadline, and makes the three records of `accept` with
// the slip's deadline; refused past its `valid_until`, past the slip's deadline, or with either
// record spent. The explorer answers the height, `name_of`, `account_kind`, `settings` and the
// transactions the fake has seen.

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
  ZERO_ADDRESS,
  REVIEW_MAX_ACCEPT_BY,
  decodeAuthoredRecord,
  decodeExtensionRecord,
  decodeJobOfferAnyKind,
  decodeOfferCopyRecord,
  decodeReviewTicketRecord,
  nameKey,
  programTable,
  reviewSlotText,
} from "@kalux/chain";
import { type AccountKind, type Terms, type TermsKind, encodeTerms } from "@kalux/core";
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
export const ACCEPT_FN = reviewsFn((n) => n.includes("salt") && n.includes("offer") && !n.includes("slip"));
/** The function that moves an offer's deadline later, and the acceptance that takes its slip. */
export const EXTEND_FN = reviewsFn((n) => n.includes("copy"));
export const ACCEPT_EXTENDED_FN = reviewsFn((n) => n.includes("salt") && n.includes("slip"));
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

/**
 * Terms bytes of each kind, as core writes them: the fields of part 4's vectors with a salt drawn
 * from `seed`, so two seeds give two terms hashes and so two offer ids.
 */
export function termsFor(kind: TermsKind = 1, seed = 1): Uint8Array {
  const salt = new Uint8Array(32).map((_, i) => (seed * 31 + i) & 0xff);
  const date = (year: number, month: number, day: number) => ({ year, month, day });
  const values: Terms =
    kind === 1
      ? { kind, salt, title: "Finish carpenter", employmentType: 1, payType: 1, currency: 1, rate: 3250, payFrequency: 2, startDate: date(2027, 1, 4), minutesAWeek: 2400, weekStart: 1, workDays: 31, letter: "Welcome to the crew." }
      : kind === 2
        ? { kind, salt, title: "Kitchen repaint", scope: "Walls and ceiling, two coats.", priceType: 1, currency: 1, amount: 185000, startDate: date(2027, 2, 1), endDate: date(2027, 2, 5), closes: 2, warrantyDays: 0, letter: "" }
        : { kind, salt, title: "Framing subcontract", relationship: 1, provider: 2, scope: "Frame two houses to the drawings.", priceType: 1, currency: 1, amount: 4200000, startDate: date(2027, 3, 15), endDate: date(2027, 5, 28), netDays: 30, letter: "" };
  const bytes = encodeTerms(values);
  if (!bytes.ok) throw new Error(`the test terms do not write: ${bytes.reason}`);
  return bytes.value;
}

/** What a caller gives sendOffer in the tests: a job offer `days` ahead with no partner app, unless told otherwise. */
export const offerOf = (days = 14, over: { kind?: TermsKind; partner?: number; seed?: number; terms?: Uint8Array } = {}) => {
  const kind = over.kind ?? 1;
  return { days, kind, partner: over.partner ?? 0, terms: over.terms ?? termsFor(kind, over.seed ?? 1) };
};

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
  /** `partners`, by partner id: the u8 on chain (1 active, 2 retired); an id not here was never added. Partner 1 starts active. */
  readonly partners: Map<number, number>;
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
      } else if (mapping === "partners") {
        const status = fake.partners.get(Number(key.replace(/u16$/, "")));
        body = status === undefined ? null : `${status}u8`;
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

  // Each offer's `about` as `offer` took it, for the copies `extend` makes.
  const aboutOf = new Map<string, string>();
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
    partners: new Map([[1, 1]]),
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
        const [to, nonce, acceptBy, about, kind, terms, partner, ext] = call.inputs as string[];
        const k = Number(literal(kind, "u8"));
        if (![1, 2, 3].includes(k) || literal(terms, "field") === "0" || literal(ext, "field") !== "0" || to === signer) return "rejected";
        const offerId = hashField("offer", nonce!, to!, signer, about!, kind!, terms!, partner!).toString();
        aboutOf.set(offerId, about!);
        const u32 = literal(acceptBy, "u32")!;
        const said: [string, string][] = [["kind", kind!], ["terms", terms!], ["partner", partner!], ["ext", ext!]];
        fake.held.push({ owner: to!, recordName: "JobOffer", plaintext: plaintext([["owner", to!], ["business", signer], ["offer_id", `${offerId}field`], ["accept_by", `${u32}u32`], ["about", about!], ...said]), spent: false });
        fake.held.push({ owner: signer, recordName: "OfferCopy", plaintext: plaintext([["owner", signer], ["to", to!], ["offer_id", `${offerId}field`], ["accept_by", `${u32}u32`], ["about", about!], ...said]), spent: false });
        return "accepted";
      }
      if (call.function === EXTEND_FN) {
        const [record, acceptBy] = call.inputs;
        const text = typeof record === "string" ? record : (record as { recordPlaintext: string }).recordPlaintext;
        const squeeze = (t: string) => t.replace(/\s+/g, "");
        const held = fake.held.find((r) => r.recordName === "OfferCopy" && squeeze(r.plaintext) === squeeze(text) && r.owner === signer);
        const copy = decodeOfferCopyRecord(text);
        const to = Number(literal(acceptBy, "u32"));
        if (!held || held.spent || !copy.ok || !(to > copy.value.acceptBy) || to > REVIEW_MAX_ACCEPT_BY) return "rejected";
        held.spent = true;
        const c = copy.value;
        const id = `${c.offerId}field`;
        fake.held.push({ owner: c.to, recordName: "Extension", plaintext: plaintext([["owner", c.to], ["business", signer], ["offer_id", id], ["accept_by", `${to}u32`]]), spent: false });
        const about = aboutOf.get(c.offerId.toString()) ?? "";
        const said: [string, string][] = [["kind", `${c.kind}u8`], ["terms", `${c.terms}field`], ["partner", `${c.partner}u16`], ["ext", "0field"]];
        fake.held.push({ owner: signer, recordName: "OfferCopy", plaintext: plaintext([["owner", signer], ["to", c.to], ["offer_id", id], ["accept_by", `${to}u32`], ["about", about], ...said]), spent: false });
        return "accepted";
      }
      if (call.function === ACCEPT_FN || call.function === ACCEPT_EXTENDED_FN) {
        const extended = call.function === ACCEPT_EXTENDED_FN;
        const [record, slipRecord, salt, onward, validUntil] = extended ? call.inputs : [call.inputs[0], null, ...call.inputs.slice(1)];
        const textOf = (r: unknown) => (typeof r === "string" ? r : (r as { recordPlaintext: string }).recordPlaintext);
        const squeeze = (t: string) => t.replace(/\s+/g, "");
        const text = textOf(record);
        const held = fake.held.find((r) => r.recordName === "JobOffer" && squeeze(r.plaintext) === squeeze(text) && r.owner === signer);
        const offer = decodeJobOfferAnyKind(text);
        const until = Number(literal(validUntil, "u32"));
        if (!held || held.spent || !offer.ok) return "rejected";
        const o = offer.value;
        let deadline = o.acceptBy;
        let slipHeld: Held | undefined;
        if (extended) {
          const st = textOf(slipRecord);
          slipHeld = fake.held.find((r) => r.recordName === "Extension" && squeeze(r.plaintext) === squeeze(st) && r.owner === signer);
          const slip = decodeExtensionRecord(st);
          if (!slipHeld || slipHeld.spent || !slip.ok || slip.value.offerId !== o.offerId || slip.value.business !== o.business || !(slip.value.acceptBy > o.acceptBy)) return "rejected";
          deadline = slip.value.acceptBy;
        }
        if (fake.height > until || until > deadline) return "rejected";
        if (typeof onward !== "string" || !onward.startsWith("aleo1") || onward === o.business || onward === ZERO_ADDRESS) return "rejected";
        held.spent = true;
        if (slipHeld) slipHeld.spent = true;
        const offerId = o.offerId.toString();
        const job = hashField("job", offerId, String(salt)).toString();
        const handoff = hashField("handoff", offerId, String(salt), String(o.partner)).toString();
        const said: [string, string][] = [["kind", `${o.kind}u8`], ["terms", `${o.terms}field`], ["partner", `${o.partner}u16`], ["handoff", `${handoff}field`], ["accept_by", `${deadline}u32`], ["ext", `${o.ext}field`]];
        fake.held.push({ owner: signer, recordName: "ReviewTicket", plaintext: plaintext([["owner", signer], ["business", o.business], ["offer_id", `${offerId}field`], ["job", `${job}field`], ["accept_by", `${deadline}u32`]]), spent: false });
        fake.held.push({ owner: o.business, recordName: "JobAccepted", plaintext: plaintext([["owner", o.business], ["offer_id", `${offerId}field`], ["job", `${job}field`], ["onward", onward], ...said]), spent: false });
        fake.held.push({ owner: onward, recordName: "Accepted", plaintext: plaintext([["owner", onward], ["business", o.business], ["offer_id", `${offerId}field`], ...said]), spent: false });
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
