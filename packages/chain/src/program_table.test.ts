import { describe, expect, it } from "vitest";
import { DEPLOYMENTS } from "./deployments";
import { NETWORKS, pickNetwork } from "./networks";
import { PROGRAM_NAMES } from "./program_names";
import { readFileSync } from "node:fs";
import { isAddress } from "./address";
import { ADMIN_ACCOUNT, buildProgramTable, deployedProgramId, isDeployed, programEntry, programTable } from "./program_table";
import { ChainError } from "./result";
import { leoSource } from "./test_support";

const SHA = "a".repeat(64);

describe("the program table today", () => {
  it("lists every program, in order", () => {
    expect([...PROGRAM_NAMES]).toEqual(["kalux_names_v1", "kalux_letters_v1", "kalux_jobs_v1", "kalux_listings_v1", "kalux_requests_v1", "kalux_cards_v1", "kalux_reviews_v1", "kalux_credentials_v1", "kalux_marks_v1", "kalux_opportunities_v1"]);
  });

  it("says truthfully that nothing is deployed, on either network", () => {
    expect(DEPLOYMENTS).toEqual({ testnet: {}, mainnet: {} });
    for (const network of ["testnet", "mainnet"] as const) {
      for (const name of PROGRAM_NAMES) {
        expect(isDeployed(network, name), `${name} on ${network}`).toBe(false);
        expect(isDeployed(NETWORKS[network], name)).toBe(false);
        expect(programEntry(network, name)).toEqual({ name, present: false });
        expect(deployedProgramId(network, name)).toBeNull();
      }
    }
  });

  it("cannot be changed at run time", () => {
    const table = programTable("testnet");
    expect(Object.isFrozen(table)).toBe(true);
    expect(Object.isFrozen(table.kalux_names_v1)).toBe(true);
  });
});

describe("filling the table in", () => {
  it("a present program carries its id, edition and hash", () => {
    const table = buildProgramTable("testnet", { kalux_names_v1: { edition: 2, sha256: SHA } });
    expect(table.kalux_names_v1).toEqual({ name: "kalux_names_v1", present: true, id: "kalux_names_v1.aleo", edition: 2, sha256: SHA });
    expect(table.kalux_jobs_v1).toEqual({ name: "kalux_jobs_v1", present: false });
  });

  it("is impossible half way: an edition with no hash, a hash with no edition, or a bad value is refused", () => {
    const bad: unknown[] = [
      { kalux_names_v1: { edition: 0 } },
      { kalux_names_v1: { sha256: SHA } },
      { kalux_names_v1: {} },
      { kalux_names_v1: null },
      { kalux_names_v1: { edition: -1, sha256: SHA } },
      { kalux_names_v1: { edition: 1.5, sha256: SHA } },
      { kalux_names_v1: { edition: "0", sha256: SHA } },
      { kalux_names_v1: { edition: 0, sha256: SHA.toUpperCase() } },
      { kalux_names_v1: { edition: 0, sha256: SHA.slice(1) } },
      { kalux_names_v1: { edition: 0, sha256: `${SHA.slice(1)}g` } },
      { credits: { edition: 0, sha256: SHA } },
      null,
    ];
    for (const deployed of bad) {
      expect(() => buildProgramTable("testnet", deployed as never), JSON.stringify(deployed)).toThrow(ChainError);
    }
  });
});

describe("networks", () => {
  it("default to testnet when nothing is set", () => {
    expect(pickNetwork(undefined)).toBe(NETWORKS.testnet);
    expect(pickNetwork("")).toBe(NETWORKS.testnet);
    expect(pickNetwork(null)).toBe(NETWORKS.testnet);
    expect(pickNetwork("mainnet")).toBe(NETWORKS.mainnet);
    expect(pickNetwork(" testnet ")).toBe(NETWORKS.testnet);
  });

  it("refuse an unknown setting rather than read the wrong network", () => {
    for (const s of ["Testnet", "main", "canary", "1"]) expect(() => pickNetwork(s)).toThrow(ChainError);
  });

  it("carry the explorer base and the network ids", () => {
    expect(NETWORKS.testnet).toEqual({ name: "testnet", explorerBase: "https://api.explorer.provable.com/v2/testnet", walletNetwork: "testnet", networkId: 1, genesisTimestamp: 1_715_776_496 });
    expect(NETWORKS.mainnet).toEqual({ name: "mainnet", explorerBase: "https://api.explorer.provable.com/v2/mainnet", walletNetwork: "mainnet", networkId: 0, genesisTimestamp: 1_725_462_000 });
  });
});

describe("the admin account", () => {
  it("is a valid address, the one programs/run_tests.py checks every annotation against", () => {
    expect(isAddress(ADMIN_ACCOUNT)).toBe(true);
    const text = readFileSync(new URL("../../../programs/run_tests.py", import.meta.url), "utf8");
    expect(/^ADMIN_ADDRESS = "(aleo1[a-z0-9]+)"$/m.exec(text)?.[1]).toBe(ADMIN_ACCOUNT);
  });

  it("is the address every program's @admin annotation names, in all ten", () => {
    for (const name of PROGRAM_NAMES) {
      const found = [...leoSource(name).matchAll(/@admin\(address = "(aleo1[a-z0-9]+)"\)/g)].map((m) => m[1]);
      expect(found.length, name).toBeGreaterThan(0);
      for (const a of found) expect(a, name).toBe(ADMIN_ACCOUNT);
    }
  });
});
