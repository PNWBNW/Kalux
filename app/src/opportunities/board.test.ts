// The opportunities board over the fake opportunities program: paged and newest first; a field's
// view merged with field 0's; what is left out (closed and expired counted, removed and hidden never
// counted, a name no longer held hidden unless asked for and counted); one unreadable opportunity a
// gap at its place; not live while the programs are not in the table.

import { describe, expect, it } from "vitest";
import { type ChainContext, buildProgramTable } from "@kalux/chain";
import { type Opportunity, validateOpportunity } from "@kalux/core";
import { ADDRESS_A, ADDRESS_B } from "../account/test_support";
import { party } from "../apply/test_support";
import { ADDRESS_C, fakeChain } from "../messages/test_support";
import { ALL, BOARD_PAGE, type BoardList, boardView, fieldView, readBoard, readSoFar } from "./board";
import type { HideList } from "./hide_list";
import { HIDE_LIST, isHideList } from "./hide_list";
import { type OpportunityDeps, closeOpportunity, postOpportunity } from "./service";
import { fakeOpportunities } from "./test_support";

const NAMES = {
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "pine-builders": { address: ADDRESS_C, kind: "business" },
} as const;

const FIELDS = ["roofing", "none", "carpentry"] as const;

function opportunity(title: string, fieldOfWork: string): Opportunity {
  const checked = validateOpportunity({
    title,
    area: "Bend, Oregon",
    description: "Sample words.",
    fieldOfWork,
    kind: "subcontracting",
    direction: "offering",
    place: "on-site",
    valueType: "whole-job",
    currency: "usd",
    valueMin: 1000,
    valueMax: 2000,
  });
  if (!checked.ok) throw new Error(JSON.stringify(checked));
  return checked.value;
}

/** Fourteen opportunities, one block apart: cedar posts the even ones, pine the odd ones, fields in turn. */
async function setup(count = 14) {
  const opp = fakeOpportunities(NAMES);
  opp.openCap = 100n;
  const letters = fakeChain();
  const posters = await Promise.all(
    [
      [ADDRESS_B, "cedar-roofing"],
      [ADDRESS_C, "pine-builders"],
    ].map(async ([address, n]) => {
      const p = await party(letters, address!, n!, "business", opp.lookup);
      const deps: OpportunityDeps = { session: p.session, me: p.deps.me, chain: opp.chain, port: opp.port(address!), lookup: opp.lookup, now: p.deps.now, random: p.deps.random };
      return deps;
    }),
  );
  const posted: { title: string; field: string; by: OpportunityDeps; id: string }[] = [];
  for (let i = 0; i < count; i++) {
    const by = posters[i % 2]!;
    const field = FIELDS[i % 3]!;
    const title = `Opportunity ${i}`;
    const out = await postOpportunity(by, opportunity(title, field), 21);
    if (!out.ok) throw new Error(out.reason);
    posted.push({ title, field, by, id: out.opportunityId });
    opp.height += 1;
  }
  return { opp, posted, cedar: posters[0]!, pine: posters[1]! };
}

async function readAll(chain: ChainContext, which = ALL, hide?: HideList): Promise<BoardList> {
  let list: BoardList | null = null;
  for (let i = 0; i < 10; i++) {
    const r = await readBoard(chain, which, list, hide ? { hide } : {});
    if (r.kind !== "ok") throw new Error(r.kind);
    list = r.value;
    if (list.next === null) return list;
  }
  throw new Error("never ended");
}

const titles = (list: BoardList) => list.entries.map((e) => (e.kind === "item" ? e.read.title : "gap"));

describe("the board, newest first, a page at a time", () => {
  it("reads every opportunity in pages of twelve, newest first, each once", async () => {
    const s = await setup();
    const first = await readBoard(s.opp.chain, ALL, null);
    if (first.kind !== "ok") throw new Error(first.kind);
    expect(first.value.entries).toHaveLength(BOARD_PAGE);
    expect(first.value.total).toBe(14);
    expect(first.value.next).not.toBeNull();
    expect(readSoFar(first.value)).toBe(BOARD_PAGE);
    expect(titles(first.value)[0]).toBe("Opportunity 13");

    const second = await readBoard(s.opp.chain, ALL, first.value);
    if (second.kind !== "ok") throw new Error(second.kind);
    expect(second.value.next).toBeNull();
    expect(readSoFar(second.value)).toBe(14);
    expect(titles(second.value)).toEqual(Array.from({ length: 14 }, (_, i) => `Opportunity ${13 - i}`));
    expect(new Set(second.value.entries.map((e) => e.key)).size).toBe(14);
    // Every status is worked out at the height read with the first page.
    expect(second.value.height).toBe(first.value.height);
    // A list already read to its end is given back as it is.
    const again = await readBoard(s.opp.chain, ALL, second.value);
    expect(again.kind === "ok" && again.value).toBe(second.value);
  });

  it("a field's view merges that field with field 0, newest first; field 0 alone shows only its own", async () => {
    const s = await setup();
    const roofing = fieldView("roofing");
    const none = fieldView("none");
    expect(roofing).toEqual({ kind: "field", field: expect.any(Number) });
    expect(none).toEqual({ kind: "field", field: 0 });
    expect(fieldView("not-a-field")).toBeNull();

    const merged = await readAll(s.opp.chain, roofing!);
    const want = s.posted.filter((p) => p.field === "roofing" || p.field === "none").map((p) => p.title).reverse();
    expect(titles(merged)).toEqual(want);
    expect(merged.total).toBe(want.length);

    const any = await readAll(s.opp.chain, none!);
    expect(titles(any)).toEqual(s.posted.filter((p) => p.field === "none").map((p) => p.title).reverse());
  });

  it("a field's view reads in pages too, and ends", async () => {
    const s = await setup(30);
    const roofing = fieldView("roofing")!;
    const first = await readBoard(s.opp.chain, roofing, null);
    if (first.kind !== "ok") throw new Error(first.kind);
    expect(first.value.entries).toHaveLength(BOARD_PAGE);
    expect(first.value.next).not.toBeNull();
    const all = await readAll(s.opp.chain, roofing);
    expect(titles(all)).toEqual(s.posted.filter((p) => p.field !== "carpentry").map((p) => p.title).reverse());
    expect(readSoFar(all)).toBe(all.total);
   }, 60_000);
});

