import { describe, expect, it } from "vitest";
import { nameMappingKey } from "@kalux/chain";
import { ADDRESS_A, ADDRESS_B, NAMES_LIVE, namesPath, scriptedExplorer } from "./test_support";
import { availability, checkTypedName, readKeptForYou } from "./names";

// The name step and a name kept for the business it names (business-mark.md, slice M5): exactly
// a name on the business list goes through when the admin kept it for the connected account with
// `reserve_for`; its look-alikes, the app's own words and the name for anyone else stay refused.

const key = (name: string) => {
  const k = nameMappingKey(name);
  if (!k.ok) throw new Error(name);
  return k.value;
};
const keptFor = (name: string, account: string) => ({ [namesPath("reserved_for", key(name))]: account });

describe("checkTypedName with the names kept for this account", () => {
  it("lets an exact business-list name through only when it is among them", () => {
    expect(checkTypedName("paypal")).toMatchObject({ state: "reserved", kept: "business", exact: true });
    expect(checkTypedName("PayPal", [], ["paypal"])).toEqual({ state: "kept", name: "paypal" });
    expect(checkTypedName("bank-of-america", [], ["bank-of-america"])).toEqual({ state: "kept", name: "bank-of-america" });
    // Kept for this account, but another listed name is typed.
    expect(checkTypedName("walmart", [], ["paypal"])).toMatchObject({ state: "reserved", kept: "business", exact: true });
  });

  it("still refuses look-alikes of a kept name, and the app's own words even if listed as kept", () => {
    expect(checkTypedName("paypa1", [], ["paypal"])).toMatchObject({ state: "reserved", kept: "business", exact: false, word: "paypal" });
    expect(checkTypedName("paypal-refunds", [], ["paypal"])).toMatchObject({ state: "reserved", kept: "business", exact: false });
    expect(checkTypedName("pay-pal", [], ["paypal"])).toMatchObject({ state: "reserved", kept: "business" });
    expect(checkTypedName("support", [], ["support"])).toMatchObject({ state: "reserved", kept: "app" });
    expect(checkTypedName("kalux-pro", [], ["kalux-pro"])).toMatchObject({ state: "reserved", kept: "app" });
    // A look-alike passed in as kept is never let through: only an exact list name is.
    expect(checkTypedName("paypa1", [], ["paypa1"])).toMatchObject({ state: "reserved", exact: false });
    // Names that are not on any list are unchanged.
    expect(checkTypedName("cedar-roofing", [], ["paypal"])).toEqual({ state: "ok", name: "cedar-roofing" });
  });
});

describe("readKeptForYou: reserved_for, read from the chain", () => {
  it("kept only when reserved_for is the connected account, for a business account", async () => {
    const { explorer } = scriptedExplorer(keptFor("paypal", ADDRESS_A));
    const chain = { explorer, table: NAMES_LIVE };
    expect(await readKeptForYou(chain, checkName("paypal"), ADDRESS_A, "business")).toBe("kept");
    expect(await readKeptForYou(chain, checkName("paypal"), ADDRESS_B, "business")).toBe("not_kept");
    expect(await readKeptForYou(chain, checkName("paypal"), null, "business")).toBe("not_kept");
    // A person's account: the names program registers a kept name only as a business's.
    expect(await readKeptForYou(chain, checkName("paypal"), ADDRESS_A, "worker")).toBe("not_kept");
    expect(await readKeptForYou(chain, checkName("paypal"), ADDRESS_A, "customer")).toBe("not_kept");
  });

  it("plainly reserved (reserved_for unset): not kept for anyone", async () => {
    const { explorer } = scriptedExplorer({ [namesPath("reserved", key("paypal"))]: true });
    expect(await readKeptForYou({ explorer, table: NAMES_LIVE }, checkName("paypal"), ADDRESS_A, "business")).toBe("not_kept");
  });

  it("reads nothing for a look-alike or a name off the list, nor while the program is not in the table", async () => {
    const live = scriptedExplorer(keptFor("paypa1", ADDRESS_A));
    expect(await readKeptForYou({ explorer: live.explorer, table: NAMES_LIVE }, checkName("paypa1"), ADDRESS_A, "business")).toBe("not_kept");
    expect(await readKeptForYou({ explorer: live.explorer, table: NAMES_LIVE }, checkName("cedar-roofing"), ADDRESS_A, "business")).toBe("not_kept");
    expect(live.asked).toEqual([]);
    const absent = scriptedExplorer(keptFor("paypal", ADDRESS_A));
    expect(await readKeptForYou({ explorer: absent.explorer }, checkName("paypal"), ADDRESS_A, "business")).toBe("not_open");
    expect(absent.asked).toEqual([]);
  });

  it("availability counts the kept name as reserved for any other account", async () => {
    const { explorer } = scriptedExplorer(keptFor("paypal", ADDRESS_A));
    const chain = { explorer, table: NAMES_LIVE };
    expect((await availability(chain, checkName("paypal"), ADDRESS_B)).state).toBe("reserved");
  });
});

function checkName(typed: string) {
  const c = checkTypedName(typed);
  if (!("name" in c)) throw new Error(typed);
  return c.name;
}
