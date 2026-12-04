// Reading the directory through chain's own readers, from the made-up sample chain: paging, a
// listing whose name hopped field, words that do not read, withdrawn and removed listings, one
// field of work, one listing by its address, and "Contact" through the messages slice.

import { LISTINGS_PROGRAM, LISTING_BODY_BYTES, NETWORKS, createExplorer } from "@kalux/chain";
import { createAccount } from "@kalux/vault";
import { describe, expect, it } from "vitest";
import { PASSPHRASE, memoryVault } from "../account/test_support";
import { FakeDirectory, SAMPLE_ACCOUNTS, SAMPLE_BUSINESS_NAME, sampleDirectory, sampleListingId } from "../components/directory/sample_directory";
import { loadBook } from "../messages/service";
import { ADDRESS_C as ADDRESS_A, fakeChain, me, namesTable, randomBytes } from "../messages/test_support";
import { contactBusiness } from "./contact";
import { type ListingList, PAGE_SIZE, directoryView, firstNewRow, listingIdText, listingsLive, nextPage, ownRows, parseListingQuery, readOne, readSoFar } from "./directory";
import { packListingText, readListingText } from "./listing_text";

async function readAll(chain: FakeDirectory, which: Parameters<typeof nextPage>[1] = { kind: "all" }): Promise<ListingList> {
  const context = chain.context();
  let list: ListingList | null = null;
  for (let i = 0; i < 10; i++) {
    const r = await nextPage(context, which, list);
    if (r.kind !== "ok") throw new Error(r.kind);
    list = r.value;
    if (list.next === null) return list;
  }
  throw new Error("did not end");
}

