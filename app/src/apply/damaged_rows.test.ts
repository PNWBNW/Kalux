// The application pages' data load survives a stored row that will not open (its ciphertext
// turned over, or an older copy put back) in a collection another feature keeps: the resume, the
// credentials, one posting's applicant list, one conversation. Each is shown as the comments in
// service.ts and credentials.ts say: the resume as none, the credentials as not read (null), the
// list left out; the rest of the page still reads. Any other error from the vault still throws.

import { describe, expect, it } from "vitest";
import { type ResumeFact, applicantsCollection, conversationCollection, readCollection } from "@kalux/core";
import { VaultError } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B } from "../account/test_support";
import { CREDENTIALS_COLLECTION } from "../credentials/service";
import { ADDRESS_C, fakeChain, namesTable, randomBytes, spoilCollection } from "../messages/test_support";
import { EMPTY_KEPT, RESUME_COLLECTION, editResume, loadResume } from "../resume/service";
import { readKeptToAttach } from "./credentials";
import { apply, loadApplications, loadPageData, receiveApplications } from "./service";
import { type Party, keepCredential, keepPosting, party } from "./test_support";

const NAMES = namesTable({
  "ana-k": { address: ADDRESS_A, kind: "person" },
  "cedar-roofing": { address: ADDRESS_B, kind: "business" },
  "ivy-p": { address: ADDRESS_C, kind: "person" },
});

const SKILL: ResumeFact = { kind: "skill", fields: { name: "Roof repair" } } as ResumeFact;
const EMPLOYMENT = { kind: "employment", expires: "", fields: { role: "Site lead", from: "2024-03", to: "", place: "Yakima", hours: "full-time", summary: "" } };
const HOWS = ["damaged", "rolled_back"] as const;

async function keepResume(who: Party) {
  const now = await loadResume(who.session);
  if (!now.ok) throw new Error(now.reason);
  const r = await editResume({ session: who.session, random: randomBytes }, now.kept.facts, { kind: "add", fact: SKILL });
  if (!r.ok) throw new Error(r.reason);
}

async function page(who: Party) {
  const read = await loadPageData(who.session);
  if (!read.ok) throw new Error(read.reason);
  return read.data;
}

/** Ana keeps a resume and a credential; she has applied to two of cedar-roofing's postings, and cedar has received both. */
async function setup() {
  const chain = fakeChain();
  const ana = await party(chain, ADDRESS_A, "ana-k", "person", NAMES);
  const cedar = await party(chain, ADDRESS_B, "cedar-roofing", "business", NAMES);
  await keepResume(ana);
  await keepCredential(ana, EMPLOYMENT, { subject: ADDRESS_A, issuer: ADDRESS_C, name: "ridge-homes" });
  const roofer = await keepPosting(cedar, "Roofer, full time");
  const lead = await keepPosting(cedar, "Site lead");
  for (const posting of [roofer, lead]) {
    const sent = await apply(ana.deps, posting, { note: "", facts: [] });
    expect(sent.ok && sent.outcome).toEqual({ kind: "on_chain" });
  }
  const got = await receiveApplications(cedar.deps);
  expect(got.ok && got.report.added).toBe(2);
  return { ana, cedar, roofer, lead };
}

/** The vault reference of the posting with this id, as cedar keeps it. */
async function refOf(cedar: Party, postingId: string): Promise<string> {
  return cedar.session.transaction(async (tx) => {
    const r = readCollection("postings", await tx.read("postings"));
    if (!r.ok || r.value.kind !== "postings") throw new Error("postings");
    return r.value.value.entries.find((e) => e.postingId === postingId)!.ref;
  });
}

