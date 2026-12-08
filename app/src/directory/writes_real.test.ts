// Against the real program table, where nothing is deployed: every directory and card write stops
// before Shield is asked, and nothing is read or sent.

import { LISTINGS_PROGRAM, NETWORKS, createExplorer, publishListingInputs } from "@kalux/chain";
import { createFakeShield, sendWrite } from "@kalux/wallet";
import { describe, expect, it } from "vitest";
import { SAMPLE_ACCOUNTS } from "../components/directory/sample_directory";
import { cardsLive, issueCard, readProfileCard, setCardShown } from "./card";
import { publishListing, publishRoom, updateListing, withdrawListing } from "./publish";
import { memorySession } from "./test_support";
import { sendOne } from "./writes";

const [ME] = SAMPLE_ACCOUNTS;

describe("nothing is deployed", () => {
  it("every write is not live, and Shield is never asked", async () => {
    const reads: string[] = [];
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch: async (url) => {
      reads.push(String(url));
      return new Response("null", { status: 200 });
    } });
    const fake = createFakeShield({ address: ME, execute: [{ value: { transactionId: "at1x" } }] });
    await fake.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, []);
    const deps = { chain: { explorer }, send: (r: Parameters<typeof sendWrite>[1]) => sendWrite({ port: fake, explorer }, r), signer: ME, session: memorySession(), now: () => 0 };
    const draft = { headline: "Roof repairs", area: "Bend", description: "", takingClients: true };
    expect(cardsLive(deps.chain)).toBe(false);
    expect(await publishRoom(deps.chain, "sample-cedar-roofing", ME)).toEqual({ state: "not_live" });
    expect(await publishListing(deps, { name: "sample-cedar-roofing", linked: ME }, draft, (n) => new Uint8Array(n).fill(1))).toEqual({ state: "not_live" });
    expect(await updateListing(deps, ME, { poster: ME, id: 5n }, draft)).toEqual({ state: "not_live" });
    expect(await withdrawListing(deps, ME, { poster: ME, id: 5n })).toEqual({ state: "not_live" });
    expect(await issueCard(deps, { name: "sample-cedar-roofing", linked: ME }, true)).toEqual({ state: "not_live" });
    expect(await setCardShown(deps, { name: "sample-cedar-roofing", linked: ME }, false)).toEqual({ state: "not_live" });
    expect(await readProfileCard(deps.chain, "sample-cedar-roofing")).toEqual({ kind: "not_live" });

    // Even a call built and handed straight to the wallet's write path stops at chain's table.
    const call = publishListingInputs(5n, "sample-cedar-roofing", true, new Uint8Array([0, 1, 2]));
    if (!call.ok) throw new Error(call.reason);
    expect(call.value.program).toBe(LISTINGS_PROGRAM);
    expect(await sendOne(deps, { ...call.value, fee: "public", touches: [] } as never)).toEqual({ state: "not_live" });

    expect(fake.calls.execute).toEqual([]);
    expect(reads).toEqual([]);
  });
});
