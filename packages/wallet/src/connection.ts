// The connection to Shield as a small store the app reads (provider.tsx wraps it for React).
//
// States:
//   looking          Shield has not been found yet; the extension can take a moment to appear.
//   missing          Shield is not in this page and cannot be paired with (`getShieldUrl` says where to get it).
//   ready            Shield is there and not connected.
//   connecting       Shield was asked to connect and has not answered yet.
//   connected        Shield accepted a connect for this app's network; `address` is the account's
//                    public address. The adapter reports the network the page asked for, so a
//                    later change in Shield shows as wrong_network.
//   refused          The person declined the connection in Shield.
//   connect_failed   The connection failed for another reason (`message` is the wallet's, shortened).
//   wrong_network    Connected, then Shield reported another network. Nothing is sent.
//   dropped          Connected, then the wallet ended it: Shield disconnected the page, or the
//                    person chose another account in Shield (`cause`). They connect again.
//
// The address is public data and the only thing kept from the wallet, in memory only. Nothing is
// stored: no localStorage, no IndexedDB, no cookie.

import { type Clock, type Network, type NetworkName, isAddress, programTable, systemClock } from "@kalux/chain";
import { WalletDecryptPermission } from "@provablehq/aleo-wallet-standard";
import { type ShieldPort, addressOf, onNetwork, walletNetworkOf } from "./port";
import { SHIELD_SITE_URL, type ShieldRoute, isPhone, shieldRoute } from "./shield";
import { isCancelledConnect, shortMessage, walletRefusal } from "./wallet_errors";

export type ShieldState =
  | { readonly status: "looking" }
  | { readonly status: "missing"; readonly getShieldUrl: string }
  | { readonly status: "ready" }
  | { readonly status: "connecting" }
  | { readonly status: "connected"; readonly address: string }
  | { readonly status: "refused" }
  | { readonly status: "connect_failed"; readonly message: string }
  | { readonly status: "wrong_network"; readonly address: string; readonly expected: string; readonly found: string }
  | { readonly status: "dropped"; readonly cause: "disconnected" | "account_changed" };

export type ShieldStatus = ShieldState["status"];

export type ConnectionSnapshot = { readonly state: ShieldState; readonly route: ShieldRoute };

/**
 * What Shield may let the page do with records. "upon_request": Shield asks the person each
 * time the page reads record plaintexts. "auto": Shield answers such reads without asking.
 */
export type DecryptChoice = "upon_request" | "auto";

export type ConnectionOptions = {
  readonly network: Network;
  readonly decrypt?: DecryptChoice;
  /** Whether the page runs on a phone; read from the browser unless given. */
  readonly phone?: boolean;
  /** Whether the relay to the Shield phone app is on (shield.ts). Must match the adapter's setting. */
  readonly phoneRelay?: boolean;
  /** How long "looking" lasts before "missing", in milliseconds. */
  readonly lookForMs?: number;
  readonly clock?: Clock;
};

export type Connection = {
  getSnapshot(): ConnectionSnapshot;
  subscribe(listener: () => void): () => void;
  /** Starts listening to the wallet. Safe to call again after stop. */
  start(): void;
  stop(): void;
  /** Asks Shield to connect. Resolves with the state it ends in; never rejects. */
  connect(): Promise<ShieldState>;
  /** Ends the connection from this page. Never rejects. */
  disconnect(): Promise<ShieldState>;
  /** The programs Shield is asked to allow at connect. */
  readonly programs: readonly string[];
};

export const DEFAULT_LOOK_FOR_MS = 3_000;

/** Aleo's own credits program, which pays every fee; asked for beside this app's programs. */
const CREDITS_PROGRAM = "credits.aleo";

/**
 * The programs Shield is asked to allow: credits and every one of this app's programs deployed on
 * the network by @kalux/chain's table, in the table's order (a program after the programs it
 * imports). Shield refuses a call to a program it was not asked for at connect.
 */
export function grantedPrograms(network: Network | NetworkName): readonly string[] {
  const ids = Object.values(programTable(network)).flatMap((entry) => (entry.present ? [entry.id] : []));
  return Object.freeze([CREDITS_PROGRAM, ...ids]);
}

const PERMISSION: Readonly<Record<DecryptChoice, WalletDecryptPermission>> = {
  upon_request: WalletDecryptPermission.UponRequest,
  auto: WalletDecryptPermission.AutoDecrypt,
};

