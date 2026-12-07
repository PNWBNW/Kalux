// Credentials in an application (slice C6), through the messages' fake chain for the letters and a
// scripted explorer for the credentials and names programs: a bound presentation rides in the
// sealed application, the business's page checks each against the hello's sender with the same
// reader as the Check page, room.ts measures them in bytes (a test holds it to what the draft
// measures), four is a ceiling only, an application that does not fit is refused before anything
// is sealed and says what to drop, one issued to another account is set apart, and lock and reopen
// keep it all on both sides.

import { describe, expect, it } from "vitest";
import { HELLO_BYTES } from "@kalux/chain";
import {
  MAX_APPLICATION_CREDENTIALS,
  type Name,
  type ReaderContext,
  parseCredentialOpening,
  presentCredential,
} from "@kalux/core";
import { unlockAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE } from "../account/test_support";
import { CREDENTIALS_COLLECTION } from "../credentials/service";
import { fakeCredentials } from "../credentials/test_support";
import { ADDRESS_C, fakeChain, localId, namesTable, randomBytes } from "../messages/test_support";
import { checkAttached, presentationBytes, presentationsFor, readKeptToAttach, repeatsOf } from "./credentials";
import { CREDENTIALS_WRAPPER, credentialsBytes, factCosts, measureRoom, whatToDrop } from "./room";
import { apply, applicationSize, draftApplication, loadPageData, receiveApplications } from "./service";
import { type Party, keepCredential as keep, keepPosting, party } from "./test_support";
import { receivedOn } from "./view";

const NAMES = namesTable({
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
});

const WORKER = ADDRESS_A;
const HIRER = ADDRESS_B;
const ISSUER = ADDRESS_C;
const ISSUER_NAME = "ridge-homes";
const TODAY: Pick<ReaderContext, "today" | "known"> = { today: "2026-12", known: [] };

const EMPLOYMENT = { kind: "employment", expires: "", fields: { role: "Site lead", from: "2024-03", to: "", place: "Yakima", hours: "full-time", summary: "" } };
const LICENCE = { kind: "licence", expires: "2027-06", fields: { name: "Journeyman electrician", number: "EL-2231", issued: "2022-06", summary: "" } };
/** An employment with a summary near the longest a credential takes: about 1,340 bytes more when shown. */
const LONG = (n: number) => ({ ...EMPLOYMENT, fields: { ...EMPLOYMENT.fields, role: `Site lead ${n}`, summary: "Ran a crew of six on steep roofs, through two winters. ".repeat(18).trim() } });

/** Keeps a credential `ridge-homes` (at ADDRESS_C) issued to the worker, unless told otherwise. */
const keepCredential = (who: Party, raw: unknown, opts: { subject?: string; issuer?: string; name?: string } = {}) =>
  keep(who, raw, { subject: opts.subject ?? WORKER, issuer: opts.issuer ?? ISSUER, name: opts.name ?? ISSUER_NAME });

async function setup() {
  const chain = fakeChain();
  const ana = await party(chain, WORKER, "ana-k", "person", NAMES);
  const cedar = await party(chain, HIRER, "cedar-roofing", "business", NAMES);
  const posting = await keepPosting(cedar, "Site lead");
  // The credentials and names programs as a scripted explorer: the issuer holds its name, and each kept credential is on chain under it.
  const creds = fakeCredentials();
  creds.register(ISSUER_NAME, ISSUER, "business");
  creds.register("ana-k", WORKER, "person");
  creds.register("cedar-roofing", HIRER, "business");
  return { chain, ana, cedar, posting, creds };
}

async function receivedBy(business: Party, session = business.session) {
  const page = await loadPageData(session);
  if (!page.ok) throw new Error(page.reason);
  const p = page.data.postings[0]!;
  const list = page.data.lists[p.postingId];
  return list ? receivedOn(page.data.book, list) : [];
}