describe("what the board shows", () => {
  it("leaves out closed and expired ones and counts them; never shows or counts removed ones", async () => {
    const s = await setup();
    const closed = await closeOpportunity(s.posted[13]!.by, s.posted[13]!.id as never);
    expect(closed.ok).toBe(true);
    s.opp.remove(s.posted[12]!.by.me.address, s.opp.opportunities[12]!.id);
    const list = await readAll(s.opp.chain);
    const view = boardView(list, false);
    expect(view.shown).toBe(12);
    expect(view.ended).toBe(1);
    expect(view.rows.map((r) => (r.kind === "item" ? r.read.title : "gap"))).not.toContain("Opportunity 12");
    expect(view.rows.map((r) => (r.kind === "item" ? r.read.title : "gap"))).not.toContain("Opportunity 13");

    s.opp.height = s.opp.opportunities[0]!.expiresAt;
    const later = boardView(await readAll(s.opp.chain), false);
    // Opportunity 0 has reached its end; the rest were posted later and end later.
    expect(later.ended).toBe(2);
    expect(later.shown).toBe(11);
  });

  it("hides what the app's hide list names, by key or by business name, and never counts it", async () => {
    const s = await setup();
    expect(isHideList(HIDE_LIST)).toBe(true);
    expect(HIDE_LIST.opportunities).toEqual([]);
    expect(HIDE_LIST.names).toEqual([]);
    const byName: HideList = { v: 1, opportunities: [], names: [{ name: "pine-builders", why: "Sample reason" }] };
    expect(isHideList(byName)).toBe(true);
    const view = boardView(await readAll(s.opp.chain, ALL, byName), false);
    expect(view.shown).toBe(7);
    expect(view.ended).toBe(0);
    expect(view.rows.every((r) => r.kind === "item" && r.opportunity.business === "cedar-roofing")).toBe(true);

    const one = s.posted[0]!;
    const byKey: HideList = { v: 1, opportunities: [{ poster: ADDRESS_B, id: one.id as never, why: "Sample reason" }], names: [] };
    const keyed = boardView(await readAll(s.opp.chain, ALL, byKey), false);
    expect(keyed.shown).toBe(13);
    expect(keyed.rows.map((r) => (r.kind === "item" ? r.read.title : "gap"))).not.toContain(one.title);
    expect(isHideList({ v: 1, opportunities: [{ poster: "nobody", id: one.id, why: "x" }], names: [] })).toBe(false);
    expect(isHideList({ v: 1, opportunities: [], names: [{ name: "pine-builders", why: " " }] })).toBe(false);
  });

  it("hides one whose business name its poster no longer holds unless asked, counts it, and shows it when asked", async () => {
    const s = await setup();
    s.opp.names.set("pine-builders", { address: ADDRESS_A, kind: "business" });
    const list = await readAll(s.opp.chain);
    const hidden = boardView(list, false);
    expect(hidden.shown).toBe(7);
    expect(hidden.hiddenByName).toBe(7);
    const shown = boardView(list, true);
    expect(shown.shown).toBe(14);
    expect(shown.shownByName).toBe(7);
    expect(shown.rows.filter((r) => r.kind === "item" && r.opportunity.businessName === "not_held")).toHaveLength(7);
  });

  it("one opportunity that cannot be read is a gap at its place, never a blank board", async () => {
    const s = await setup();
    await readAll(s.opp.chain);
    const target = s.opp.asked.find((p) => p.includes("/mapping/bodies/"));
    expect(target).toBeDefined();
    s.opp.failing.add(target!);
    const list = await readAll(s.opp.chain);
    const view = boardView(list, false);
    expect(view.gaps).toBe(1);
    expect(view.shown).toBe(13);
    expect(list.entries).toHaveLength(14);
  });
});

describe("before the programs are live", () => {
  it("reads nothing and says so", async () => {
    const s = await setup(1);
    const before = s.opp.asked.length;
    const chain: ChainContext = { explorer: s.opp.chain.explorer, table: buildProgramTable("testnet", {}) };
    expect(await readBoard(chain, ALL, null)).toEqual({ kind: "not_live" });
    expect(s.opp.asked.length).toBe(before);
  });

  it("a chain that cannot be read fails, and is not a blank board", async () => {
    const s = await setup(1);
    s.opp.failing.add("block/height/latest");
    const r = await readBoard(s.opp.chain, ALL, null);
    expect(r.kind).toBe("failed");
  });
});