export function createConnection(port: ShieldPort, options: ConnectionOptions): Connection {
  const { network } = options;
  const clock = options.clock ?? systemClock;
  const phone = options.phone ?? isPhone();
  const phoneRelay = options.phoneRelay ?? false;
  const lookForMs = Math.max(0, options.lookForMs ?? DEFAULT_LOOK_FOR_MS);
  const permission = PERMISSION[options.decrypt ?? "upon_request"] ?? WalletDecryptPermission.UponRequest;
  const programs = grantedPrograms(network);

  const listeners = new Set<() => void>();
  let lookedEnough = false;
  let lookTimer: AbortController | null = null;
  let started = false;
  let generation = 0;
  let disconnecting = false;

  const route = (): ShieldRoute => shieldRoute(port.readyState, phone, phoneRelay);

  /** The state the wallet itself shows when nothing is in flight. */
  const resting = (): ShieldState => {
    const address = addressOf(port);
    if (address !== null) {
      return onNetwork(port, network) ? { status: "connected", address } : { status: "wrong_network", address, expected: network.walletNetwork, found: String(port.network) };
    }
    if (route() === "none") return lookedEnough ? { status: "missing", getShieldUrl: SHIELD_SITE_URL } : { status: "looking" };
    return { status: "ready" };
  };

  let snapshot: ConnectionSnapshot = { state: resting(), route: route() };

  const set = (state: ShieldState) => {
    snapshot = { state, route: route() };
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // one listener's fault does not stop the others
      }
    }
  };
  const status = () => snapshot.state.status;
  const isLive = () => status() === "connected" || status() === "wrong_network";

  const onReadyState = () => {
    if (status() === "looking" || status() === "missing" || status() === "ready") set(resting());
    else set(snapshot.state); // the route may have changed
  };
  const onConnect = () => {
    if (status() !== "connecting") set(resting());
  };
  const onDisconnect = () => {
    // A drop already says why (an account change is followed by a disconnect); keep the first cause.
    if (disconnecting || status() === "connecting" || status() === "dropped") return;
    if (isLive()) set({ status: "dropped", cause: "disconnected" });
    else set(resting());
  };
  const onAccountChange = () => {
    if (isLive()) set({ status: "dropped", cause: "account_changed" });
  };
  const onNetworkChange = () => {
    if (isLive()) set(resting());
  };

  const startLooking = () => {
    if (lookedEnough || lookTimer) return;
    const timer = new AbortController();
    lookTimer = timer;
    void clock.sleep(lookForMs, timer.signal).then(() => {
      if (timer.signal.aborted) return;
      lookTimer = null;
      lookedEnough = true;
      if (status() === "looking") set(resting());
    });
  };

  return {
    programs,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      port.on("readyStateChange", onReadyState);
      port.on("connect", onConnect);
      port.on("disconnect", onDisconnect);
      port.on("accountChange", onAccountChange);
      port.on("networkChange", onNetworkChange);
      if (status() !== "connecting") set(resting());
      if (status() === "looking") startLooking();
    },
    stop() {
      if (!started) return;
      started = false;
      port.off("readyStateChange", onReadyState);
      port.off("connect", onConnect);
      port.off("disconnect", onDisconnect);
      port.off("accountChange", onAccountChange);
      port.off("networkChange", onNetworkChange);
      lookTimer?.abort();
      lookTimer = null;
    },
    async connect() {
      if (status() === "connecting") return snapshot.state;
      if (route() === "none") {
        lookedEnough = true;
        set(resting());
        return snapshot.state;
      }
      const mine = ++generation;
      set({ status: "connecting" });
      try {
        const account = await port.connect(walletNetworkOf(network), permission, [...programs]);
        if (mine !== generation) return snapshot.state;
        if (!isAddress(account?.address)) {
          await port.disconnect().catch(() => undefined);
          set({ status: "connect_failed", message: "Shield did not give a valid address" });
          return snapshot.state;
        }
        set(resting());
      } catch (error) {
        if (mine !== generation) return snapshot.state;
        if (isCancelledConnect(error)) set(resting());
        else if (walletRefusal(error) === "declined") set({ status: "refused" });
        else set({ status: "connect_failed", message: shortMessage(error) });
      }
      return snapshot.state;
    },
    async disconnect() {
      generation++;
      disconnecting = true;
      try {
        await port.disconnect();
      } catch {
        // the wallet may already be gone; the state below says what is left
      } finally {
        disconnecting = false;
      }
      set(resting());
      return snapshot.state;
    },
  };
}
