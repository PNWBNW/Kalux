// The write path against chain's real table, unchanged: no Kalux program is deployed yet, so
// every write is refused before the explorer or the wallet is reached, `accept_extended`'s two
// records included. reviews_records.test.ts sends the reviews program's own functions with the
// program put in the table.
import { PROGRAM_NAMES, functionNames, functionSpec, isRecordShape, programTable } from "@kalux/chain";
import { describe, expect, it } from "vitest";
import { createFakeShield } from "./fake_wallet";
import { MAX_RECORD_INPUTS, type WriteRequest, sendWrite } from "./send";
import { drive, testExplorer, transactionId } from "./test_support";

describe("the real program table today", () => {
  it("lists no Kalux program as present on either network", () => {
    for (const network of ["testnet", "mainnet"] as const) {
      for (const name of PROGRAM_NAMES) expect(programTable(network)[name].present).toBe(false);
    }
  });

  for (const program of PROGRAM_NAMES) {
    for (const fn of functionNames(program)) {
      const expected = { reason: "not_in_table" };
      it(`refuses ${program}/${fn} as not in the table, before the explorer or the wallet`, async () => {
        const fake = createFakeShield({ execute: [{ value: { transactionId: transactionId(1) } }] });
        await fake.connect("testnet" as never, "DECRYPT_UPON_REQUEST" as never, []);
        const { explorer, vc, net } = testExplorer(() => [{ status: 200, body: "1" }]);
        const request = { program, function: fn, inputs: [], fee: "private", touches: [] } as unknown as WriteRequest;
        const r = await drive(sendWrite({ port: fake, explorer, clock: vc.clock }, request, { allowAdmin: true }), vc);
        expect(r).toMatchObject({ outcome: "refused", ...expected });
        expect(fake.calls.execute).toEqual([]);
        expect(net.calls).toEqual([]);
      });
    }
  }

  it("lists no function with more than two records, and one with two: kalux_reviews_v1's accept_extended", () => {
    const count = (p: (typeof PROGRAM_NAMES)[number], fn: string) => functionSpec(p, fn)!.inputs.filter(([, shape]) => isRecordShape(shape)).length;
    const all = PROGRAM_NAMES.flatMap((p) => functionNames(p).map((fn) => [`${p}/${fn}`, count(p, fn)] as const));
    expect(all.filter(([, n]) => n > MAX_RECORD_INPUTS)).toEqual([]);
    expect(all.filter(([, n]) => n === 2).map(([name]) => name)).toEqual(["kalux_reviews_v1/accept_extended"]);
    expect(all.filter(([, n]) => n === 1).map(([name]) => name).sort()).toEqual(["kalux_reviews_v1/accept", "kalux_reviews_v1/extend", "kalux_reviews_v1/review", "kalux_reviews_v1/revise", "kalux_reviews_v1/withdraw"]);
  });
});
