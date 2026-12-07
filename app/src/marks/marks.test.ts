import { describe, expect, it } from "vitest";
import { type ChainMark, NAMES_PROGRAM, NETWORKS, buildProgramTable, createExplorer, packMarkDomain } from "@kalux/chain";
import {
  SAMPLE_EARLIER_HOLDER,
  SAMPLE_KEPT,
  SAMPLE_MARKER,
  SAMPLE_MARK_ACCOUNTS as A,
  SAMPLE_MARK_HEIGHT as H,
  SAMPLE_RETIRED_FROM,
  SAMPLE_RETIRED_MARKER,
  markValueText,
  markerPath,
  sampleMarkAnswers,
  sampleMarksChain,
  samplePaths,
} from "../components/marks/sample_marks";
import { marksLive, namesLive } from "./live";
import { readAdminKept, readMarkView } from "./standing";

// Whether a page shows a mark (business-mark.md, slice M4): chain's rule through readMarkStanding,
// turned into what a page draws. Over the sample marks: shown, each rule that hides one, each read
// that fails, a build without the marks program, and the profile's line for a name the admin kept.

const DAY = 28_800;
const CEDAR = "sample-cedar-roofing";

/** The sample's cedar mark, changed. */
function cedar(change: Partial<ChainMark> & { domain?: string | null } = {}): string {
  const { domain = "sample-cedar-roofing.com", ...rest } = change;
  const d = packMarkDomain(domain);
  if (!d.ok) throw new Error("domain");
  const marked = H - 30 * DAY;
  return markValueText({
    holder: A.cedar,
    by: SAMPLE_MARKER,
    checks: 1,
    domainLength: d.value.length,
    domainFields: d.value.fields,
    evidence: 1_000_003n,
    markedAt: marked,
    expiresAt: marked + 365 * DAY,
    acceptedAt: marked + DAY,
    endedAt: 0,
    endedBy: null,
    ...rest,
  });
}

const withCedar = (text: string) => {
  const answers = sampleMarkAnswers();
  answers.set(samplePaths(CEDAR).mark, text);
  return sampleMarksChain({ answers });
};

describe("a build that cannot read marks", () => {
  it("the real build's table has no marks program: nothing is read, nothing is shown", async () => {
    const asked: string[] = [];
    for (const network of [NETWORKS.testnet, NETWORKS.mainnet]) {
      const chain = { explorer: createExplorer({ network, fetch: async (url) => (asked.push(url), new Response("null")) }) };
      expect(marksLive(chain)).toBe(false);
      expect(await readMarkView(chain, CEDAR, A.cedar)).toEqual({ kind: "not_live" });
      expect(await readAdminKept(chain, CEDAR, A.cedar)).toBe("not_live");
    }
    expect(asked).toEqual([]);
    expect(marksLive(null)).toBe(false);
    expect(await readMarkView(null, CEDAR, A.cedar)).toEqual({ kind: "not_live" });
  });

  it("a table with the names program and no marks program reads no mark", async () => {
    const asked: string[] = [];
    const chain = sampleMarksChain({ asked, table: buildProgramTable("testnet", { [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) } }) });
    expect(marksLive(chain)).toBe(false);
    expect(namesLive(chain)).toBe(true);
    expect(await readMarkView(chain, CEDAR, A.cedar)).toEqual({ kind: "not_live" });
    expect(asked).toEqual([]);
  });
});

describe("a mark that shows", () => {
  it("shows the cedar mark beside its holder, with core's label and sentences", async () => {
    const v = await readMarkView(sampleMarksChain(), CEDAR, A.cedar);
    if (v === "aborted" || v.kind !== "shown") throw new Error(JSON.stringify(v));
    expect(v.mark.label).toEqual({ line: "Domain checked: sample-cedar-roofing.com", second: null });
    expect(v.mark.domain).toBe("sample-cedar-roofing.com");
    expect(v.mark.sentences).toHaveLength(1);
    expect(v.network).toBe("testnet");
    expect(v.endIgnored).toBeNull();
  });

  it("shows a mark whose end was made by a marker the admin had retired by then, and says who ended it", async () => {
    const v = await readMarkView(sampleMarksChain(), "sample-valley-farms", A.valley);
    if (v === "aborted" || v.kind !== "shown") throw new Error(JSON.stringify(v));
    expect(v.mark.label.second).toBe("Judged the organisation's own domain");
    expect(v.endIgnored).toEqual({ by: SAMPLE_RETIRED_MARKER, at: H - 5 * DAY, voidFrom: SAMPLE_RETIRED_FROM });
  });

  it("shows the conversation sample's mark beside its own holder", async () => {
    expect(await readMarkView(sampleMarksChain(), "cedar-roofing", A.harbor)).toMatchObject({ kind: "shown" });
  });
});