describe("credentials in an application", () => {
  it("a bound presentation rides sealed, and the business checks it against the hello's sender", async () => {
    const { chain, ana, cedar, posting, creds } = await setup();
    const a = await keepCredential(ana, EMPLOYMENT);
    const b = await keepCredential(ana, LICENCE);
    creds.put(ISSUER, a.id, ISSUER_NAME);
    creds.put(ISSUER, b.id, ISSUER_NAME);
    const sent = await apply(ana.deps, posting, { note: "Two credentials.", facts: [], credentials: [{ ref: a.ref, chosen: [1, 2, 3] }, { ref: b.ref, chosen: [1] }] });
    expect(sent.ok && sent.outcome).toEqual({ kind: "on_chain" });
    // Sealed: no word of a credential is in the record.
    const text = chain.log.find((r) => r.owner === HIRER)!.text;
    expect(text).not.toContain("Site lead");
    expect(text).not.toContain(ISSUER_NAME);

    expect((await receiveApplications(cedar.deps)).ok).toBe(true);
    const [row] = await receivedBy(cedar);
    expect(row?.sender).toBe(WORKER);
    expect(row?.credentials).toHaveLength(2);
    // Every one is bound to the applicant's account.
    expect(row!.credentials.map((c) => (c.bound as { subject: string }).subject)).toEqual([WORKER, WORKER]);

    const outcomes = await checkAttached(creds.chain, row!.credentials, row!.sender, TODAY);
    expect(outcomes.map((o) => o.state)).toEqual(["checked", "checked"]);
    for (const o of outcomes) {
      if (o.state !== "checked") throw new Error(o.state);
      expect(o.report.holder).toEqual({ state: "sender", subject: WORKER });
      expect([o.words.setApart, o.words.checked, o.words.heading]).toEqual([false, true, `${ISSUER_NAME} says:`]);
      expect(o.words.notes).toContain("Issued to the account that sent it.");
    }
    const first = outcomes[0]!;
    if (first.state !== "checked") throw new Error("first");
    expect(first.words.facts.map((f) => `${f.label}: ${f.value}`)).toEqual(["Kind: Employment", "Role: Site lead", "From: 2024-03", "To: Still employed when issued, at block 6000000"]);
  });

  it("the business sees a credential issued to another account set apart, and one never issued refused, beside the rest", async () => {
    const { ana, cedar, posting, creds } = await setup();
    // Kept in the applicant's vault, but issued to another account (an app that moved it there).
    const theirs = await keepCredential(ana, EMPLOYMENT, { subject: ADDRESS_B });
    const mine = await keepCredential(ana, LICENCE);
    const never = await keepCredential(ana, LICENCE);
    creds.put(ISSUER, theirs.id, ISSUER_NAME);
    creds.put(ISSUER, mine.id, ISSUER_NAME);
    const sent = await apply(ana.deps, posting, { note: "", facts: [], credentials: [theirs, mine, never].map((c) => ({ ref: c.ref, chosen: [1] })) });
    expect(sent.ok).toBe(true);
    await receiveApplications(cedar.deps);
    const [row] = await receivedBy(cedar);
    const [o1, o2, o3] = await checkAttached(creds.chain, row!.credentials, row!.sender, TODAY);
    if (o1?.state !== "checked" || o2?.state !== "checked") throw new Error("checked");
    expect(o1.report.holder).toEqual({ state: "other_account", subject: ADDRESS_B });
    expect([o1.words.setApart, o1.words.checked, o1.words.warnings[0]]).toEqual([true, false, "Issued to another account, not the one that sent it."]);
    expect([o2.words.setApart, o2.words.checked]).toEqual([false, true]);
    expect(o3).toEqual({ state: "refused", reason: "not_issued" });
    // The rest of the application still reads.
    expect(row?.name).toBe("ana-k");
  });

  it("an unbound presentation inside an application is set apart as not tied to the sender", async () => {
    const { ana, creds } = await setup();
    const c = await keepCredential(ana, EMPLOYMENT);
    creds.put(ISSUER, c.id, ISSUER_NAME);
    const stored = await ana.session.transaction(async (tx) => (await tx.read(CREDENTIALS_COLLECTION)) as { entries: { opening: unknown }[] });
    const opened = parseCredentialOpening(stored.entries[0]!.opening);
    if (!opened.ok) throw new Error("opening");
    const unbound = presentCredential(opened.value, [1], false);
    if (!unbound.ok) throw new Error("present");
    const [o] = await checkAttached(creds.chain, [JSON.parse(JSON.stringify(unbound.value))], WORKER, TODAY);
    if (o?.state !== "checked") throw new Error("checked");
    expect(o.report.holder).toEqual({ state: "not_tied" });
    expect([o.words.setApart, o.words.checked, o.words.warnings[0]]).toEqual([true, false, "Not tied to this sender."]);
  });

  it("a replaced or withdrawn credential, or one past its expiry, is never read as checked", async () => {
    const { ana, cedar, posting, creds } = await setup();
    const a = await keepCredential(ana, EMPLOYMENT);
    const b = await keepCredential(ana, { ...LICENCE, expires: "2026-06" });
    creds.put(ISSUER, a.id, ISSUER_NAME, { status: 3, issuedAt: 6_000_000, changedAt: 6_000_100 });
    creds.put(ISSUER, b.id, ISSUER_NAME);
    await apply(ana.deps, posting, { note: "", facts: [], credentials: [a, b].map((c) => ({ ref: c.ref, chosen: [1] })) });
    await receiveApplications(cedar.deps);
    const [row] = await receivedBy(cedar);
    const [o1, o2] = await checkAttached(creds.chain, row!.credentials, row!.sender, TODAY);
    if (o1?.state !== "checked" || o2?.state !== "checked") throw new Error("checked");
    expect([o1.words.standing, o1.words.checked, o1.words.warnings[0]]).toEqual(["withdrawn", false, "Withdrawn by its issuer at block 6000100."]);
    expect([o2.words.expired, o2.words.checked, o2.words.warnings[0]]).toEqual([true, false, "Past the expiry its issuer wrote, 2026-06."]);
  });

  it("before the programs are live, the check says so and refuses nothing", async () => {
    const { ana, cedar, posting, creds } = await setup();
    const a = await keepCredential(ana, EMPLOYMENT);
    await apply(ana.deps, posting, { note: "", facts: [], credentials: [{ ref: a.ref, chosen: [1] }] });
    await receiveApplications(cedar.deps);
    const [row] = await receivedBy(cedar);
    // Chain's own table, where nothing is deployed.
    const real = { ...creds.chain, table: undefined };
    expect(await checkAttached(real, row!.credentials, row!.sender, TODAY)).toEqual([{ state: "unknown", reason: "not_live" }]);
  });

  it("keeps it all through lock and reopen, on both sides", async () => {
    const { ana, cedar, posting, creds } = await setup();
    const a = await keepCredential(ana, EMPLOYMENT);
    creds.put(ISSUER, a.id, ISSUER_NAME);
    await apply(ana.deps, posting, { note: "", facts: [], credentials: [{ ref: a.ref, chosen: [1, 4] }] });
    await receiveApplications(cedar.deps);
    ana.session.lock();
    cedar.session.lock();
    const anaBack = await unlockAccount(ana.ctx, { username: ana.username, role: ana.role, passphrase: PASSPHRASE });
    const cedarBack = await unlockAccount(cedar.ctx, { username: cedar.username, role: cedar.role, passphrase: PASSPHRASE });
    if (!anaBack.ok || !cedarBack.ok) throw new Error("unlock");
    const page = await loadPageData(anaBack.session);
    expect(page.ok && page.data.credentials?.map((c) => [c.ref, c.kind, c.issuerName])).toEqual([[a.ref, "employment", ISSUER_NAME]]);
    const [row] = await receivedBy(cedar, cedarBack.session);
    const [o] = await checkAttached(creds.chain, row!.credentials, row!.sender, TODAY);
    expect(o?.state === "checked" && [o.report.holder.state, o.words.checked]).toEqual(["sender", true]);
  });
});

