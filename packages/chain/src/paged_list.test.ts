import { describe, expect, it } from "vitest";
import type { Explorer } from "./explorer";
import { type ListSource, type MappingListSpec, type PageEntry, mappingListSource, readPage } from "./paged_list";
import { ok } from "./result";
import { type Reply, drive, flush, json, status, testExplorer } from "./test_support";
import type { AleoValue } from "./value";
import { member, numberOf, smallIntegerOf } from "./value_read";

const PROGRAM = "sample_list_v1.aleo";
type Item = { id: string; height: number };

const SPEC: MappingListSpec<Item> = {
  programId: PROGRAM,
  countMapping: "item_count",
  countKey: "0u8",
  countType: "u32",
  indexMapping: "item_at",
  indexType: "u32",
  itemMapping: "items",
  parseId: (v: AleoValue) => {
    const n = numberOf(v, "field");
    return n.ok ? `${n.value}field` : null;
  },
  parseItem: (v: AleoValue, id: string) => {
    const h = member(v, "posted_height");
    const height = h.ok ? smallIntegerOf(h.value, "u32") : h;
    return height.ok ? { id, height: height.value } : null;
  },
};

/** A list of `total` items whose id at index i is (i + 1000)field; `overrides` replaces any one answer. */
function chain(total: number | null, overrides: Record<string, Reply> = {}) {
  return testExplorer((url) => {
    const path = url.split(`/program/${PROGRAM}/mapping/`)[1] ?? "";
    if (path in overrides) return [overrides[path]!];
    const [mapping, key] = path.split("/");
    if (mapping === "item_count") return [json(total === null ? null : `${total}u32`)];
    if (mapping === "item_at") {
      const i = Number(key!.replace("u32", ""));
      return [json(total !== null && i < total ? `${i + 1000}field` : null)];
    }
    if (mapping === "items") {
      const id = Number(key!.replace("field", ""));
      return [json(`{\n  posted_height: ${id * 10}u32,\n  open: true\n}`)];
    }
    return [status(400)];
  });
}

const shape = <T>(entries: readonly PageEntry<T>[]) => entries.map((e) => (e.kind === "item" ? e.index : `gap ${e.index} ${e.reason}`));

async function page(explorer: Explorer, vc: Parameters<typeof drive>[1], options: Parameters<typeof readPage>[1]) {
  const r = await drive(readPage(mappingListSource(explorer, SPEC), options), vc);
  if (!r.ok) throw new Error(`page failed: ${r.reason}`);
  return r.value;
}

