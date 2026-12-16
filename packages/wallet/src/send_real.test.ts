// The write path against chain's real table, unchanged: no Kalux program is deployed yet, so
// every write is refused before the explorer or the wallet is reached. A function that takes two
// records (`accept_extended` of docs/architecture/HANDOFF.md) is refused earlier still, as one
// this wallet cannot send, until slice H6 lets it take two.
import { PROGRAM_NAMES, functionNames, functionSpec, isRecordShape, programTable } from "@kalux/chain";
import { describe, expect, it } from "vitest";
import { createFakeShield } from "./fake_wallet";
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
      const records = functionSpec(program, fn)!.inputs.filter(([, shape]) => isRecordShape(shape)).length;
      const expected = records > 1 ? { reason: "bad_record_spec", problem: "more_than_one_record" } : { reason: "not_in_table" };
      it(`refuses ${program}/${fn} as ${expected.reason === "not_in_table" ? "not in the table" : "taking more than one record"}, before the explorer or the wallet`, async () => {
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

  it("refuses exactly one function as taking more than one record: kalux_reviews_v1's accept_extended", () => {
    const many = PROGRAM_NAMES.flatMap((p) => functionNames(p).filter((fn) => functionSpec(p, fn)!.inputs.filter(([, shape]) => isRecordShape(shape)).length > 1).map((fn) => `${p}/${fn}`));
    expect(many).toEqual(["kalux_reviews_v1/accept_extended"]);
  });
});