describe("refused before anything is sealed", () => {
  it("a fifth credential, even when it would fit", async () => {
    const { chain, ana, posting } = await setup();
    const refs = [];
    for (let i = 0; i < MAX_APPLICATION_CREDENTIALS + 1; i++) refs.push((await keepCredential(ana, { ...LICENCE, fields: { ...LICENCE.fields, number: `N${i}` } })).ref);
    const picks = refs.map((ref) => ({ ref, chosen: [1] }));
    // Five short ones would fit in bytes.
    const made = await presentationsFor(ana.deps, picks.slice(0, 4));
    if (!made.ok) throw new Error(made.reason);
    const sizes = made.credentials.map(presentationBytes);
    const bare = applicationSize(posting.postingId, "ana-k" as Name, { note: "", disclosure: null })!;
    expect(bare + credentialsBytes([...sizes, sizes[0]!])).toBeLessThan(HELLO_BYTES);
    expect(await apply(ana.deps, posting, { note: "", facts: [], credentials: picks })).toEqual({ ok: false, reason: "too_many_credentials" });
    expect(draftApplication(ana.deps.me, posting, { note: "", disclosure: null, credentials: [...made.credentials, made.credentials[0]!] })).toEqual({ ok: false, reason: "too_many_credentials" });
    expect(measureRoom(posting.postingId, "ana-k" as Name, "", null, [], sizes)?.credentialsLeft).toBe(0);
    expect(chain.log).toHaveLength(0);
  });

  it.each([
    // A bound employment with a long summary is about 3.9 KB: two do not fit beside the rest, either one alone does.
    [2, "any", 1],
    // Four do not fit; only one does, so three must go together.
    [4, "all", 3],
  ] as const)("%i long credentials that do not fit one record: refused, nothing sealed, and the room says what to drop", async (count, kind, dropped) => {
    const { chain, ana, posting } = await setup();
    const refs = [];
    for (let i = 0; i < count; i++) refs.push((await keepCredential(ana, LONG(i))).ref);
    const picks = refs.map((ref) => ({ ref, chosen: [1, 2, 3, 4, 5, 6] }));
    const made = await presentationsFor(ana.deps, picks);
    if (!made.ok) throw new Error(made.reason);
    const sizes = made.credentials.map(presentationBytes);
    expect(sizes.every((n) => n > 3_000 && n < 4_500)).toBe(true);
    const room = measureRoom(posting.postingId, "ana-k" as Name, "", null, [], sizes)!;
    expect(room.left).toBeLessThan(0);
    expect(room.drop?.kind).toBe(kind);
    expect(room.drop?.items.every((i) => i.kind === "credential")).toBe(true);
    expect(await apply(ana.deps, posting, { note: "", facts: [], credentials: picks })).toEqual({ ok: false, reason: "too_long" });
    expect(chain.log).toHaveLength(0);
    // Dropping what the room names makes it fit.
    const drop = kind === "any" ? room.drop!.items.slice(0, 1) : room.drop!.items;
    expect(drop).toHaveLength(dropped);
    const fewer = picks.filter((_, i) => !drop.some((d) => d.index === i));
    const sent = await apply(ana.deps, posting, { note: "", facts: [], credentials: fewer });
    expect(sent.ok && sent.outcome).toEqual({ kind: "on_chain" });
  });

  it("a credential no longer kept, picked twice, or with nothing chosen", async () => {
    const { chain, ana, posting } = await setup();
    const a = await keepCredential(ana, EMPLOYMENT);
    expect(await apply(ana.deps, posting, { note: "", facts: [], credentials: [{ ref: localId(), chosen: [1] }] })).toEqual({ ok: false, reason: "credential_changed" });
    expect(await apply(ana.deps, posting, { note: "", facts: [], credentials: [{ ref: a.ref, chosen: [1] }, { ref: a.ref, chosen: [2] }] })).toEqual({ ok: false, reason: "credential_twice" });
    expect(await apply(ana.deps, posting, { note: "", facts: [], credentials: [{ ref: a.ref, chosen: [] }] })).toEqual({ ok: false, reason: "credential_empty" });
    expect(chain.log).toHaveLength(0);
  });
});

