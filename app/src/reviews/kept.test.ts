// What the offers collection keeps of a send in progress: since slice H7 an offer entry says which
// stage it is at (its words, the `offer` message, or the offer itself) and which message carries the
// words. An entry kept before that reads as the offer's stage with no message.

import { describe, expect, it } from "vitest";
import { localIdFrom } from "@kalux/core";
import { parseSends } from "./kept";

const id = (seed: number): string => {
  const made = localIdFrom(new Uint8Array(16).fill(seed));
  if (!made.ok) throw new Error(made.reason);
  return made.value;
};

const OLD = { ref: id(1), status: "failed", problem: "declined", mayHaveLanded: false, lastTry: null, txIds: [] };
const sends = (...offers: unknown[]) => ({ v: 1, offers, accepts: [] });

describe("an offer entry", () => {
  it("kept before H7 reads as the offer's stage, with no message", () => {
    expect(parseSends(sends(OLD))?.offers).toEqual([{ ...OLD, stage: "offer", message: null }]);
  });

  it("kept by H7 reads with its stage and its message", () => {
    const words = { ...OLD, stage: "message", message: id(2), status: "asking", problem: null };
    expect(parseSends(sends(words))?.offers).toEqual([words]);
    expect(parseSends(sends({ ...OLD, stage: "offer", message: null }))?.offers).toEqual([{ ...OLD, stage: "offer", message: null }]);
  });

  it("refuses an entry that is neither shape, each beside the twin above that reads", () => {
    const refused: [string, unknown][] = [
      ["a stage this app never writes", { ...OLD, stage: "words", message: id(2) }],
      ["a message that is not a message id", { ...OLD, stage: "message", message: "not-an-id" }],
      ["a stage with no message key", { ...OLD, stage: "offer" }],
      ["a message with no stage key", { ...OLD, message: id(2) }],
      ["one key more", { ...OLD, stage: "offer", message: null, extra: 1 }],
    ];
    for (const [why, entry] of refused) expect([why, parseSends(sends(entry))]).toEqual([why, null]);
  });
});
