// The connection's states, driven by the fake wallet. Chain's deployments are replaced so that
// kalux_names_v1 is deployed on testnet; the connection reads chain's table and takes no other.
import { NETWORKS } from "@kalux/chain";
import { WalletDecryptPermission, WalletReadyState } from "@provablehq/aleo-wallet-standard";
import { describe, expect, it, vi } from "vitest";
import { createConnection, grantedPrograms } from "./connection";
import { createFakeShield, type FakeScript } from "./fake_wallet";
import type { ShieldPort } from "./port";
import { SHIELD_SITE_URL, isPhone, shieldRoute } from "./shield";
import { flush, virtualClock } from "./test_support";

vi.mock("../../chain/src/deployments", () => ({
  DEPLOYMENTS: { testnet: { kalux_names_v1: { edition: 1, sha256: "7095c8ac9def705edaff6f2f4a2b5a06acf419ab355970a1d4dc1eb54871e73c" } }, mainnet: {} },
}));

function setup(script: FakeScript = {}, extra: { phone?: boolean; phoneRelay?: boolean; decrypt?: "upon_request" | "auto" } = {}) {
  const fake = createFakeShield(script);
  const vc = virtualClock();
  const connection = createConnection(fake, { network: NETWORKS.testnet, clock: vc.clock, phone: extra.phone ?? false, lookForMs: 3_000, ...extra });
  const seen: string[] = [];
  connection.subscribe(() => seen.push(connection.getSnapshot().state.status));
  connection.start();
  return { fake, vc, connection, seen, state: () => connection.getSnapshot().state };
}