describe("the directory", () => {
  it("reads a page at a time, newest first, each listing once", async () => {
    const chain = await sampleDirectory();
    const context = chain.context();
    const first = await nextPage(context, { kind: "all" }, null);
    if (first.kind !== "ok") throw new Error(first.kind);
    expect(first.value.total).toBe(15);
    expect(first.value.entries).toHaveLength(PAGE_SIZE);
    expect(first.value.entries[0]?.index).toBe(14);
    expect(readSoFar(first.value)).toBe(PAGE_SIZE);
    const second = await nextPage(context, { kind: "all" }, first.value);
    if (second.kind !== "ok") throw new Error(second.kind);
    expect(second.value.next).toBeNull();
    expect(second.value.entries.map((e) => e.index)).toEqual([14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    const rows = directoryView(second.value, false).rows;
    expect(firstNewRow(rows, 3)?.index).toBe(2);
    // Reading on from the end reads nothing more.
    const asked = chain.asked.length;
    expect(await nextPage(context, { kind: "all" }, second.value)).toEqual({ kind: "ok", value: second.value });
    expect(chain.asked.length).toBe(asked);
  });

  it("leaves out withdrawn and removed listings, hides a name that hopped field, and keeps a gap for words that do not read", async () => {
    const chain = await sampleDirectory();
    const list = await readAll(chain);
    const view = directoryView(list, false);
    expect(view.withdrawn).toBe(1);
    expect(view.gaps).toBe(1);
    expect(view.hiddenByName).toBe(1);
    expect(view.shown).toBe(11);
    const gap = view.rows.find((r) => r.kind === "gap");
    expect(gap).toMatchObject({ kind: "gap", index: 6, reason: "bad_item" });
    const headlines = view.rows.flatMap((r) => (r.kind === "listing" ? [r.item.text.headline] : []));
    expect(headlines).not.toContain("Sample: rough-sawn lumber cut to order");
    expect(headlines).not.toContain("Sample: gutter cleaning and repair");
    expect(headlines).not.toContain("Sample: farm stand produce boxes");
    const shownToo = directoryView(list, true);
    expect(shownToo.shownByName).toBe(1);
    expect(shownToo.rows.find((r) => r.kind === "listing" && r.item.text.headline.startsWith("Sample: rough-sawn"))).toMatchObject({ name: "not_held" });
  });

  it("a name passed to another account hides its old listing too", async () => {
    const chain = await sampleDirectory();
    chain.hop(SAMPLE_BUSINESS_NAME, SAMPLE_ACCOUNTS[4], "roofing");
    const view = directoryView(await readAll(chain), false);
    expect(view.rows.some((r) => r.kind === "listing" && r.item.listing.business === SAMPLE_BUSINESS_NAME)).toBe(false);
    expect(view.hiddenByName).toBe(4);
  });

  it("one entry that cannot be read is a gap at its place, never a blank page", async () => {
    const chain = await sampleDirectory();
    const base = chain.base(LISTINGS_PROGRAM);
    chain.overrides.set(`${base}board_at/13u32`, "{ poster: nonsense }");
    chain.statuses.set(`${base}board_at/12u32`, 500);
    const list = await readAll(chain);
    const view = directoryView(list, false);
    expect(view.rows.filter((r) => r.kind === "gap").map((r) => r.index)).toEqual([13, 12, 6]);
    expect(view.shown).toBe(9);
  });

  it("a listing whose stored value is malformed is a gap", async () => {
    const chain = await sampleDirectory();
    const [key] = chain.board.slice(-1);
    chain.overrides.set(`${chain.base(LISTINGS_PROGRAM)}listings/${key}`, "{ business: 1field }");
    const view = directoryView(await readAll(chain), false);
    expect(view.rows[0]).toMatchObject({ kind: "gap", index: 14, reason: "bad_item" });
  });

  it("reads one field of work", async () => {
    const chain = await sampleDirectory();
    const list = await readAll(chain, { kind: "field", field: 6 });
    expect(list.total).toBe(4);
    const view = directoryView(list, false);
    expect(view.rows.every((r) => r.kind === "listing" && r.item.listing.fieldOfWork === 6)).toBe(true);
    expect(view.withdrawn).toBe(1);
  });

  it("reads a business's own listings with their status", async () => {
    const chain = await sampleDirectory();
    const list = await readAll(chain, { kind: "business", account: SAMPLE_ACCOUNTS[0] });
    const rows = ownRows(list);
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => (r.kind === "listing" ? r.item.listing.stored : "gap"))).toEqual(["listed", "listed", "withdrawn", "listed"]);
  });

  it("an empty directory has no pages", async () => {
    const chain = new FakeDirectory();
    const r = await nextPage(chain.context(), { kind: "all" }, null);
    expect(r).toMatchObject({ kind: "ok", value: { total: 0, entries: [], next: null } });
  });

  it("a failed count is a failure to show, with a retry", async () => {
    const chain = await sampleDirectory();
    chain.statuses.set(`${chain.base(LISTINGS_PROGRAM)}board_count/0u8`, 503);
    const r = await nextPage(chain.context(), { kind: "all" }, null);
    expect(r.kind).toBe("failed");
  });
});

describe("one listing", () => {
  it("reads by its checked address", async () => {
    const chain = await sampleDirectory();
    const id = sampleListingId(15);
    const query = parseListingQuery(new URLSearchParams({ poster: SAMPLE_ACCOUNTS[1], id: listingIdText(id) }));
    expect(query).toEqual({ ok: true, poster: SAMPLE_ACCOUNTS[1], id });
    const r = await readOne(chain.context(), { poster: SAMPLE_ACCOUNTS[1], id });
    expect(r).toMatchObject({ kind: "ok", value: { item: { listing: { business: "sample-harbor-cafe", stored: "listed", businessName: "held" }, text: { headline: "Sample: coffee cart for markets and fairs" } } } });
    expect(await readOne(chain.context(), { poster: SAMPLE_ACCOUNTS[1], id: 77n })).toMatchObject({ kind: "ok", value: { item: null } });
    const broken = await readOne(chain.context(), { poster: SAMPLE_ACCOUNTS[1], id: sampleListingId(7) });
    expect(broken).toMatchObject({ kind: "ok", value: { item: "bad" } });
  });

  it("refuses an address that is not a listing's", () => {
    expect(parseListingQuery(new URLSearchParams())).toEqual({ ok: false, problem: "missing" });
    expect(parseListingQuery(new URLSearchParams({ poster: "aleo1nope", id: "5" }))).toEqual({ ok: false, problem: "bad_poster" });
    for (const id of ["0", "-1", "01", "1e3", "0x10", (1n << 248n).toString()]) {
      expect(parseListingQuery(new URLSearchParams({ poster: SAMPLE_ACCOUNTS[0], id }))).toEqual({ ok: false, problem: "bad_id" });
    }
  });
});

