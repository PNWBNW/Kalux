"use client";

// The React side: one provider the app mounts once, and useShield and useWrite for pages. Every write a page
// makes goes through useWrite, which calls sendWrite (send.ts), the one path.

import type { Explorer, ProgramName, ProgramTable } from "@kalux/chain";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { type Connection, type ConnectionSnapshot, type DecryptChoice, type ShieldState, createConnection } from "./connection";
import type { ShieldPort } from "./port";
import { type RecordsOptions, type RecordsResult, readRecords } from "./records";
import { type WriteOptions, type WriteRequest, type WriteResult, type WriteStage, sendWrite } from "./send";
import { type ShieldAdapterOptions, createShieldAdapter } from "./shield";
import { type SignResult, signMessage } from "./sign";

type ShieldContextValue = {
  readonly port: ShieldPort;
  readonly connection: Connection;
  readonly explorer: Explorer;
  readonly table: ProgramTable | undefined;
};

const ShieldContext = createContext<ShieldContextValue | null>(null);

export type ShieldProviderProps = ShieldAdapterOptions & {
  readonly children: ReactNode;
  /** The explorer client, on the network the app was built for (@kalux/chain pickNetwork). */
  readonly explorer: Explorer;
  /** A wallet to use instead of the real Shield adapter: the fake one in tests. */
  readonly port?: ShieldPort;
  readonly decrypt?: DecryptChoice;
  /** Connect when the page opens, if Shield is there. Shield still asks the person unless it already allows this site. */
  readonly autoConnect?: boolean;
  /** The program table; the network's table from @kalux/chain unless a test gives another. */
  readonly table?: ProgramTable;
};

/** Mount once, near the top of the app. Shield only. */
export function ShieldProvider(props: ShieldProviderProps) {
  const { children, explorer, port: given, decrypt, autoConnect = false, table, appName, appIconUrl, phoneRelay } = props;
  const [port] = useState<ShieldPort>(
    () =>
      given ??
      createShieldAdapter({
        ...(appName !== undefined ? { appName } : {}),
        ...(appIconUrl !== undefined ? { appIconUrl } : {}),
        ...(phoneRelay !== undefined ? { phoneRelay } : {}),
      }),
  );
  const [connection] = useState<Connection>(() =>
    createConnection(port, {
      network: explorer.network,
      ...(decrypt ? { decrypt } : {}),
      ...(phoneRelay !== undefined ? { phoneRelay } : {}),
      ...(table ? { table } : {}),
    }),
  );

  useEffect(() => {
    connection.start();
    return () => connection.stop();
  }, [connection]);

  const ready = useSyncExternalStore(connection.subscribe, () => connection.getSnapshot().state.status === "ready", () => false);
  const tried = useRef(false);
  useEffect(() => {
    if (!autoConnect || !ready || tried.current) return;
    tried.current = true;
    void connection.connect();
  }, [autoConnect, ready, connection]);

  const value = useMemo<ShieldContextValue>(() => ({ port, connection, explorer, table }), [port, connection, explorer, table]);
  return <ShieldContext.Provider value={value}>{children}</ShieldContext.Provider>;
}

function useShieldContext(): ShieldContextValue {
  const value = useContext(ShieldContext);
  if (!value) throw new Error("useShield and useWrite need ShieldProvider above them");
  return value;
}

export type UseShield = ConnectionSnapshot & {
  readonly connect: () => Promise<ShieldState>;
  readonly disconnect: () => Promise<ShieldState>;
  /** Signs a message with the connected account; Shield asks the person first. */
  readonly signMessage: (message: Uint8Array) => Promise<SignResult>;
  /** The connected account's records of one program, plaintexts included; never stored here. */
  readonly readRecords: (program: ProgramName, options?: RecordsOptions) => Promise<RecordsResult>;
};

const SERVER_SNAPSHOT: ConnectionSnapshot = { state: { status: "looking" }, route: "none" };

/** The connection's state and what can be done with it. */
export function useShield(): UseShield {
  const { port, connection, explorer, table } = useShieldContext();
  const snapshot = useSyncExternalStore(connection.subscribe, connection.getSnapshot, () => SERVER_SNAPSHOT);
  const sign = useCallback((message: Uint8Array) => signMessage(port, explorer.network, message), [port, explorer]);
  const records = useCallback(
    (program: ProgramName, options: RecordsOptions = {}) => readRecords(port, explorer.network, program, { ...(table ? { table } : {}), ...options }),
    [port, explorer, table],
  );
  return { ...snapshot, connect: connection.connect, disconnect: connection.disconnect, signMessage: sign, readRecords: records };
}

export type UseWrite = {
  /** Sends one write through the one path; a second while one is in flight is refused as "busy". */
  readonly send: (request: WriteRequest, options?: Omit<WriteOptions, "signal" | "onStage">) => Promise<WriteResult>;
  /** Stops waiting: before the wallet is asked nothing is sent; after, the transaction may still land. */
  readonly cancel: () => void;
  readonly stage: WriteStage | "idle";
  readonly result: WriteResult | null;
};

/** One write at a time, with its stage and result for the page to show. */
export function useWrite(): UseWrite {
  const { port, explorer, table } = useShieldContext();
  const [stage, setStage] = useState<WriteStage | "idle">("idle");
  const [result, setResult] = useState<WriteResult | null>(null);
  const running = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      running.current?.abort();
    };
  }, []);

  const send = useCallback(
    async (request: WriteRequest, options: Omit<WriteOptions, "signal" | "onStage"> = {}): Promise<WriteResult> => {
      if (running.current) return { outcome: "refused", reason: "busy" };
      const controller = new AbortController();
      running.current = controller;
      setResult(null);
      try {
        const done = await sendWrite({ port, explorer, ...(table ? { table } : {}) }, request, {
          ...options,
          signal: controller.signal,
          onStage: (s) => {
            if (mounted.current) setStage(s);
          },
        });
        if (mounted.current) setResult(done);
        return done;
      } finally {
        running.current = null;
        if (mounted.current) setStage("idle");
      }
    },
    [port, explorer, table],
  );
  const cancel = useCallback(() => running.current?.abort(), []);
  return { send, cancel, stage, result };
}