describe("finding Shield", () => {
  it("is looking at first, then missing with where to get Shield", async () => {
    const { vc, state, connection } = setup({ readyState: WalletReadyState.NOT_DETECTED });
    expect(state()).toEqual({ status: "looking" });
    expect(connection.getSnapshot().route).toBe("none");
    vc.fireNext();
    await flush();
    expect(state()).toEqual({ status: "missing", getShieldUrl: SHIELD_SITE_URL });
    expect(SHIELD_SITE_URL).toMatch(/^https:\/\//);
  });

  it("goes to ready when Shield appears, while looking or after missing", async () => {
    const a = setup({ readyState: WalletReadyState.NOT_DETECTED });
    a.fake.setReadyState(WalletReadyState.INSTALLED);
    expect(a.state()).toEqual({ status: "ready" });
    const b = setup({ readyState: WalletReadyState.NOT_DETECTED });
    b.vc.fireNext();
    await flush();
    b.fake.setReadyState(WalletReadyState.INSTALLED);
    expect(b.state()).toEqual({ status: "ready" });
    expect(b.connection.getSnapshot().route).toBe("injected");
  });

  it("is ready at once when Shield is already in the page", () => {
    expect(setup().state()).toEqual({ status: "ready" });
  });

  it("a connect with no Shield ends missing at once and never asks a wallet", async () => {
    const { fake, connection } = setup({ readyState: WalletReadyState.NOT_DETECTED });
    expect(await connection.connect()).toEqual({ status: "missing", getShieldUrl: SHIELD_SITE_URL });
    expect(fake.calls.connect).toEqual([]);
  });

  it("reaches the Shield phone app only on a phone with the relay on", () => {
    expect(shieldRoute(WalletReadyState.LOADABLE, true, true)).toBe("relay");
    expect(shieldRoute(WalletReadyState.LOADABLE, false, true)).toBe("none");
    expect(shieldRoute(WalletReadyState.LOADABLE, true, false)).toBe("none");
    expect(shieldRoute(WalletReadyState.INSTALLED, false, false)).toBe("injected");
    expect(isPhone("Mozilla/5.0 (Linux; Android 14)")).toBe(true);
    expect(isPhone("Mozilla/5.0 (X11; Linux x86_64)")).toBe(false);
    expect(isPhone(undefined)).toBe(false);
    const relay = setup({ readyState: WalletReadyState.LOADABLE }, { phone: true, phoneRelay: true });
    expect(relay.state()).toEqual({ status: "ready" });
    expect(relay.connection.getSnapshot().route).toBe("relay");
  });
});

describe("connecting", () => {
  it("goes connecting then connected, asking for this network, upon-request decryption and the deployed programs", async () => {
    const { fake, connection, seen, state } = setup();
    const end = await connection.connect();
    expect(end).toEqual({ status: "connected", address: fake.account!.address });
    expect(state()).toEqual(end);
    expect(seen).toContain("connecting");
    expect(fake.calls.connect).toEqual([{ network: "testnet", permission: WalletDecryptPermission.UponRequest, programs: ["credits.aleo", "kalux_names_v1.aleo"] }]);
  });

  it("asks for automatic decryption only when the app chose it", async () => {
    const { fake, connection } = setup({}, { decrypt: "auto" });
    await connection.connect();
    expect(fake.calls.connect[0]!.permission).toBe(WalletDecryptPermission.AutoDecrypt);
  });

  it("is refused when the person declines", async () => {
    const { connection } = setup({ connect: ["decline"] });
    expect(await connection.connect()).toEqual({ status: "refused" });
  });

  it("is connect_failed, with the wallet's short message, on another failure", async () => {
    const { connection } = setup({ connect: ["fail"] });
    expect(await connection.connect()).toEqual({ status: "connect_failed", message: "Connection failed" });
  });

  it("is connect_failed when Shield gives something that is not an address", async () => {
    const { fake, connection } = setup({ address: "not-an-address" });
    expect(await connection.connect()).toMatchObject({ status: "connect_failed" });
    expect(fake.calls.disconnect).toBe(1);
  });

  it("is connected on the network it asked for: the adapter reports the network the page asked for", async () => {
    const { fake, connection } = setup();
    expect(await connection.connect()).toEqual({ status: "connected", address: fake.account!.address });
    expect(String(fake.network)).toBe("testnet");
  });

  it("is wrong_network once Shield reports another network after the connect", async () => {
    const { fake, connection, state } = setup();
    await connection.connect();
    fake.moveNetwork("mainnet");
    expect(state()).toEqual({ status: "wrong_network", address: fake.account!.address, expected: "testnet", found: "mainnet" });
  });

  it("follows the wallet moving network and back", async () => {
    const { fake, connection, state } = setup();
    await connection.connect();
    fake.moveNetwork("mainnet");
    expect(state()).toMatchObject({ status: "wrong_network", found: "mainnet" });
    fake.moveNetwork("testnet");
    expect(state()).toMatchObject({ status: "connected" });
  });

  it("is dropped when the wallet disconnects the page, or the person picks another account", async () => {
    const a = setup();
    await a.connection.connect();
    a.fake.dropConnection();
    expect(a.state()).toEqual({ status: "dropped", cause: "disconnected" });
    const b = setup();
    await b.connection.connect();
    b.fake.changeAccount();
    expect(b.state()).toEqual({ status: "dropped", cause: "account_changed" });
    expect(await b.connection.connect()).toMatchObject({ status: "connected" });
  });

  it("keeps the first cause of a drop when a disconnect follows an account change", async () => {
    const { fake, connection, state } = setup();
    await connection.connect();
    fake.changeAccount();
    fake.dropConnection();
    expect(state()).toEqual({ status: "dropped", cause: "account_changed" });
  });

  it("goes back to ready when this page disconnects, not dropped", async () => {
    const { fake, connection } = setup();
    await connection.connect();
    expect(await connection.disconnect()).toEqual({ status: "ready" });
    expect(fake.calls.disconnect).toBe(1);
  });

  it("a second connect while one is in flight does not ask again", async () => {
    const { fake, connection } = setup();
    const first = connection.connect();
    await connection.connect();
    await first;
    expect(fake.calls.connect).toHaveLength(1);
  });

  it("never rejects, even when the wallet throws something odd", async () => {
    const fake = createFakeShield();
    const port = new Proxy(fake, { get: (t, p) => (p === "connect" ? () => Promise.reject("odd") : Reflect.get(t, p, t)) }) as ShieldPort;
    const c = createConnection(port, { network: NETWORKS.testnet, phone: false });
    c.start();
    expect(await c.connect()).toMatchObject({ status: "connect_failed" });
  });

  it("stops listening after stop", async () => {
    const { fake, connection, state } = setup();
    await connection.connect();
    connection.stop();
    fake.dropConnection();
    expect(state()).toMatchObject({ status: "connected" });
  });
});

describe("grantedPrograms", () => {
  it("is credits and every program chain's table lists as deployed on the network", () => {
    expect(grantedPrograms("testnet")).toEqual(["credits.aleo", "kalux_names_v1.aleo"]);
    expect(grantedPrograms(NETWORKS.mainnet)).toEqual(["credits.aleo"]);
    const c = createConnection(createFakeShield(), { network: NETWORKS.testnet, phone: false });
    expect(c.programs).toEqual(["credits.aleo", "kalux_names_v1.aleo"]);
  });

  it("ignores a table slipped into the options: the grant is chain's", async () => {
    const swapped = { kalux_names_v1: { name: "kalux_names_v1", present: true, id: "someone_elses_v9.aleo", edition: 1, sha256: "0".repeat(64) } };
    const fake = createFakeShield();
    const c = createConnection(fake, { network: NETWORKS.testnet, phone: false, table: swapped } as never);
    c.start();
    await c.connect();
    expect(fake.calls.connect[0]!.programs).toEqual(["credits.aleo", "kalux_names_v1.aleo"]);
  });
});