describe("a listing's words", () => {
  it("pack and read back exactly", async () => {
    const text = { headline: "Roof repairs", area: "Bend", description: "Line one.\nLine two." };
    const packed = await packListingText(text);
    if (!packed.ok) throw new Error(packed.reason);
    expect(packed.bytes.length).toBeLessThanOrEqual(LISTING_BODY_BYTES);
    expect(await readListingText(packed.bytes)).toEqual({ ok: true, text });
  });

  it("refuse what this app could not have written", async () => {
    expect((await readListingText(new Uint8Array([0x00, 0x09]))).ok).toBe(false);
    expect((await readListingText(new Uint8Array([0x07, 0x01, 0x02]))).ok).toBe(false);
    expect((await readListingText(new Uint8Array())).ok).toBe(false);
  });
});

describe("before the listings program is live", () => {
  it("nothing is read", async () => {
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch: async () => { throw new Error("no read expected"); } });
    const context = { explorer };
    expect(listingsLive(context)).toBe(false);
    expect(await nextPage(context, { kind: "all" }, null)).toEqual({ kind: "not_live" });
    expect(await readOne(context, { poster: SAMPLE_ACCOUNTS[0], id: 5n })).toEqual({ kind: "not_live" });
  });
});

describe("Contact", () => {
  it("starts a conversation with the business through the messages slice, and finds it again", async () => {
    const made = await createAccount(memoryVault(), { username: "ana-k", role: "worker", passphrase: PASSPHRASE });
    if (!made.ok) throw new Error(made.reason);
    const letters = fakeChain();
    const lookup = namesTable({ "sample-cedar-roofing": { address: SAMPLE_ACCOUNTS[0], kind: "business" } });
    const deps = { session: made.session, me: me(ADDRESS_A, "ana-k", "person"), letters: letters.port(ADDRESS_A), lookup, now: () => 1_800_000_000_000, random: randomBytes };
    const first = await contactBusiness(deps, "sample-cedar-roofing");
    expect(first).toMatchObject({ ok: true, existing: false });
    const again = await contactBusiness(deps, "sample-cedar-roofing");
    expect(again).toMatchObject({ ok: true, existing: true });
    expect(first.ok && again.ok && first.id === again.id).toBe(true);
    const book = await loadBook(made.session);
    expect(book.ok && book.book.index.entries.map((e) => e.them.name)).toEqual(["sample-cedar-roofing"]);
    // Nothing was sent: the conversation waits on its hello step.
    expect(letters.log.length).toBe(0);
  });

  it("says why it could not start", async () => {
    const made = await createAccount(memoryVault(), { username: "ana-k", role: "worker", passphrase: PASSPHRASE });
    if (!made.ok) throw new Error(made.reason);
    const deps = { session: made.session, me: me(ADDRESS_A, "ana-k", "person"), letters: fakeChain().port(ADDRESS_A), lookup: namesTable({}), now: () => 1, random: randomBytes };
    expect(await contactBusiness(deps, "sample-gone")).toEqual({ ok: false, reason: "not_found" });
    expect(await contactBusiness(deps, "ana-k")).toEqual({ ok: false, reason: "own_name" });
    expect(await contactBusiness(null, "sample-cedar-roofing")).toEqual({ ok: false, reason: "logged_out" });
  });
});