describe("the application pages with one row that will not open", () => {
  it("before anything is spoilt, the page reads everything", async () => {
    const { ana, cedar, roofer, lead } = await setup();
    const mine = await page(ana);
    expect(mine.resume.facts).toEqual([SKILL]);
    expect(mine.credentials).toHaveLength(1);
    expect(Object.keys((await page(cedar)).lists).sort()).toEqual([roofer.postingId, lead.postingId].sort());
  });

  for (const how of HOWS) {
    it(`${how} resume: shown as none, and the credentials and conversations still read`, async () => {
      const { ana } = await setup();
      await spoilCollection(ana.ctx, ana.session, RESUME_COLLECTION, how);
      const mine = await page(ana);
      expect(mine.resume).toEqual(EMPTY_KEPT);
      expect(mine.credentials).toHaveLength(1);
      expect(mine.book.conversations.size).toBe(2);
      // The resume page itself says it did not read, rather than failing.
      expect(await loadResume(ana.session)).toEqual({ ok: false, reason: "damaged" });
    });

    it(`${how} credentials: null (the page says they did not read), and the resume still reads`, async () => {
      const { ana } = await setup();
      await spoilCollection(ana.ctx, ana.session, CREDENTIALS_COLLECTION, how);
      expect(await ana.session.transaction((tx) => readKeptToAttach(tx))).toBeNull();
      const mine = await page(ana);
      expect(mine.credentials).toBeNull();
      expect(mine.resume.facts).toEqual([SKILL]);
    });

    it(`${how} applicant list: that posting's list is left out, the other posting's still reads`, async () => {
      const { cedar, roofer, lead } = await setup();
      await spoilCollection(cedar.ctx, cedar.session, applicantsCollection((await refOf(cedar, roofer.postingId)) as never), how);
      const theirs = await page(cedar);
      expect(theirs.postings).toHaveLength(2);
      expect(Object.keys(theirs.lists)).toEqual([lead.postingId]);
      expect(theirs.lists[lead.postingId]!.applicants.map((a) => a.name)).toEqual(["ana-k"]);
    });

    it(`${how} conversation: in the book's damaged list; the page, and the applications store, still read`, async () => {
      const { ana } = await setup();
      const before = await page(ana);
      const [first, second] = before.book.index.entries.map((e) => e.id);
      await spoilCollection(ana.ctx, ana.session, conversationCollection(first!), how);
      const mine = await page(ana);
      expect(mine.book.damaged).toEqual([first]);
      expect([...mine.book.conversations.keys()]).toEqual([second]);
      expect(mine.applications).toEqual(before.applications);
      const store = await loadApplications(ana.session);
      expect(store.ok && store.store.book.damaged).toEqual([first]);
    });
  }
});

describe("only a row that will not open is contained", () => {
  const throwing = (error: unknown) => ({
    read: async () => {
      throw error;
    },
  });

  it("readKeptToAttach: DAMAGED and ROLLED_BACK give null; any other error still throws", async () => {
    for (const code of ["DAMAGED", "ROLLED_BACK"] as const) expect(await readKeptToAttach(throwing(new VaultError(code, "test")))).toBeNull();
    for (const code of ["LOCKED", "MISSING", "BUSY", "TIMED_OUT", "WRONG_KIND"] as const) {
      await expect(readKeptToAttach(throwing(new VaultError(code, "test")))).rejects.toMatchObject({ code });
    }
    await expect(readKeptToAttach(throwing(new Error("not the vault's")))).rejects.toThrow("not the vault's");
  });

  it("loadPageData: another error on the resume, the credentials or an applicant list still throws", async () => {
    const { ana, cedar, roofer } = await setup();
    const ref = await refOf(cedar, roofer.postingId);
    for (const [who, name] of [
      [ana, RESUME_COLLECTION],
      [ana, CREDENTIALS_COLLECTION],
      [cedar, applicantsCollection(ref as never)],
    ] as const) {
      const session = {
        transaction: <T>(work: Parameters<typeof who.session.transaction<T>>[0]) =>
          who.session.transaction((tx) =>
            work({
              ...tx,
              read: async <V>(n: string) => {
                if (n === name) throw new VaultError("BUSY", "test");
                return tx.read<V>(n);
              },
            }),
          ),
      } as typeof who.session;
      await expect(loadPageData(session), name).rejects.toMatchObject({ code: "BUSY" });
    }
  });
});
