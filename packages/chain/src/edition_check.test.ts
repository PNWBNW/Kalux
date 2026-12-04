// The edition check against a table where two programs are deployed on testnet. The real table
// says nothing is deployed (program_table.test.ts holds that); here deployments.ts is replaced.
import { describe, expect, it, vi } from "vitest";
import { checkEditions } from "./edition_check";
import { type Reply, drive, json, status, testExplorer } from "./test_support";

vi.mock("./deployments", () => ({
  DEPLOYMENTS: {
    testnet: {
      kalux_names_v1: { edition: 1, sha256: "7095c8ac9def705edaff6f2f4a2b5a06acf419ab355970a1d4dc1eb54871e73c" },
      kalux_jobs_v1: { edition: 0, sha256: "bda3f41f31d6b488bcf625aaf5bf7181266ac92530c540a3c9bae5ce8a432c49" },
    },
    mainnet: {},
  },
}));

const NAMES_TEXT = "program kalux_names_v1.aleo;\n";
const JOBS_TEXT = "program kalux_jobs_v1.aleo;\n";

type Chain = Record<string, { edition: Reply; text: Reply }>;
const GOOD: Chain = {
  "kalux_names_v1.aleo": { edition: json(1), text: json(NAMES_TEXT) },
  "kalux_jobs_v1.aleo": { edition: json(0), text: json(JOBS_TEXT) },
};

function explorerOn(chain: Chain) {
  return testExplorer((url) => {
    const m = /\/program\/([a-z0-9_]+\.aleo)(\/latest_edition)?$/.exec(url);
    const entry = m ? chain[m[1]!] : undefined;
    if (!entry) return [status(404)];
    return [m![2] ? entry.edition : entry.text];
  });
}

describe("the edition check", () => {
  it("passes when every program matches its edition and text", async () => {
    const { explorer, vc, net } = explorerOn(GOOD);
    expect(await drive(checkEditions(explorer, ["kalux_names_v1", "kalux_jobs_v1"]), vc)).toEqual({ ok: true, value: ["kalux_names_v1", "kalux_jobs_v1"] });
    expect(net.calls).toHaveLength(4);
  });

  it("reads fresh every time, never from the cache", async () => {
    const { explorer, vc, net } = explorerOn(GOOD);
    await drive(checkEditions(explorer, ["kalux_names_v1"]), vc);
    await drive(checkEditions(explorer, ["kalux_names_v1"]), vc);
    expect(net.calls).toHaveLength(4);
  });

  it("checks a program named twice once", async () => {
    const { explorer, vc, net } = explorerOn(GOOD);
    expect(await drive(checkEditions(explorer, ["kalux_jobs_v1", "kalux_jobs_v1"]), vc)).toEqual({ ok: true, value: ["kalux_jobs_v1"] });
    expect(net.calls).toHaveLength(2);
  });

  it("refuses a different edition", async () => {
    const { explorer, vc } = explorerOn({ ...GOOD, "kalux_names_v1.aleo": { edition: json(2), text: json(NAMES_TEXT) } });
    expect(await drive(checkEditions(explorer, ["kalux_names_v1", "kalux_jobs_v1"]), vc)).toEqual({
      ok: false,
      reason: "refused",
      problems: [{ program: "kalux_names_v1", reason: "wrong_edition", expected: 1, found: 2 }],
    });
  });

  it("refuses a different text at the pinned edition", async () => {
    const { explorer, vc } = explorerOn({ ...GOOD, "kalux_jobs_v1.aleo": { edition: json(0), text: json(`${JOBS_TEXT} `) } });
    const r = await drive(checkEditions(explorer, ["kalux_jobs_v1"]), vc);
    expect(r).toMatchObject({ ok: false, reason: "refused", problems: [{ program: "kalux_jobs_v1", reason: "wrong_text", expected: "bda3f41f31d6b488bcf625aaf5bf7181266ac92530c540a3c9bae5ce8a432c49" }] });
  });

  it("refuses a program the explorer does not have", async () => {
    const { explorer, vc } = explorerOn({ "kalux_names_v1.aleo": GOOD["kalux_names_v1.aleo"]! });
    expect(await drive(checkEditions(explorer, ["kalux_names_v1", "kalux_jobs_v1"]), vc)).toEqual({ ok: false, reason: "refused", problems: [{ program: "kalux_jobs_v1", reason: "absent_on_chain" }] });
  });

  it("refuses a program the table lists as not deployed, without asking the explorer", async () => {
    const { explorer, vc, net } = explorerOn(GOOD);
    expect(await drive(checkEditions(explorer, ["kalux_letters_v1"]), vc)).toEqual({ ok: false, reason: "refused", problems: [{ program: "kalux_letters_v1", reason: "not_deployed" }] });
    expect(net.calls).toHaveLength(0);
  });

  it("refuses when a read fails, after its retries", async () => {
    const { explorer, vc } = explorerOn({ ...GOOD, "kalux_jobs_v1.aleo": { edition: status(503), text: json(JOBS_TEXT) } });
    const r = await drive(checkEditions(explorer, ["kalux_names_v1", "kalux_jobs_v1"]), vc);
    expect(r).toMatchObject({ ok: false, reason: "refused", problems: [{ program: "kalux_jobs_v1", reason: "read_failed", failure: { reason: "server_error", attempts: 4 } }] });
  });

  it("refuses when the explorer cannot be reached at all, naming every program", async () => {
    const { explorer, vc } = testExplorer(() => ["network_error"]);
    const r = await drive(checkEditions(explorer, ["kalux_names_v1", "kalux_jobs_v1"]), vc);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason === "refused" && r.problems.map((p) => [p.program, p.reason])).toEqual([
      ["kalux_names_v1", "read_failed"],
      ["kalux_jobs_v1", "read_failed"],
    ]);
  });

  it("refuses a body that is not an edition", async () => {
    const { explorer, vc } = explorerOn({ ...GOOD, "kalux_names_v1.aleo": { edition: json("1"), text: json(NAMES_TEXT) } });
    expect(await drive(checkEditions(explorer, ["kalux_names_v1"]), vc)).toMatchObject({ ok: false, problems: [{ reason: "read_failed", failure: { reason: "bad_body" } }] });
  });

  it("refuses when aborted", async () => {
    const { explorer, vc } = explorerOn(GOOD);
    const c = new AbortController();
    c.abort();
    expect(await drive(checkEditions(explorer, ["kalux_names_v1"], { signal: c.signal }), vc)).toMatchObject({ ok: false, problems: [{ reason: "read_failed", failure: { reason: "aborted" } }] });
  });

  it("refuses an empty list and a program it does not know", async () => {
    const { explorer, vc } = explorerOn(GOOD);
    expect(await drive(checkEditions(explorer, []), vc)).toEqual({ ok: false, reason: "nothing_to_check" });
    expect(await drive(checkEditions(explorer, ["credits" as never]), vc)).toEqual({ ok: false, reason: "unknown_program" });
  });

  it("checks against the explorer's own network: on mainnet nothing is deployed", async () => {
    const { createExplorer } = await import("./explorer");
    const { NETWORKS } = await import("./networks");
    const { vc, net } = explorerOn(GOOD);
    const mainnet = createExplorer({ network: NETWORKS.mainnet, fetch: net.fetch, clock: vc.clock });
    expect(await drive(checkEditions(mainnet, ["kalux_names_v1"]), vc)).toEqual({ ok: false, reason: "refused", problems: [{ program: "kalux_names_v1", reason: "not_deployed" }] });
  });
});
