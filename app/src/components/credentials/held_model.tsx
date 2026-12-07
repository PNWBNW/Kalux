"use client";

// What the worker's credentials pages read (slice C5), as one value in React context: the list,
// one kept credential, its presentation, and the reader's check. The live provider builds it from
// the open account (its vault and chain's bindings); the sample fixture (sample_held.tsx, imported
// only by pages added for screenshots, never by a route) builds it from fixed data. None of it
// writes, signs or sends anything.

import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { AccountKind, ReaderContext } from "@kalux/core";
import { type Held, type HeldRow, type Shown, heldCredential, knownNames, readHeld, showHeld } from "../../credentials/held";
import { type ReaderOutcome, checkPresentation, monthOf, readerOpen } from "../../credentials/reader";
import { credentialsOpen } from "../../credentials/service";
import { useAccount } from "../app/session";
import { useCredentialsDeps } from "./model";

export type HeldModel = {
  /** True only in the sample fixture: every page then carries the Sample label. */
  readonly sample: boolean;
  /** The credentials, names and letters programs are all in this network's table: credentials can be kept. */
  readonly open: boolean;
  readonly kind: AccountKind | null;
  read(): Promise<Held | { ok: false; reason: string }>;
  credential(ref: string): Promise<{ ok: true; row: Omit<HeldRow, "status"> } | { ok: false; reason: "no_credential" | "damaged" }>;
  show(ref: string, chosen: readonly number[], bind: boolean): Promise<Shown>;
  /** The reader's check of pasted text, or of the Show page's own text: as a copy or a file is read. */
  check(text: string): Promise<ReaderOutcome>;
};

const Context = createContext<HeldModel | null>(null);

export const HeldModelProvider = Context.Provider;

export function useHeld(): HeldModel {
  const value = useContext(Context);
  if (!value) throw new Error("useHeld needs a held provider above it");
  return value;
}

/** The live model: the open account's vault and chain's bindings. Reads only. */
export function LiveHeld({ children }: { children: ReactNode }) {
  const account = useAccount();
  const { deps } = useCredentialsDeps();
  const chain = account.chain;
  const [known, setKnown] = useState<readonly string[]>([]);

  useEffect(() => {
    if (!deps) return;
    let stop = false;
    void knownNames(deps)
      .then((names) => {
        if (!stop) setKnown(names);
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [deps]);

  const check = useCallback(
    async (text: string): Promise<ReaderOutcome> => {
      const context: ReaderContext = { where: "pasted", sender: null, today: monthOf(Date.now()), known };
      try {
        return await checkPresentation(chain, text, context);
      } catch {
        return { state: "unknown", reason: readerOpen(chain) ? "unreadable" : "not_live" };
      }
    },
    [chain, known],
  );

  const model: HeldModel = useMemo(
    () => ({
      sample: false,
      open: credentialsOpen(chain),
      kind: account.state?.profile.accountKind ?? null,
      read: async () => {
        if (!deps) return { ok: false, reason: "damaged" };
        try {
          return await readHeld(deps);
        } catch {
          return { ok: false, reason: "damaged" };
        }
      },
      credential: async (ref) => {
        if (!deps) return { ok: false, reason: "damaged" };
        try {
          return await heldCredential(deps, ref);
        } catch {
          return { ok: false, reason: "damaged" };
        }
      },
      show: async (ref, chosen, bind) => {
        if (!deps) return { ok: false, reason: "damaged" };
        try {
          return await showHeld(deps, ref, chosen, bind);
        } catch {
          return { ok: false, reason: "damaged" };
        }
      },
      check,
    }),
    [chain, account.state, deps, check],
  );

  return <HeldModelProvider value={model}>{children}</HeldModelProvider>;
}
