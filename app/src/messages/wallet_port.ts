// The letters port over the wallet package: sends go through its one write path (useWrite, or
// sendWrite in tests), and records come from its record reader. While the letters program is not
// in chain's table, both refuse before Shield is asked, and nothing is sent.

import type { LettersCall } from "@kalux/chain";
import type { RecordsResult, WriteRequest, WriteResult } from "@kalux/wallet";
import { type LettersPort, type RecordsRead, type SendOutcome, type SendStage, outcomeOf, requestOf } from "./letters";

export type WalletIo = {
  readonly write: (request: WriteRequest) => Promise<WriteResult>;
  readonly records: () => Promise<RecordsResult>;
};

export function lettersPort(io: WalletIo): LettersPort {
  return {
    async send(call: LettersCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome> {
      onStage?.("checking");
      try {
        return outcomeOf(await io.write(requestOf(call)));
      } catch {
        return { kind: "maybe", detail: "unexpected" };
      }
    },
    async records(): Promise<RecordsRead> {
      try {
        const read = await io.records();
        return read.ok ? { ok: true, records: read.value.records } : { ok: false, reason: read.reason };
      } catch {
        return { ok: false, reason: "unexpected" };
      }
    },
  };
}
