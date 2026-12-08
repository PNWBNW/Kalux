// The collections this app keeps beside core's (book.ts, OWN_COLLECTIONS): every one is counted
// against the vault's room for pages of older messages, and a backup (the saved-account file) and
// a restore from it keep every one of them.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FIXED_COLLECTIONS, MAX_CONVERSATIONS, MAX_MY_POSTINGS, MAX_TOTAL_PAGES, type Name, conversationPageCollection } from "@kalux/core";
import { MAX_COLLECTIONS, MemoryStore, createAccount, exportAccount, importAccount, unlockAccount, vaultContext } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { EMPTY_APPLYING, parseApplying } from "../apply/applying";
import { EMPTY_SENDS as EMPTY_CREDENTIAL_SENDS, parseSends as parseCredentialSends } from "../credentials/sends";
import { LEASES_COLLECTION } from "../locks/hold";
import { ASKS_COLLECTION, keepAsk, loadAsks } from "../marks/ask";
import { ACCEPTS_COLLECTION, keepPending, loadPending } from "../marks/pending";
import { EVIDENCE_COLLECTION, parseEvidence } from "../marks/evidence";
import { fakeMarks } from "../marks/test_support";
import { EMPTY_RECEIVED, RECEIVED_COLLECTION, parseReceived } from "../opportunities/received";
import { EMPTY_PRIVATE, PRIVATE_COLLECTION, parsePrivate } from "../opportunities/private_kept";
import { EMPTY_RESPONDING, RESPONDING_COLLECTION, parseResponding } from "../opportunities/responding";
import { EMPTY_SENDS as EMPTY_OPPORTUNITY_SENDS, SENDS_COLLECTION as OPPORTUNITY_SENDS, parseSends as parseOpportunitySends } from "../opportunities/sending";
import { EMPTY_SENDS as EMPTY_POSTING_SENDS, SENDS_COLLECTION as POSTING_SENDS, parseSends as parsePostingSends } from "../post/sending";
import { EMPTY_KEPT, REQUESTS_COLLECTION, parseKept } from "../requests/kept";
import { EMPTY_LISTING_SENDS, LISTING_SENDS_COLLECTION, parseListingSends } from "../directory/publishing";
import { EMPTY_SENDS as EMPTY_OFFER_SENDS, SENDS_COLLECTION as OFFER_SENDS, parseSends as parseOfferSends } from "../reviews/kept";
import { EMPTY_REVIEW_SENDS, REVIEW_SENDS_COLLECTION, parseReviewSends } from "../reviews/review_sends";
import { APPLYING_COLLECTION } from "../apply/applying";
import { SENDS_COLLECTION as CREDENTIAL_SENDS } from "../credentials/sends";
import { OWN_COLLECTIONS, writeBook, EMPTY_BOOK } from "./book";
import { EMPTY_OUTBOX, OUTBOX_COLLECTION, parseOutbox } from "./outbox";
import { EMPTY_SEEN, SEEN_COLLECTION, parseSeen } from "./seen";

const src = fileURLToPath(new URL("..", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.startsWith("test_support") ? [path] : [];
  });
}

/** Every collection name the app's sources declare as a constant, with the file that declares it. */
function declared(): { name: string; file: string }[] {
  return sources(src).flatMap((path) =>
    [...readFileSync(path, "utf8").matchAll(/\bconst\s+[A-Z_]*COLLECTION[A-Z_]*\s*=\s*"([a-z_]+)"/g)].map((m) => ({ name: m[1] as string, file: relative(src, path) })),
  );
}

/**
 * What the app's sources write to the vault in a form the constants above do not show: a name
 * written as a string, or a constant whose name lacks COLLECTION. A name built by a helper or held
 * in a lower-case variable (conversationCollection, a page's name) is not followed.
 */
