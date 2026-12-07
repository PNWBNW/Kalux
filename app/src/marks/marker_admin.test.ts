import { describe, expect, it } from "vitest";
import { MARKER_TRUSTED, NETWORKS, ZERO_ADDRESS, addMarkerInputs, createExplorer, nameKey, reserveForInputs, retireMarkerInputs } from "@kalux/chain";
import { markToken } from "@kalux/core";
import { ADDRESS_A, ADDRESS_B } from "../account/test_support";
import { addMarker, keepName, planAddMarker, planKeepName, planRetireMarker, retireMarker } from "./marker_admin";
import { ADMIN_ACCOUNT } from "./marker_role";
import { DAY, fakeMarks } from "./test_support";

// The admin's part of the marker's page: add_marker, retire_marker and reserve_for, each planned
// fresh against the chain, sent with the caller saying it is the admin, and read back.

const MARKER = "aleo1dcqxkqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq48vpzh";

const tokenFor = (name: string, account: string, network = "testnet") => {
  const t = markToken(network, name, account);
  if (!t.ok) throw new Error(t.reason);
  return t.value;
};

describe("only the admin", () => {
  it("refuses every call for any other account, and reads nothing", async () => {
    const f = fakeMarks();
    const before = f.asked.length;
    for (const me of [MARKER, ADDRESS_A, null]) {
      expect(await planAddMarker(f.chain, me, ADDRESS_B)).toEqual({ ok: false, refusal: { reason: "not_admin" } });
      expect(await planRetireMarker(f.chain, me, MARKER, "1")).toEqual({ ok: false, refusal: { reason: "not_admin" } });
      expect(await planKeepName(f.chain, me, tokenFor("paypal", ADDRESS_A))).toEqual({ ok: false, refusal: { reason: "not_admin" } });
    }
    expect(f.asked.length).toBe(before);
  });

  it("reads and signs nothing while the programs are not in the table", async () => {
    const asked: string[] = [];
    const chain = { explorer: createExplorer({ network: NETWORKS.testnet, fetch: async (u) => (asked.push(u), new Response("null")) }) };
    const f = fakeMarks();
    const port = f.writer(ADMIN_ACCOUNT);
    expect(await addMarker({ chain, port }, ADMIN_ACCOUNT, MARKER)).toEqual({ ok: false, refusal: { reason: "not_live" } });
    expect(await retireMarker({ chain, port }, ADMIN_ACCOUNT, MARKER, "1")).toEqual({ ok: false, refusal: { reason: "not_live" } });
    expect(await keepName({ chain, port }, ADMIN_ACCOUNT, tokenFor("paypal", ADDRESS_A))).toEqual({ ok: false, refusal: { reason: "not_live" } });
    expect(asked).toEqual([]);
    expect(port.shield.calls.execute).toEqual([]);
  });
});

describe("naming a marker", () => {
  it("adds an account once, sent as the admin, and read back trusted", async () => {
    const f = fakeMarks();
    const port = f.writer(ADMIN_ACCOUNT);
    expect(await planAddMarker(f.chain, ADMIN_ACCOUNT, ` ${MARKER} `)).toEqual({ ok: true, plan: { marker: MARKER, self: false } });
    expect(await addMarker({ chain: f.chain, port }, ADMIN_ACCOUNT, MARKER)).toEqual({ ok: true, outcome: { kind: "done" } });
    const call = addMarkerInputs(MARKER);
    expect(call.ok && f.calls[0]!.call).toEqual(call.ok ? call.value : null);
    expect(port.admin).toEqual([true]);
    expect(f.marker(MARKER)).toBe(MARKER_TRUSTED);
    expect(await planAddMarker(f.chain, ADMIN_ACCOUNT, MARKER)).toEqual({ ok: false, refusal: { reason: "already_added", voidFrom: MARKER_TRUSTED } });
    f.addMarker(ADDRESS_B, 5);
    expect(await planAddMarker(f.chain, ADMIN_ACCOUNT, ADDRESS_B)).toEqual({ ok: false, refusal: { reason: "already_added", voidFrom: 5 } });
    expect(await planAddMarker(f.chain, ADMIN_ACCOUNT, ADMIN_ACCOUNT)).toEqual({ ok: true, plan: { marker: ADMIN_ACCOUNT, self: true } });
  });

  it("refuses a typed value that is not an address, and the zero address", async () => {
    const f = fakeMarks();
    for (const typed of ["", "aleo1", "cedar-roofing", `${MARKER}x`]) expect(await planAddMarker(f.chain, ADMIN_ACCOUNT, typed), typed).toEqual({ ok: false, refusal: { reason: "bad_address" } });
    expect(await planAddMarker(f.chain, ADMIN_ACCOUNT, ZERO_ADDRESS)).toEqual({ ok: false, refusal: { reason: "zero_address" } });
    f.down = true;
    expect(await planAddMarker(f.chain, ADMIN_ACCOUNT, MARKER)).toEqual({ ok: false, refusal: { reason: "unreadable" } });
  });

  it("a declined approval is reported as not sent, and the mapping does not change", async () => {
    const f = fakeMarks();
    f.failNext(ADMIN_ACCOUNT, { kind: "not_sent", problem: "declined", detail: "declined" });
    expect(await addMarker({ chain: f.chain, port: f.writer(ADMIN_ACCOUNT) }, ADMIN_ACCOUNT, MARKER)).toEqual({ ok: true, outcome: { kind: "not_sent", problem: "declined", detail: "declined" } });
    expect(f.marker(MARKER)).toBeUndefined();
  });
});

