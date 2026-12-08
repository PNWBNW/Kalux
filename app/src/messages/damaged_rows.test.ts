// A conversation whose stored row will not open (its ciphertext turned over, or an older copy put
// back) costs that conversation only: the book still reads, the conversation is in the book's
// `damaged` list and is never written over, and the loaders of other features that read the book
// still read. Any other error from the vault still stops the read.

import { describe, expect, it } from "vitest";
import { type AccountKind, conversationCollection } from "@kalux/core";
import { VaultError, createAccount, unlockAccount } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { loadApplications } from "../apply/service";
import { loadReceived } from "../opportunities/received";
import { readBook } from "./book";
import { type Deps, deliver, loadBook, markRead, sayHello, startConversation } from "./service";
import { ADDRESS_C, type FakeChain, fakeChain, me, namesTable, randomBytes, spoilCollection } from "./test_support";

const NAMES = namesTable({
  "ben-works": { address: ADDRESS_B, kind: "business" },
  "cora-builds": { address: ADDRESS_C, kind: "business" },
});

let clockNow = 1_800_000_000_000;
const now = () => (clockNow += 1000);

async function party(chain: FakeChain, address: string, username: string, kind: AccountKind) {
  const ctx = memoryVault();
  const made = await createAccount(ctx, { username, role: kind === "business" ? "business" : "worker", passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  const deps: Deps = { session: made.session, me: me(address, username, kind), letters: chain.port(address), lookup: NAMES, now, random: randomBytes, refused: new Set() };
  return { ctx, session: made.session, deps, username };
}

/** Ana keeps two conversations, with ben-works and cora-builds. */
async function twoConversations() {
  const ana = await party(fakeChain(), ADDRESS_A, "ana-k", "person");
  const ben = await startConversation(ana.deps, "ben-works");
  const cora = await startConversation(ana.deps, "cora-builds");
  if (!ben.ok || !cora.ok) throw new Error("start");
  return { ana, benId: ben.id, coraId: cora.id };
}

describe("a conversation whose row will not open", () => {
  for (const how of ["damaged", "rolled_back"] as const) {
    it(`${how}: is put in the book's damaged list, and the other conversation still reads`, async () => {
      const { ana, benId, coraId } = await twoConversations();
      await spoilCollection(ana.ctx, ana.session, conversationCollection(benId), how);
      // The vault itself refuses the row, as the finding says.
      await expect(ana.session.read(conversationCollection(benId))).rejects.toMatchObject({ code: how === "damaged" ? "DAMAGED" : "ROLLED_BACK" });
      const read = await loadBook(ana.session);
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      expect(read.book.damaged).toEqual([benId]);
      expect([...read.book.conversations.keys()]).toEqual([coraId]);
      expect(read.book.conversations.get(coraId)?.them.name).toBe("cora-builds");
      expect(read.book.index.entries.map((e) => e.id).sort()).toEqual([benId, coraId].sort());
    });
  }

  it("is never written over: a change to the book leaves the spoilt row as it was, and it reads the same after a lock", async () => {
    const { ana, benId, coraId } = await twoConversations();
    await spoilCollection(ana.ctx, ana.session, conversationCollection(benId), "damaged");
    const rowsBefore = (await ana.ctx.store.snapshot(ana.session.id)) as { rows: { row: string; data: Uint8Array }[] };
    // A change that writes the book back: starting the same conversation again, and marking one read.
    const again = await startConversation(ana.deps, "cora-builds");
    expect(again.ok && again.existing).toBe(true);
    await markRead(ana.deps, benId);
    await markRead(ana.deps, coraId);
    const rowsAfter = (await ana.ctx.store.snapshot(ana.session.id)) as { rows: { row: string; data: Uint8Array }[] };
    // The spoilt row's ciphertext is still the spoilt one: the vault still refuses it.
    await expect(ana.session.read(conversationCollection(benId))).rejects.toMatchObject({ code: "DAMAGED" });
    expect(rowsAfter.rows.length).toBe(rowsBefore.rows.length);
    const reopened = await unlockAccount(ana.ctx, { username: "ana-k", role: "worker", passphrase: PASSPHRASE });
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) return;
    const read = await loadBook(reopened.session);
    expect(read.ok && read.book.damaged).toEqual([benId]);
    expect(read.ok && [...read.book.conversations.keys()]).toEqual([coraId]);
  });

  it("the loaders of other features that read the book still read: applications and responses received", async () => {
    const { ana, benId, coraId } = await twoConversations();
    await spoilCollection(ana.ctx, ana.session, conversationCollection(benId), "damaged");
    const applications = await loadApplications(ana.session);
    expect(applications.ok).toBe(true);
    expect(applications.ok && applications.store.book.damaged).toEqual([benId]);
    expect(applications.ok && [...applications.store.book.conversations.keys()]).toEqual([coraId]);
    const received = await loadReceived(ana.session);
    expect(received.ok).toBe(true);
    expect(received.ok && received.store.book.damaged).toEqual([benId]);
    expect(received.ok && [...received.store.book.conversations.keys()]).toEqual([coraId]);
  });
});

describe("an outbox entry of a conversation whose row will not open", () => {
  for (const how of ["damaged", "rolled_back"] as const) {
    it(`${how}: a hello that failed is not sent and not thrown away; it stays in the outbox`, async () => {
      const chain = fakeChain();
      const ana = await party(chain, ADDRESS_A, "ana-k", "person");
      const ben = await startConversation(ana.deps, "ben-works");
      if (!ben.ok) throw new Error(ben.reason);
      chain.failNext(ADDRESS_A, { kind: "not_sent", problem: "declined", detail: "declined" });
      const hi = await sayHello(ana.deps, ben.id, "Hello");
      expect(hi.ok && hi.outcome.kind).toBe("not_sent");
      const before = await loadBook(ana.session);
      const entry = before.ok ? before.book.outbox.entries[0] : undefined;
      if (!entry) throw new Error("no outbox entry");
      expect([entry.kind, entry.status]).toEqual(["hello", "failed"]);
      await spoilCollection(ana.ctx, ana.session, conversationCollection(ben.id), how);
      const records = chain.log.length;
      const again = await deliver(ana.deps, entry.id);
      expect(again).toEqual({ ok: false, reason: "damaged" });
      // Nothing went to the chain, and the entry is still there as it was.
      expect(chain.log.length).toBe(records);
      const after = await loadBook(ana.session);
      expect(after.ok && after.book.damaged).toEqual([ben.id]);
      expect(after.ok && after.book.outbox.entries).toEqual([entry]);
    });
  }
});

describe("only a row that will not open is contained", () => {
  /** Reads Ana's real book, but the read of ben-works's conversation throws `error`. */
  async function readThrowing(error: unknown) {
    const { ana, benId, coraId } = await twoConversations();
    const read = await ana.session.transaction((tx) =>
      readBook({
        read: async (name: string) => {
          if (name === conversationCollection(benId)) throw error;
          return tx.read(name);
        },
      }),
    );
    return { read, benId, coraId };
  }

  it("DAMAGED and ROLLED_BACK put the conversation in the damaged list", async () => {
    for (const code of ["DAMAGED", "ROLLED_BACK"] as const) {
      const { read, benId, coraId } = await readThrowing(new VaultError(code, "test"));
      expect(read.ok && read.book.damaged).toEqual([benId]);
      expect(read.ok && [...read.book.conversations.keys()]).toEqual([coraId]);
    }
  });

  it("any other error still throws", async () => {
    for (const code of ["LOCKED", "MISSING", "BUSY", "TIMED_OUT", "WRONG_KIND", "BAD_NAME"] as const) {
      await expect(readThrowing(new VaultError(code, "test"))).rejects.toMatchObject({ code });
    }
    await expect(readThrowing(new Error("not the vault's"))).rejects.toThrow("not the vault's");
  });
});