describe("a mark the six rules hide shows nothing", () => {
  const none = { kind: "none" };
  it("rule 1: no mark, and a mark not accepted", async () => {
    expect(await readMarkView(sampleMarksChain(), SAMPLE_KEPT.name, SAMPLE_KEPT.account)).toEqual(none);
    expect(await readMarkView(withCedar(cedar({ acceptedAt: 0 })), CEDAR, A.cedar)).toEqual(none);
  });

  it("rule 2: ended by the holder, ended by a trusted marker, and expired (at expires_at itself)", async () => {
    expect(await readMarkView(withCedar(cedar({ endedAt: H - DAY, endedBy: A.cedar })), CEDAR, A.cedar)).toEqual(none);
    expect(await readMarkView(withCedar(cedar({ endedAt: H - DAY, endedBy: SAMPLE_MARKER })), CEDAR, A.cedar)).toEqual(none);
    const marked = H - 30 * DAY;
    expect(await readMarkView(sampleMarksChain(), CEDAR, A.cedar, { height: marked + 365 * DAY })).toEqual(none);
    expect(await readMarkView(sampleMarksChain(), CEDAR, A.cedar, { height: marked + 365 * DAY - 1 })).toMatchObject({ kind: "shown" });
  });

  it("rule 3: another account shown beside the name, a name that moved, a person's name", async () => {
    // A request's answer under the cedar name, sent from another account.
    expect(await readMarkView(sampleMarksChain(), CEDAR, A.harbor)).toEqual(none);
    // The old mill's name moved to another account: neither its old holder nor its new one shows the mark.
    expect(await readMarkView(sampleMarksChain(), "sample-old-mill", SAMPLE_EARLIER_HOLDER)).toEqual(none);
    expect(await readMarkView(sampleMarksChain(), "sample-old-mill", A.cedar)).toEqual(none);
    const answers = sampleMarkAnswers();
    answers.set(samplePaths(CEDAR).info, `{\n  kind: 2u8,\n  field_of_work: 0u8,\n  registered_at: 5u32\n}`);
    expect(await readMarkView(sampleMarksChain({ answers }), CEDAR, A.cedar)).toEqual(none);
  });

  it("rule 4: a marker the admin never added, or retired at or before the mark", async () => {
    expect(await readMarkView(withCedar(cedar({ by: A.clinic })), CEDAR, A.cedar)).toEqual(none);
    expect(await readMarkView(withCedar(cedar({ by: SAMPLE_RETIRED_MARKER, markedAt: SAMPLE_RETIRED_FROM, expiresAt: SAMPLE_RETIRED_FROM + 365 * DAY, acceptedAt: SAMPLE_RETIRED_FROM + 1 })), CEDAR, A.cedar)).toEqual(none);
    // Made before the retired marker's void_from: it still shows.
    const before = SAMPLE_RETIRED_FROM - 1;
    expect(await readMarkView(withCedar(cedar({ by: SAMPLE_RETIRED_MARKER, markedAt: before, expiresAt: before + 365 * DAY, acceptedAt: before + 1 })), CEDAR, A.cedar)).toMatchObject({ kind: "shown" });
  });

  it("rule 5: a check this app has no words for, a shared-host domain, a domain that reads like the app's own words", async () => {
    expect(await readMarkView(withCedar(cedar({ checks: 1 | 16 })), CEDAR, A.cedar)).toEqual(none);
    expect(await readMarkView(withCedar(cedar({ domain: "sample-cedar.github.io" })), CEDAR, A.cedar)).toEqual(none);
    expect(await readMarkView(withCedar(cedar({ domain: "shop.sample-cedar-roofing.com" })), CEDAR, A.cedar)).toEqual(none);
    expect(await readMarkView(withCedar(cedar({ domain: "verified-by-kalux.com" })), CEDAR, A.cedar)).toEqual(none);
  });

  it("rule 6: an end by a marker the admin had not retired counts", async () => {
    // The retired marker's end made before its void_from: counted, so the mark is ended.
    expect(await readMarkView(withCedar(cedar({ endedAt: SAMPLE_RETIRED_FROM - 1, endedBy: SAMPLE_RETIRED_MARKER })), CEDAR, A.cedar)).toEqual(none);
    expect(await readMarkView(withCedar(cedar({ endedAt: SAMPLE_RETIRED_FROM, endedBy: SAMPLE_RETIRED_MARKER })), CEDAR, A.cedar)).toMatchObject({ kind: "shown" });
  });

  it("a name that is not a name, or no account, reads nothing", async () => {
    const asked: string[] = [];
    const chain = sampleMarksChain({ asked });
    expect(await readMarkView(chain, "Not A Name", A.cedar)).toEqual(none);
    expect(await readMarkView(chain, CEDAR, null)).toEqual(none);
    expect(await readMarkView(chain, CEDAR, "aleo1nope")).toEqual(none);
    expect(asked).toEqual([]);
  });
});