function writesOtherwise(source: string): string[] {
  return [...source.matchAll(/\.write\(\s*(["'`][^"'`]*["'`]|[A-Z][A-Z0-9_]*)\s*,/g)]
    .map((m) => m[1] as string)
    .filter((first) => !/^[A-Z][A-Z0-9_]*$/.test(first) || !first.includes("COLLECTION"));
}
const writtenOtherwise = (): string[] => sources(src).flatMap((path) => writesOtherwise(readFileSync(path, "utf8")).map((first) => `${relative(src, path)}: ${first}`));

describe("the collections this app keeps beside core's", () => {
  const own = OWN_COLLECTIONS as readonly string[];
  const fixed = FIXED_COLLECTIONS as readonly string[];

  it("counts every one the app declares that core does not", () => {
    const names = declared();
    expect(names.length).toBeGreaterThan(15);
    const missing = names.filter((d) => !fixed.includes(d.name) && !own.includes(d.name)).map((d) => `${d.file}: ${d.name}`);
    expect(missing).toEqual([]);
    // And names nothing that is not declared, or that core counts already.
    for (const name of own) {
      expect(names.some((d) => d.name === name), name).toBe(true);
      expect(fixed.includes(name), name).toBe(false);
    }
    expect(new Set(own).size).toBe(own.length);
  });

  it("names the later features' collections", () => {
    for (const name of ["job_offer_sends", "review_sends", "credential_sends", "mark_asks", "mark_accepts", "opportunity_sends", "opportunity_responding", "listing_sends"]) expect(own, name).toContain(name);
  });

  it("writes no collection by a string or a constant the check above does not read", () => {
    // Today every write names its collection through a *COLLECTION* constant or a helper.
    expect(writtenOtherwise()).toEqual([]);
    // And it sees one when it is there.
    expect(writesOtherwise('tx.write("new_list", v)')).toEqual(['"new_list"']);
    expect(writesOtherwise("tx.write(NEW_LIST, v)")).toEqual(["NEW_LIST"]);
    expect(writesOtherwise("tx.write(SENDS_COLLECTION, v); tx.write(conversationCollection(id), c)")).toEqual([]);
  });

  it("core's room adds up to the vault's, and the pages keep most of what is left after these", () => {
    // Core sets MAX_TOTAL_PAGES so that this sum is the vault's limit; the app's own collections
    // come out of the pages' share (writeBook), so a growing list is noticed here.
    expect(fixed.length + MAX_CONVERSATIONS + MAX_MY_POSTINGS + MAX_TOTAL_PAGES).toBe(MAX_COLLECTIONS);
    expect(MAX_TOTAL_PAGES - own.length).toBeGreaterThanOrEqual(300);
  });

  it("a page is given up once the pages reach the room less these collections, and kept one before", () => {
    const conversation = "0".repeat(32) as never;
    const run = (pagesThere: number) => {
      // Pages of other conversations, 50 to a conversation.
      const names = Array.from({ length: pagesThere }, (_, i) => `conversation.${"1".repeat(28)}${String(Math.floor(i / 50)).padStart(4, "0")}.${i % 50}`);
      const written: string[] = [];
      const tx = { write: (name: string) => void written.push(name), list: () => [...names] };
      const r = writeBook(tx, EMPTY_BOOK, EMPTY_BOOK, [{ conversationId: conversation, messages: [] }]);
      return { dropped: r.pagesDropped, written };
    };
    const room = MAX_TOTAL_PAGES - OWN_COLLECTIONS.length;
    expect(run(room - 1)).toEqual({ dropped: 0, written: [conversationPageCollection(conversation, 0)] });
    expect(run(room)).toEqual({ dropped: 1, written: [] });
  });

  it("a backup and a restore keep every one, as written", async () => {
    const ctx = memoryVault();
    const made = await createAccount(ctx, { username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!made.ok) throw new Error(made.reason);
    const session = made.session;

    // Each with what its own module writes: an empty value it reads back, or a real entry.
    const values: Record<string, unknown> = {
      [OUTBOX_COLLECTION]: EMPTY_OUTBOX,
      [SEEN_COLLECTION]: EMPTY_SEEN,
      [APPLYING_COLLECTION]: EMPTY_APPLYING,
      [POSTING_SENDS]: EMPTY_POSTING_SENDS,
      [OFFER_SENDS]: EMPTY_OFFER_SENDS,
      [REVIEW_SENDS_COLLECTION]: EMPTY_REVIEW_SENDS,
      [CREDENTIAL_SENDS]: EMPTY_CREDENTIAL_SENDS,
      [OPPORTUNITY_SENDS]: EMPTY_OPPORTUNITY_SENDS,
      [RESPONDING_COLLECTION]: EMPTY_RESPONDING,
      [REQUESTS_COLLECTION]: EMPTY_KEPT,
      [EVIDENCE_COLLECTION]: { v: 1, entries: [] },
      [RECEIVED_COLLECTION]: EMPTY_RECEIVED,
      [PRIVATE_COLLECTION]: EMPTY_PRIVATE,
      [LISTING_SENDS_COLLECTION]: { v: 1, entry: { id: "7771", poster: ADDRESS_A, business: "cedar-roofing", takingClients: true, body: "AAEC", status: "failed", problem: "uncertain", detail: "wallet_error", mayHaveLanded: true, at: 5 } },
      [LEASES_COLLECTION]: { v: 1, leases: { "kalux-send-sample": { holder: "a".repeat(32), until: 1_800_000_000_000 } } },
    };
    await session.transaction((tx) => {
      for (const [name, value] of Object.entries(values)) tx.write(name, value);
    });
    const ask = { kind: "mark" as const, name: "cedar-roofing" as Name, domain: "cedar-roofing.com", account: ADDRESS_A, network: "testnet" as const, official: false, at: 1_800_000_000_000 };
    expect(await keepAsk(session, ask)).toEqual({ ok: true });
    const mark = fakeMarks().mark("cedar-roofing", { holder: ADDRESS_A, by: ADDRESS_B, checks: 1, domain: "cedar-roofing.com" });
    expect(await keepPending(session, { name: "cedar-roofing" as Name, mark, at: 5 })).toBe(true);
    expect([...Object.keys(values), ASKS_COLLECTION, ACCEPTS_COLLECTION].sort()).toEqual([...own].sort());

    const file = await exportAccount(ctx, session);
    const before = await session.transaction(async (tx) => Object.fromEntries(await Promise.all(own.map(async (n) => [n, await tx.read(n)] as const))));
    session.lock();

    const other = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(other, { file, username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    const back = await unlockAccount(ctx, { username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);

    for (const restored of [opened.session, back.session]) {
      const names = await restored.list();
      for (const name of own) expect(names, name).toContain(name);
      const after = await restored.transaction(async (tx) => Object.fromEntries(await Promise.all(own.map(async (n) => [n, await tx.read(n)] as const))));
      expect(after).toEqual(before);
      // Each reads back through its own module.
      expect(parseOutbox(after[OUTBOX_COLLECTION])).not.toBeNull();
      expect(parseSeen(after[SEEN_COLLECTION])).not.toBeNull();
      expect(parseEvidence(after[EVIDENCE_COLLECTION])).toEqual([]);
      expect(parseReceived(after[RECEIVED_COLLECTION])).not.toBeNull();
      expect(parsePrivate(after[PRIVATE_COLLECTION])).not.toBeNull();
      expect(parseApplying(after[APPLYING_COLLECTION])).not.toBeNull();
      expect(parsePostingSends(after[POSTING_SENDS])).not.toBeNull();
      expect(parseOfferSends(after[OFFER_SENDS])).not.toBeNull();
      expect(parseReviewSends(after[REVIEW_SENDS_COLLECTION])).not.toBeNull();
      expect(parseCredentialSends(after[CREDENTIAL_SENDS])).not.toBeNull();
      expect(parseOpportunitySends(after[OPPORTUNITY_SENDS])).not.toBeNull();
      expect(parseResponding(after[RESPONDING_COLLECTION])).not.toBeNull();
      expect(parseKept(after[REQUESTS_COLLECTION])).not.toBeNull();
      expect(parseListingSends(after[LISTING_SENDS_COLLECTION])?.entry?.id).toBe("7771");
      expect(parseListingSends(undefined)).toEqual(EMPTY_LISTING_SENDS);
      expect((await loadAsks(restored))?.asks.map((a) => a.domain)).toEqual(["cedar-roofing.com"]);
      expect(await loadPending(restored)).toEqual({ name: "cedar-roofing", mark, at: 5 });
    }
  });
});