describe("retiring a marker", () => {
  it("retires from a block at or below the latest, only moving earlier, and reads it back", async () => {
    const f = fakeMarks();
    f.addMarker(MARKER);
    const from = f.height - 3 * DAY;
    expect(await planRetireMarker(f.chain, ADMIN_ACCOUNT, MARKER, ` ${from.toLocaleString("en-US")} `)).toMatchObject({ ok: true, plan: { marker: MARKER, voidFrom: from, height: f.height } });
    const port = f.writer(ADMIN_ACCOUNT);
    expect(await retireMarker({ chain: f.chain, port }, ADMIN_ACCOUNT, MARKER, String(from))).toEqual({ ok: true, outcome: { kind: "done" } });
    const call = retireMarkerInputs(MARKER, from);
    expect(call.ok && f.calls[0]!.call).toEqual(call.ok ? call.value : null);
    expect(port.admin).toEqual([true]);
    expect(f.marker(MARKER)).toBe(from);
    expect(await planRetireMarker(f.chain, ADMIN_ACCOUNT, MARKER, String(from))).toEqual({ ok: false, refusal: { reason: "not_earlier", stored: from } });
    expect((await planRetireMarker(f.chain, ADMIN_ACCOUNT, MARKER, String(from - 1))).ok).toBe(true);
  });

  it("refuses an account never added, a block above the latest, and a value that is not a block", async () => {
    const f = fakeMarks();
    expect(await planRetireMarker(f.chain, ADMIN_ACCOUNT, MARKER, "1")).toEqual({ ok: false, refusal: { reason: "never_added" } });
    f.addMarker(MARKER);
    expect(await planRetireMarker(f.chain, ADMIN_ACCOUNT, MARKER, String(f.height + 1))).toEqual({ ok: false, refusal: { reason: "above_height", height: f.height } });
    for (const typed of ["", "-1", "1.5", "01", "abc", String(MARKER_TRUSTED), "99999999999"])
      expect(await planRetireMarker(f.chain, ADMIN_ACCOUNT, MARKER, typed), typed).toEqual({ ok: false, refusal: { reason: "bad_height" } });
    expect(await planRetireMarker(f.chain, ADMIN_ACCOUNT, "nobody", "1")).toEqual({ ok: false, refusal: { reason: "bad_address" } });
  });
});

describe("keeping a name for a business", () => {
  it("keeps an organisation's own name on the list for the token's account, key from the token's name, and reads it back", async () => {
    const f = fakeMarks();
    f.reserve("paypal");
    const token = tokenFor("paypal", ADDRESS_A);
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, token)).toEqual({ ok: true, plan: { name: "paypal", account: ADDRESS_A, movesFrom: null } });
    const port = f.writer(ADMIN_ACCOUNT);
    expect(await keepName({ chain: f.chain, port }, ADMIN_ACCOUNT, token)).toEqual({ ok: true, outcome: { kind: "done" } });
    const call = reserveForInputs("paypal", ADDRESS_A);
    expect(call.ok && f.calls[0]!.call).toEqual(call.ok ? call.value : null);
    const key = nameKey("paypal");
    expect(f.calls[0]!.call.inputs[0]).toBe(key.ok ? `${key.value}field` : "");
    expect(port.admin).toEqual([true]);
    expect(f.keptFor("paypal")).toBe(ADDRESS_A);
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, token)).toEqual({ ok: false, refusal: { reason: "already_kept" } });
    // Kept for another account: this moves it.
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, tokenFor("paypal", ADDRESS_B))).toEqual({ ok: true, plan: { name: "paypal", account: ADDRESS_B, movesFrom: ADDRESS_A } });
  });

  it("refuses a bad token, another network, a name not on the list, the admin's own account, and a person's", async () => {
    const f = fakeMarks();
    f.reserve("paypal");
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, "  ")).toEqual({ ok: false, refusal: { reason: "bad_token", failure: "empty" } });
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, "kalux-mark v1 nothing")).toMatchObject({ ok: false, refusal: { reason: "bad_token" } });
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, tokenFor("paypal", ADDRESS_A, "mainnet"))).toEqual({ ok: false, refusal: { reason: "other_network", network: "mainnet" } });
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, tokenFor("cedar-roofing", ADDRESS_A))).toEqual({ ok: false, refusal: { reason: "not_listed" } });
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, tokenFor("paypal-support", ADDRESS_A))).toEqual({ ok: false, refusal: { reason: "not_listed" } });
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, tokenFor("paypal", ADMIN_ACCOUNT))).toEqual({ ok: false, refusal: { reason: "account_is_admin" } });
    f.setKind(ADDRESS_A, "person");
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, tokenFor("paypal", ADDRESS_A))).toEqual({ ok: false, refusal: { reason: "account_is_person" } });
  });

  it("refuses a held name, one in its release hold, and one the chain does not keep reserved", async () => {
    const f = fakeMarks();
    const token = tokenFor("paypal", ADDRESS_A);
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, token)).toEqual({ ok: false, refusal: { reason: "not_reserved" } });
    f.release("paypal", f.height - 10 * DAY);
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, token)).toMatchObject({ ok: false, refusal: { reason: "in_hold" } });
    f.register("paypal", ADDRESS_B, "business");
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, token)).toEqual({ ok: false, refusal: { reason: "held" } });
    f.down = true;
    expect(await planKeepName(f.chain, ADMIN_ACCOUNT, token)).toEqual({ ok: false, refusal: { reason: "unreadable" } });
  });
});
