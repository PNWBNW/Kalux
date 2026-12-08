import { MAX_FACT_SEEDS, type ResumeFact, checkResumeDisclosure, emptyKeys, localIdFrom, readCollection } from "@kalux/core";
import { fromBase64Url, toBase64Url } from "@kalux/crypto";
import { createAccount, unlockAccount } from "@kalux/vault";
import { describe, expect, it } from "vitest";
import { PASSPHRASE, memoryVault } from "../account/test_support";
import { loadPageData } from "../apply/service";
import { EMPTY_KEPT, type Kept, type ResumeDeps, disclosureForApplication, editKept, editResume, loadResume, rootOf, showKept } from "./service";

// The worker's resume over a real vault in memory: keeping facts, the commitment beside them, the
// root staying put between changes, lock and reopen, another tab's change, and what apply will
// call. The reader's side of a disclosure is core's (resume_disclosure.test.ts); here it checks
// what the vault made.

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

let count = 0;
async function worker() {
  const ctx = memoryVault();
  const username = `resume-worker-${++count}`;
  const made = await createAccount(ctx, { username, role: "worker", passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  const deps: ResumeDeps = { session: made.session, random };
  return { ctx, username, session: made.session, deps };
}

const SKILL = { kind: "skill", fields: { name: "Roof repair" } };
const JOB = { kind: "experience", fields: { role: "Roofer", employer: "Cedar Roofing", from: "2021-03" } };
const PHONE = { kind: "contact", fields: { method: "phone", value: "555 0100" } };

async function kept(deps: ResumeDeps): Promise<Kept> {
  const r = await loadResume(deps.session);
  if (!r.ok) throw new Error(r.reason);
  return r.kept;
}

async function add(deps: ResumeDeps, fact: unknown): Promise<Kept> {
  const before = await kept(deps);
  const r = await editResume(deps, before.facts, { kind: "add", fact });
  if (!r.ok) throw new Error(r.reason);
  return r.kept;
}

const hex = (b: Uint8Array | null) => (b ? toBase64Url(b) : null);

async function rawKeys(deps: ResumeDeps) {
  return deps.session.transaction(async (tx) => {
    const r = readCollection("keys", await tx.read("keys"));
    if (!r.ok || r.value.kind !== "keys") throw new Error("keys");
    return r.value.value;
  });
}

describe("keeping a resume", () => {
  it("starts empty, with no root", async () => {
    const { deps } = await worker();
    expect(await kept(deps)).toEqual(EMPTY_KEPT);
  });

  it("adds facts, cleaned, each change with a new root and one seed kept in the keys", async () => {
    const { deps } = await worker();
    const one = await add(deps, { kind: "skill", fields: { name: "  Roof repair " } });
    expect(one.facts).toEqual([SKILL]);
    const rootOne = rootOf(one);
    expect(rootOne).toHaveLength(32);
    const two = await add(deps, JOB);
    expect(two.facts).toHaveLength(2);
    expect(hex(rootOf(two))).not.toBe(hex(rootOne));
    const keys = await rawKeys(deps);
    expect(Object.keys(keys.factSeeds)).toHaveLength(1);
    expect(hex(rootOf(await kept(deps)))).toBe(hex(rootOf(two)));
  });

  it("keeps the root the same across any number of disclosures until the resume changes", async () => {
    const { deps } = await worker();
    await add(deps, SKILL);
    await add(deps, JOB);
    const now = await kept(deps);
    const a = showKept(now, [0]);
    const b = showKept(now, [1]);
    const c = await disclosureForApplication(deps, now.facts);
    if (!a.ok || !b.ok || !c.ok) throw new Error("show");
    expect(a.value.disclosure.root).toBe(b.value.disclosure.root);
    expect(c.value.disclosure.root).toBe(a.value.disclosure.root);
    expect(hex(rootOf(await kept(deps)))).toBe(hex(rootOf(now)));
    // An edit changes it; so does asking for a new root.
    const edited = await editResume(deps, now.facts, { kind: "replace", index: 0, fact: { kind: "skill", fields: { name: "Roof repair and gutters" } } });
    if (!edited.ok) throw new Error(edited.reason);
    expect(hex(rootOf(edited.kept))).not.toBe(hex(rootOf(now)));
    const fresh = await editResume(deps, edited.kept.facts, { kind: "new_root" });
    if (!fresh.ok) throw new Error(fresh.reason);
    expect(fresh.kept.facts).toEqual(edited.kept.facts);
    expect(hex(rootOf(fresh.kept))).not.toBe(hex(rootOf(edited.kept)));
    expect(Object.keys((await rawKeys(deps)).factSeeds)).toHaveLength(1);
  });

  it("what the vault shows, a reader checks: the facts chosen and nothing else", async () => {
    const { deps } = await worker();
    for (const f of [SKILL, JOB, PHONE]) await add(deps, f);
    const shown = showKept(await kept(deps), [0, 1]);
    if (!shown.ok) throw new Error(shown.reason);
    const checked = checkResumeDisclosure(shown.value.text);
    expect(checked.ok && checked.value.shown.map((s) => s.fact)).toEqual([SKILL, { ...JOB, fields: { ...JOB.fields, place: "", to: "", summary: "" } }]);
    // The text holds random salts and paths, so a short run of digits can turn up in it by chance:
    // the phone fact is looked for in the facts the text carries, read back as words.
    const parsed = JSON.parse(shown.value.text) as { facts: { fact: string }[] };
    // Nothing else in the text can carry it: the shape is pinned, so a new key would fail here.
    expect(Object.keys(parsed).sort()).toEqual(["facts", "format", "places", "root", "v"]);
    for (const f of parsed.facts) expect(Object.keys(f).sort()).toEqual(["fact", "path", "place", "salt"]);
    const carried = parsed.facts.map((f) => new TextDecoder().decode(fromBase64Url(f.fact) ?? new Uint8Array(0)));
    expect(carried).toHaveLength(2);
    expect(carried.some((f) => f.includes("Roof repair"))).toBe(true);
    expect(carried.some((f) => f.includes("555"))).toBe(false);
    expect(shown.value.text).not.toContain(toBase64Url(new TextEncoder().encode("555 0100")));
  });

  it("removes facts; the last one gone leaves no commitment and no seed", async () => {
    const { deps } = await worker();
    await add(deps, SKILL);
    const two = await add(deps, PHONE);
    const one = await editResume(deps, two.facts, { kind: "remove", index: 1 });
    if (!one.ok) throw new Error(one.reason);
    expect(one.kept.facts).toEqual([SKILL]);
    const none = await editResume(deps, one.kept.facts, { kind: "remove", index: 0 });
    if (!none.ok) throw new Error(none.reason);
    expect(none.kept).toEqual(EMPTY_KEPT);
    expect((await rawKeys(deps)).factSeeds).toEqual({});
    expect(await editResume(deps, [], { kind: "new_root" })).toEqual({ ok: false, reason: "empty" });
    expect(await editResume(deps, [], { kind: "remove", index: 0 })).toEqual({ ok: false, reason: "no_such_fact" });
  });

  it("says which field of a fact is wrong, and keeps nothing", async () => {
    const { deps } = await worker();
    const r = await editResume(deps, [], { kind: "add", fact: { kind: "experience", fields: { role: "", employer: "Cedar", from: "2021-13" } } });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("invalid");
    expect(r.problems?.map((p) => [p.field, p.code])).toEqual([
      ["role", "required"],
      ["from", "bad_format"],
    ]);
    expect(await kept(deps)).toEqual(EMPTY_KEPT);
    const unknown = await editResume(deps, [], { kind: "add", fact: { kind: "salary", fields: {} } });
    expect(unknown.ok || unknown.problems?.map((p) => p.field)).toEqual(["kind"]);
  });

  it("refuses the same fact twice, and a 61st fact", async () => {
    const { deps } = await worker();
    const one = await add(deps, SKILL);
    expect(await editResume(deps, one.facts, { kind: "add", fact: { kind: "skill", fields: { name: "Roof repair " } } })).toEqual({ ok: false, reason: "already_there" });
    let facts = one.facts;
    for (let i = 1; i < 60; i++) {
      const r = await editResume(deps, facts, { kind: "add", fact: { kind: "skill", fields: { name: `Skill ${i}` } } });
      if (!r.ok) throw new Error(r.reason);
      facts = r.kept.facts;
    }
    expect(facts).toHaveLength(60);
    expect(await editResume(deps, facts, { kind: "add", fact: { kind: "skill", fields: { name: "One more" } } })).toEqual({ ok: false, reason: "full" });
  }, 30_000);

  it("refuses an edit made from a list another tab has since changed", async () => {
    const { deps } = await worker();
    const seen = (await add(deps, SKILL)).facts;
    await editResume(deps, seen, { kind: "add", fact: JOB });
    expect(await editResume(deps, seen, { kind: "remove", index: 0 })).toEqual({ ok: false, reason: "changed_elsewhere" });
    expect((await kept(deps)).facts).toHaveLength(2);
  });

  it("an edit that changes nothing writes nothing and keeps the root", async () => {
    const { deps } = await worker();
    const one = await add(deps, SKILL);
    const same = await editResume(deps, one.facts, { kind: "replace", index: 0, fact: { kind: "skill", fields: { name: " Roof repair" } } });
    expect(same.ok && same.changed).toBe(false);
    expect(hex(rootOf(await kept(deps)))).toBe(hex(rootOf(one)));
  });
});

describe("lock and reopen", () => {
  it("keeps the facts, the seed and so the root", async () => {
    const { ctx, username, session, deps } = await worker();
    await add(deps, SKILL);
    const before = await kept(deps);
    const shownBefore = showKept(before, [0]);
    session.lock();
    await expect(loadResume(session)).rejects.toThrow();
    const back = await unlockAccount(ctx, { username, role: "worker", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    const after = await kept({ session: back.session, random });
    expect(after.facts).toEqual(before.facts);
    expect(hex(rootOf(after))).toBe(hex(rootOf(before)));
    const shownAfter = showKept(after, [0]);
    expect(shownAfter.ok && shownBefore.ok && shownAfter.value.text).toBe(shownBefore.ok ? shownBefore.value.text : "");
  });
});

describe("the disclosure an application carries", () => {
  it("shows the facts named by their words, in the resume's order, and nothing else", async () => {
    const { deps } = await worker();
    for (const f of [SKILL, JOB, PHONE]) await add(deps, f);
    const shown = await disclosureForApplication(deps, [PHONE as ResumeFact, SKILL as ResumeFact]);
    if (!shown.ok) throw new Error(shown.reason);
    const read = checkResumeDisclosure(shown.value.text);
    expect(read.ok && read.value.shown.map((s) => s.fact)).toEqual([SKILL, PHONE]);
    expect(shown.value.text).not.toContain("Cedar");
  });

  it("makes the root first when the resume has none, and keeps it", async () => {
    const { deps, session } = await worker();
    await add(deps, SKILL);
    await add(deps, JOB);
    await session.transaction(async (tx) => {
      const keys = readCollection("keys", await tx.read("keys"));
      if (!keys.ok || keys.value.kind !== "keys") throw new Error();
      tx.write("keys", { ...keys.value.value, factSeeds: {} });
    });
    expect((await kept(deps)).commitment).toBeNull();
    const job = (await kept(deps)).facts[1] as ResumeFact;
    const shown = await disclosureForApplication(deps, [job]);
    if (!shown.ok) throw new Error(shown.reason);
    expect(hex(rootOf(await kept(deps)))).toBe(hex(shown.value.root));
  });

  it("refuses nothing chosen, a fact no longer in the resume, and a fact named twice", async () => {
    const { deps } = await worker();
    await add(deps, SKILL);
    expect(await disclosureForApplication(deps, [])).toEqual({ ok: false, reason: "nothing_chosen" });
    expect(await disclosureForApplication(deps, [JOB as ResumeFact])).toEqual({ ok: false, reason: "changed_elsewhere" });
    expect(await disclosureForApplication(deps, [SKILL as ResumeFact, SKILL as ResumeFact])).toEqual({ ok: false, reason: "changed_elsewhere" });
  });
});

describe("what the vault already held", () => {
  it("reads a version 1 resume, makes its commitment when first shown, and applying still reads its facts", async () => {
    const { deps, session } = await worker();
    await session.transaction(async (tx) => tx.write("resume", { v: 1, facts: [SKILL] }));
    const old = await kept(deps);
    expect(old).toEqual({ facts: [SKILL], commitment: null });
    expect(showKept(old, [0])).toEqual({ ok: false, reason: "no_commitment" });
    const shown = await disclosureForApplication(deps, [SKILL as ResumeFact]);
    expect(shown.ok && checkResumeDisclosure(shown.value.text).ok).toBe(true);
    const page = await loadPageData(session);
    expect(page.ok && page.data.resume.facts).toEqual([SKILL]);
    expect(page.ok && page.data.resume.commitment).not.toBeNull();
  });

  it("a commitment whose seed is missing counts as none, and is made again", async () => {
    const { deps, session } = await worker();
    const one = await add(deps, SKILL);
    await session.transaction(async (tx) => {
      const keys = readCollection("keys", await tx.read("keys"));
      if (!keys.ok || keys.value.kind !== "keys") throw new Error();
      tx.write("keys", { ...keys.value.value, factSeeds: {} });
    });
    expect((await kept(deps)).commitment).toBeNull();
    const again = await editResume(deps, one.facts, { kind: "prepare" });
    expect(again.ok && again.changed).toBe(true);
    expect((await kept(deps)).commitment).not.toBeNull();
    expect(Object.keys((await rawKeys(deps)).factSeeds)).toHaveLength(1);
  });

  it("never writes over a resume or keys it cannot read", async () => {
    const { deps, session } = await worker();
    await session.transaction(async (tx) => tx.write("resume", { v: 2, facts: "not a list", commitment: null }));
    expect(await loadResume(session)).toEqual({ ok: false, reason: "damaged" });
    expect(await editResume(deps, [], { kind: "add", fact: SKILL })).toEqual({ ok: false, reason: "damaged" });
    expect(await session.transaction(async (tx) => tx.read("resume"))).toEqual({ v: 2, facts: "not a list", commitment: null });
    await session.transaction(async (tx) => tx.write("resume", { v: 3, facts: [], commitment: null }));
    expect(await loadResume(session)).toEqual({ ok: false, reason: "damaged" });
    const other = await worker();
    await other.session.transaction(async (tx) => tx.write("keys", { v: 1, broken: true }));
    expect(await editResume(other.deps, [], { kind: "add", fact: SKILL })).toEqual({ ok: false, reason: "damaged" });
  });
});

describe("the edits in memory (the sample uses them too)", () => {
  it("a list the page did not see is refused", () => {
    const k: Kept = { facts: [SKILL as ResumeFact], commitment: null };
    expect(editKept(k, [], { kind: "prepare" }, random)).toEqual({ ok: false, reason: "changed_elsewhere" });
    const prepared = editKept(k, k.facts, { kind: "prepare" }, random);
    expect(prepared.ok && prepared.changed).toBe(true);
    if (!prepared.ok) return;
    const again = editKept(prepared.kept, k.facts, { kind: "prepare" }, random);
    expect(again.ok && again.changed).toBe(false);
  });
});

describe("the cap on fact seeds", () => {
  /** Fills the keys with `count` seeds that are not the resume's. */
  async function fill(deps: ResumeDeps, count: number) {
    await deps.session.transaction(async (tx) => {
      const raw = await tx.read("keys");
      const keys = raw === undefined || raw === null ? null : readCollection("keys", raw);
      if (keys && (!keys.ok || keys.value.kind !== "keys")) throw new Error("keys");
      const base = keys?.ok && keys.value.kind === "keys" ? keys.value.value : emptyKeys();
      const others: Record<string, string> = {};
      while (Object.keys(others).length < count) {
        const id = localIdFrom(random(16));
        if (id.ok) others[id.value] = toBase64Url(random(32));
      }
      tx.write("keys", { ...base, factSeeds: others });
    });
  }

  it("fills the keys to core's MAX_FACT_SEEDS and no further, and the keys still read back", async () => {
    const { deps } = await worker();
    await fill(deps, MAX_FACT_SEEDS - 1);
    const one = await add(deps, SKILL);
    expect(Object.keys((await rawKeys(deps)).factSeeds)).toHaveLength(MAX_FACT_SEEDS);
    // Full: the old seed goes before the new one comes, so an edit still fits.
    const two = await editResume(deps, one.facts, { kind: "add", fact: JOB });
    expect(two.ok).toBe(true);
    expect(Object.keys((await rawKeys(deps)).factSeeds)).toHaveLength(MAX_FACT_SEEDS);
  });

  it("refuses a new root with no_room when the keys hold MAX_FACT_SEEDS seeds that are not the resume's", async () => {
    const { deps } = await worker();
    await fill(deps, MAX_FACT_SEEDS);
    const r = await editResume(deps, [], { kind: "add", fact: SKILL });
    expect(r).toEqual({ ok: false, reason: "no_room" });
    expect((await kept(deps)).facts).toEqual([]);
  });
});