describe("the room, in bytes", () => {
  it("is exactly what the draft measures, with facts and credentials together", async () => {
    const { ana, posting } = await setup();
    const refs = [(await keepCredential(ana, EMPLOYMENT)).ref, (await keepCredential(ana, LICENCE)).ref, (await keepCredential(ana, LONG(1))).ref];
    for (const count of [0, 1, 2, 3]) {
      const made = await presentationsFor(ana.deps, refs.slice(0, count).map((ref) => ({ ref, chosen: [1, 2, 3] })));
      if (!made.ok) throw new Error(made.reason);
      for (const note of ["", "I can start Monday.", "é".repeat(400)]) {
        const room = measureRoom(posting.postingId, "ana-k" as Name, note, null, [], made.credentials.map(presentationBytes))!;
        const draft = draftApplication(ana.deps.me, posting, { note, disclosure: null, credentials: made.credentials });
        if (!draft.ok) throw new Error(draft.reason);
        expect(room.largest, `${count} ${note.length}`).toBe(draft.draft.largest);
        expect(room.credentialsLeft).toBe(MAX_APPLICATION_CREDENTIALS - count);
      }
    }
    expect(CREDENTIALS_WRAPPER).toBe(17);
    expect(credentialsBytes([])).toBe(0);
    expect(credentialsBytes([100, 200])).toBe(17 + 300 + 1);
  });

  it("with resume facts beside them, still exactly, and a typical credential costs about a kilobyte", async () => {
    const { ana, posting } = await setup();
    const { editResume, loadResume } = await import("../resume/service");
    for (const fact of [{ kind: "skill", fields: { name: "Roof repair" } }, { kind: "skill", fields: { name: "Gutters" } }]) {
      const now = await loadResume(ana.session);
      if (!now.ok) throw new Error(now.reason);
      const r = await editResume({ session: ana.session, random: randomBytes }, now.kept.facts, { kind: "add", fact });
      if (!r.ok) throw new Error(r.reason);
    }
    const now = await loadResume(ana.session);
    if (!now.ok) throw new Error(now.reason);
    const prepared = await editResume({ session: ana.session, random: randomBytes }, now.kept.facts, { kind: "prepare" });
    if (!prepared.ok) throw new Error(prepared.reason);
    const kept = prepared.kept;
    const ref = (await keepCredential(ana, EMPLOYMENT)).ref;
    const made = await presentationsFor(ana.deps, [{ ref, chosen: [1, 2, 3, 4] }]);
    if (!made.ok) throw new Error(made.reason);
    const size = presentationBytes(made.credentials[0]!);
    // Bound, 5 of 8 places shown, no summary: roughly 1.5 KB of the 7,936.
    expect(size).toBeGreaterThan(1_000);
    expect(size).toBeLessThan(2_000);
    const { showKept } = await import("../resume/service");
    const shown = showKept(kept, [0, 1]);
    if (!shown.ok) throw new Error(shown.reason);
    const room = measureRoom(posting.postingId, "ana-k" as Name, "Hello.", factCosts(kept), [0, 1], [size])!;
    const draft = draftApplication(ana.deps.me, posting, { note: "Hello.", disclosure: shown.value.disclosure, credentials: made.credentials });
    expect(draft.ok && draft.draft.largest).toBe(room.largest);
  });

  it("holds the page's numbers: about 1,000 bytes for one short field, about 4,200 at the longest, four short ones fit, two long ones do not", async () => {
    const { ana, posting } = await setup();
    const SKILL = { kind: "skill", expires: "", fields: { skill: "Tiling", level: "competent", summary: "" } };
    const LONGEST = { kind: "employment", expires: "2030-01", fields: { role: "r".repeat(120), from: "2020-01", to: "2021-01", place: "p".repeat(120), hours: "full-time", summary: "s".repeat(1_000) } };
    const short = await presentationsFor(ana.deps, [{ ref: (await keepCredential(ana, SKILL)).ref, chosen: [1] }]);
    const longest = await presentationsFor(ana.deps, [{ ref: (await keepCredential(ana, LONGEST)).ref, chosen: [1, 2, 3, 4, 5, 6] }]);
    if (!short.ok || !longest.ok) throw new Error("present");
    const one = presentationBytes(short.credentials[0]!);
    const most = presentationBytes(longest.credentials[0]!);
    expect(one).toBeGreaterThan(900);
    expect(one).toBeLessThan(1_100);
    expect(most).toBeGreaterThan(4_000);
    expect(most).toBeLessThan(4_400);
    // Four two-field skills fit beside a name of 31 characters, the longest a name takes; two of the longest do not, one does.
    const name = "a".repeat(31) as Name;
    const four = [];
    for (let i = 0; i < 4; i++) four.push({ ref: (await keepCredential(ana, { ...SKILL, fields: { ...SKILL.fields, skill: `Tiling ${i}` } })).ref, chosen: [1, 2] });
    const made = await presentationsFor(ana.deps, four);
    if (!made.ok) throw new Error(made.reason);
    expect(measureRoom(posting.postingId, name, "", null, [], made.credentials.map(presentationBytes))!.left).toBeGreaterThanOrEqual(0);
    expect(measureRoom(posting.postingId, name, "", null, [], [most, most])!.left).toBeLessThan(0);
    expect(measureRoom(posting.postingId, name, "", null, [], [most])!.left).toBeGreaterThanOrEqual(0);
  });

  it("says what to drop: one item alone when one is enough, the smallest loss first; otherwise the fewest together", () => {
    const costs = { wrapper: 100, each: [400, 600, 2_000] };
    const bare = 1_500;
    // 1,500 + facts (100 + 400, 601, 2,001) + credentials (17 + 3,000, 2,501) = 10,120: over by 2,184.
    // No fact alone saves that much; either credential does, the shorter one first.
    const drop = whatToDrop(bare, costs, [0, 1, 2], [3_000, 2_500]);
    expect(drop).toEqual({ kind: "any", items: [{ kind: "credential", index: 1 }, { kind: "credential", index: 0 }] });
    // Over by less, a fact alone is enough, and the smallest loss comes first.
    expect(whatToDrop(bare, costs, [0, 1], [3_000, 2_500])?.items[0]).toEqual({ kind: "fact", index: 0 });
    // Within the room: nothing to drop.
    expect(whatToDrop(bare, costs, [0], [1_000])).toBeNull();
    // No one item is enough: the fewest together, the largest saving first.
    const together = whatToDrop(bare, costs, [2], [3_000, 2_400, 2_400]);
    expect(together?.kind).toBe("all");
    expect(together?.items.slice(0, 1)).toEqual([{ kind: "credential", index: 0 }]);
    const left = [3_000, 2_400, 2_400].filter((_, i) => !together!.items.some((d) => d.kind === "credential" && d.index === i));
    const facts = together!.items.some((d) => d.kind === "fact") ? [] : [2];
    expect(bare + (facts.length ? costs.wrapper + 2_000 : 0) + credentialsBytes(left)).toBeLessThanOrEqual(HELLO_BYTES);
  });
});

