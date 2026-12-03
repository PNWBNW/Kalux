// Asking the browser to keep storage.
import { describe, expect, it } from "vitest";
import { persistence, requestPersistence } from "./persistence";

describe("persistent storage", () => {
  it("says unsupported when the browser cannot tell", async () => {
    expect(await persistence(undefined)).toBe("unsupported");
    expect(await persistence({})).toBe("unsupported");
    expect(await requestPersistence(undefined)).toBe("unsupported");
    expect(
      await persistence({
        persisted: async () => {
          throw new Error("refused");
        },
      }),
    ).toBe("unsupported");
  });

  it("reports what is granted without asking", async () => {
    let asked = 0;
    const granted = { persisted: async () => true, persist: async () => (asked++, true) };
    expect(await persistence(granted)).toBe("persistent");
    expect(await requestPersistence(granted)).toBe("persistent");
    expect(asked).toBe(0);
  });

  it("asks once storage is best effort, and reports the answer", async () => {
    expect(await requestPersistence({ persisted: async () => false, persist: async () => true })).toBe("persistent");
    expect(await requestPersistence({ persisted: async () => false, persist: async () => false })).toBe("best_effort");
    expect(await requestPersistence({ persisted: async () => false })).toBe("best_effort");
    expect(
      await requestPersistence({
        persisted: async () => false,
        persist: async () => {
          throw new Error("refused");
        },
      }),
    ).toBe("best_effort");
  });
});