describe("a read that fails says it could not check, never that there is no mark", () => {
  it("the mark, the owner, the name's entry, the marker and the height", async () => {
    expect(await readMarkView(sampleMarksChain(), "sample-harbor-cafe", A.harbor)).toEqual({ kind: "failed" });
    const p = samplePaths(CEDAR);
    for (const path of [p.mark, p.owner, p.info, markerPath(SAMPLE_MARKER), "block/height/latest"]) {
      expect(await readMarkView(sampleMarksChain({ statuses: { [path]: 503 } }), CEDAR, A.cedar), path).toEqual({ kind: "failed" });
    }
    // The ignored end's marker, read for the panel.
    const valleyEnder = markerPath(SAMPLE_RETIRED_MARKER);
    expect(await readMarkView(sampleMarksChain({ statuses: { [valleyEnder]: 429 } }), "sample-valley-farms", A.valley)).toEqual({ kind: "failed" });
  });

  it("something the program could not have written", async () => {
    expect(await readMarkView(withCedar("{ holder: 7u8 }"), CEDAR, A.cedar)).toEqual({ kind: "failed" });
    const answers = sampleMarkAnswers();
    answers.set(markerPath(SAMPLE_MARKER), `{ added_at: 1u32 }`);
    expect(await readMarkView(sampleMarksChain({ answers }), CEDAR, A.cedar)).toEqual({ kind: "failed" });
  });

  it("a stopped read draws nothing", async () => {
    const stop = new AbortController();
    const pending = readMarkView(sampleMarksChain({ delayMs: 50 }), CEDAR, A.cedar, { signal: stop.signal });
    stop.abort();
    expect(await pending).toBe("aborted");
  });
});

describe("a name the admin kept for its holder (D14)", () => {
  it("kept only when reserved_for and owner_of both name the account", async () => {
    expect(await readAdminKept(sampleMarksChain(), SAMPLE_KEPT.name, SAMPLE_KEPT.account)).toBe("kept");
    expect(await readAdminKept(sampleMarksChain(), SAMPLE_KEPT.name, A.cedar)).toBe("not_kept");
    expect(await readAdminKept(sampleMarksChain(), CEDAR, A.cedar)).toBe("not_kept");
    const answers = sampleMarkAnswers();
    answers.set(samplePaths(SAMPLE_KEPT.name).owner, A.cedar);
    expect(await readAdminKept(sampleMarksChain({ answers }), SAMPLE_KEPT.name, SAMPLE_KEPT.account)).toBe("not_kept");
    expect(await readAdminKept(sampleMarksChain({ statuses: { [samplePaths(SAMPLE_KEPT.name).reservedFor]: 503 } }), SAMPLE_KEPT.name, SAMPLE_KEPT.account)).toBe("failed");
    expect(await readAdminKept(sampleMarksChain(), "Not A Name", SAMPLE_KEPT.account)).toBe("not_kept");
  });
});