describe("the kept credentials the Apply panel lists", () => {
  it("none kept: an empty list", async () => {
    const { ana } = await setup();
    const page = await loadPageData(ana.session);
    expect(page.ok && page.data.credentials).toEqual([]);
  });

  it("one kept entry whose opening does not parse: null, so the page says they did not read, never that none is kept", async () => {
    const { ana } = await setup();
    await keepCredential(ana, EMPLOYMENT);
    await keepCredential(ana, LICENCE);
    await ana.session.transaction(async (tx) => {
      const before = (await tx.read(CREDENTIALS_COLLECTION)) as { v: 1; entries: Record<string, unknown>[] };
      tx.write(CREDENTIALS_COLLECTION, { ...before, entries: before.entries.map((e, i) => (i === 0 ? { ...e, opening: { broken: true } } : e)) });
    });
    expect(await ana.session.transaction((tx) => readKeptToAttach(tx))).toBeNull();
    const page = await loadPageData(ana.session);
    expect(page.ok && page.data.credentials).toBeNull();
  });

  it("a collection that does not read at all: null", async () => {
    const { ana } = await setup();
    await keepCredential(ana, EMPLOYMENT);
    await ana.session.transaction(async (tx) => {
      tx.write(CREDENTIALS_COLLECTION, { v: 99, entries: "no" });
    });
    const page = await loadPageData(ana.session);
    expect(page.ok && page.data.credentials).toBeNull();
  });
});