describe("reading a page", () => {
  it("reads newest first and reports where the next page starts", async () => {
    const { explorer, vc } = chain(12);
    const first = await page(explorer, vc, { size: 5 });
    expect(first.total).toBe(12);
    expect(shape(first.entries)).toEqual([11, 10, 9, 8, 7]);
    expect(first.entries[0]).toEqual({ kind: "item", index: 11, id: "1011field", item: { id: "1011field", height: 10110 } });
    expect(first.next).toBe(7);
    const second = await page(explorer, vc, { size: 5, before: first.next! });
    expect(shape(second.entries)).toEqual([6, 5, 4, 3, 2]);
    expect(second.next).toBe(2);
    const last = await page(explorer, vc, { size: 5, before: second.next! });
    expect(shape(last.entries)).toEqual([1, 0]);
    expect(last.next).toBeNull();
  });

  it("a page that ends exactly at index 0 has no next page", async () => {
    const { explorer, vc } = chain(5);
    const p = await page(explorer, vc, { size: 5 });
    expect(shape(p.entries)).toEqual([4, 3, 2, 1, 0]);
    expect(p.next).toBeNull();
  });

  it("a start past the end is read from the end", async () => {
    const { explorer, vc } = chain(3);
    expect(shape((await page(explorer, vc, { size: 10, before: 50 })).entries)).toEqual([2, 1, 0]);
  });

  it("an empty list, whether the count is 0 or was never set", async () => {
    for (const total of [0, null]) {
      const { explorer, vc, net } = chain(total);
      const p = await page(explorer, vc, { size: 10 });
      expect(p).toEqual({ total: 0, entries: [], next: null });
      expect(net.calls).toHaveLength(1);
    }
  });

  it("an index with no id is a gap, and the rest of the page is still there", async () => {
    const { explorer, vc } = chain(4, { "item_at/2u32": json(null) });
    expect(shape((await page(explorer, vc, { size: 4 })).entries)).toEqual([3, "gap 2 missing_id", 1, 0]);
  });

  it("an id with no item is a gap", async () => {
    const { explorer, vc } = chain(3, { "items/1001field": json(null) });
    const p = await page(explorer, vc, { size: 3 });
    expect(shape(p.entries)).toEqual([2, "gap 1 missing_item", 0]);
    expect(p.entries[1]).toEqual({ kind: "gap", index: 1, id: "1001field", reason: "missing_item" });
  });

  it("an item that does not parse is a gap", async () => {
    const { explorer, vc } = chain(3, { "items/1002field": json("{ posted_height: 5u8 }"), "items/1000field": json("not a value") });
    const p = await page(explorer, vc, { size: 3 });
    expect(shape(p.entries)).toEqual(["gap 2 bad_item", 1, "gap 0 read_failed"]);
    expect(p.entries[2]).toMatchObject({ failure: { reason: "bad_body" } });
  });

  it("an id that is not an id is a gap", async () => {
    const { explorer, vc } = chain(2, { "item_at/1u32": json("5u8") });
    expect(shape((await page(explorer, vc, { size: 2 })).entries)).toEqual(["gap 1 bad_id", 0]);
  });

  it("a read that fails after its retries is a gap that says why", async () => {
    const { explorer, vc } = chain(3, { "items/1001field": status(503) });
    const p = await page(explorer, vc, { size: 3 });
    expect(p.entries[1]).toMatchObject({ kind: "gap", index: 1, reason: "read_failed", failure: { reason: "server_error", attempts: 4 } });
    expect(shape(p.entries)).toEqual([2, "gap 1 read_failed", 0]);
  });

  it("a parser that throws is read as an item that does not parse", async () => {
    const { explorer, vc } = chain(2);
    const source = mappingListSource(explorer, {
      ...SPEC,
      parseItem: (v, id) => {
        if (id === "1001field") throw new Error("parser bug");
        return SPEC.parseItem(v, id);
      },
    });
    const r = await drive(readPage(source, { size: 2 }), vc);
    expect(r.ok && shape(r.value.entries)).toEqual(["gap 1 bad_item", 0]);
  });

  it("fails as a whole only when the count cannot be read", async () => {
    const { explorer, vc } = chain(3, { "item_count/0u8": status(500) });
    expect(await drive(readPage(mappingListSource(explorer, SPEC), { size: 3 }), vc)).toMatchObject({ ok: false, reason: "server_error" });
    const wrong = chain(3, { "item_count/0u8": json("3u8") });
    expect(await drive(readPage(mappingListSource(wrong.explorer, SPEC), { size: 3 }), wrong.vc)).toMatchObject({ ok: false, reason: "bad_body" });
  });

  it("refuses page options out of range", async () => {
    const { explorer, vc } = chain(3);
    const source = mappingListSource(explorer, SPEC);
    for (const options of [{ size: 0 }, { size: 101 }, { size: 1.5 }, { size: 5, concurrency: 0 }, { size: 5, concurrency: 17 }, { size: 5, before: -1 }]) {
      expect(await drive(readPage(source, options), vc)).toEqual({ ok: false, reason: "bad_page_options" });
    }
  });
});

describe("bounded concurrency", () => {
  it("reads at most `concurrency` entries at once, and keeps their order", async () => {
    let active = 0;
    let most = 0;
    const releases: (() => void)[] = [];
    const source: ListSource<number> = {
      count: async () => ok(20),
      idAt: async (i) => {
        active++;
        most = Math.max(most, active);
        await new Promise<void>((r) => releases.push(r));
        active--;
        return ok(`${i}field`);
      },
      item: async (id) => ok(Number(id.replace("field", ""))),
    };
    const p = readPage(source, { size: 20, concurrency: 3 });
    for (let k = 0; k < 200; k++) {
      await new Promise<void>((r) => setImmediate(r));
      releases.splice(0).forEach((r) => r());
    }
    const r = await p;
    expect(most).toBe(3);
    expect(r.ok && r.value.entries.map((e) => (e.kind === "item" ? e.item : -1))).toEqual(Array.from({ length: 20 }, (_, i) => 19 - i));
  });

  it("an abort before the page starts fails at the count", async () => {
    const { explorer, vc, net } = chain(3);
    const c = new AbortController();
    c.abort();
    expect(await drive(readPage(mappingListSource(explorer, SPEC), { size: 3, signal: c.signal }), vc)).toMatchObject({ ok: false, reason: "aborted" });
    expect(net.calls).toHaveLength(0);
  });

  it("an abort in the middle of a page answers aborted, not a page of gaps", async () => {
    const { explorer, vc, net } = chain(3, { "item_at/0u32": "hang", "item_at/1u32": "hang", "item_at/2u32": "hang" });
    const c = new AbortController();
    const p = readPage(mappingListSource(explorer, SPEC), { size: 3, signal: c.signal });
    await flush();
    expect(net.calls.filter((x) => x.url.includes("/item_at/"))).toHaveLength(3);
    c.abort();
    expect(await drive(p, vc)).toEqual({ ok: false, reason: "aborted", attempts: 0 });
    expect(net.calls.every((x) => x.init.signal?.aborted || x.url.includes("/item_count/"))).toBe(true);
  });
});
