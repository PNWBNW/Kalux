// The write path against chain's real table, unchanged: no Kalux program is deployed yet, so
// every write is refused before the explorer or the wallet is reached.
import { PROGRAM_NAMES, programTable } from "@kalux/chain";
import { describe, expect, it } from "vitest";
import { createFakeShield } from "./fake_wallet";
import { functionNames } from "./functions";
import { type WriteRequest, sendWrite } from "./send";
import { drive, testExplorer, transactionId } from "./test_support";

describe("the real program table today", () => {
  it("lists no Kalux program as present on either network", () => {
    for (const network of ["testnet", "mainnet"] as const) {
      for (const name of PROGRAM_NAMES) expect(programTable(network)[name].present).toBe(false);
    }
  });

  for (const program of PROGRAM_NAMES) {
    for (const fn of functionNames(program)) {
      it(`refuses ${program}/${fn} as not in the table, before the explorer or the wallet`, async () => {
        const fake = createFakeShield({ execute: [{ value: { transactionId: transactionId(1) } }] });
        await fake.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, []);
        const { explorer, vc, net } = testExplorer(() => [{ status: 200, body: "1" }]);
        const request = { program, function: fn, inputs: [], fee: "private", touches: [] } as unknown as WriteRequest;
        const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request, { allowAdmin: true }), vc);
        expect(r).toMatchObject({ outcome: "refused", reason: "not_in_table" });
        expect(fake.calls.execute).toEqual([]);
        expect(net.calls).toEqual([]);
      });
    }
  }
});