describe("one credential attached more than once by another app", () => {
  it("each repeat names the place of the first, and a different credential is not a repeat", async () => {
    const { ana, creds } = await setup();
    const a = await keepCredential(ana, EMPLOYMENT);
    const b = await keepCredential(ana, LICENCE);
    creds.put(ISSUER, a.id, ISSUER_NAME);
    creds.put(ISSUER, b.id, ISSUER_NAME);
    const one = await presentationsFor(ana.deps, [{ ref: a.ref, chosen: [1] }]);
    const other = await presentationsFor(ana.deps, [{ ref: a.ref, chosen: [1, 3] }, { ref: b.ref, chosen: [1] }]);
    if (!one.ok || !other.ok) throw new Error("present");
    const [p] = one.credentials;
    const [pFields, q] = other.credentials;
    // The same credential with other fields shown is still the same credential.
    const outcomes = await checkAttached(creds.chain, [p!, q!, p!, pFields!], WORKER, TODAY);
    expect(outcomes.map((o) => o.state === "checked" && o.words.checked)).toEqual([true, true, true, true]);
    expect(repeatsOf(outcomes)).toEqual([null, null, 1, 1]);
  });

  it("refused outcomes are never counted as repeats", () => {
    const refused = { state: "refused", reason: "malformed" } as const;
    expect(repeatsOf([refused, refused])).toEqual([null, null]);
  });
});
