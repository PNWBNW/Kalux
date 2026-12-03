// One write at a time per account.
import { describe, expect, it } from "vitest";
import { type LockManagerLike, createSerialiser } from "./locks";

const tick = (ms = 1) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("the write queue", () => {
  it("runs work under one name one at a time, in the order asked", async () => {
    const serialise = createSerialiser(undefined);
    const log: string[] = [];
    const job = (label: string, ms: number) =>
      serialise("a", async () => {
        log.push(`start ${label}`);
        await tick(ms);
        log.push(`end ${label}`);
        return label;
      });
    expect(await Promise.all([job("1", 8), job("2", 1), job("3", 4)])).toEqual(["1", "2", "3"]);
    expect(log).toEqual(["start 1", "end 1", "start 2", "end 2", "start 3", "end 3"]);
  });

  it("lets different names run side by side", async () => {
    const serialise = createSerialiser(undefined);
    const log: string[] = [];
    await Promise.all([
      serialise("a", async () => {
        log.push("a in");
        await tick(8);
        log.push("a out");
      }),
      serialise("b", async () => {
        log.push("b in");
        await tick(1);
        log.push("b out");
      }),
    ]);
    expect(log).toEqual(["a in", "b in", "b out", "a out"]);
  });

  it("carries on after a failure, and hands the failure to its own caller only", async () => {
    const serialise = createSerialiser(undefined);
    const failed = serialise("a", async () => {
      throw new Error("first fails");
    });
    const next = serialise("a", async () => "second runs");
    await expect(failed).rejects.toThrow("first fails");
    await expect(next).resolves.toBe("second runs");
  });

  it("takes the browser's lock of the same name when there is one", async () => {
    const taken: string[] = [];
    const locks: LockManagerLike = {
      request: async (name, callback) => {
        taken.push(name);
        return callback();
      },
    };
    const serialise = createSerialiser(locks);
    expect(await serialise("kalux-vault:x", async () => 42)).toBe(42);
    expect(taken).toEqual(["kalux-vault:x"]);
  });
});
