"use client";

// The one way a page shows a name it read from the chain. The name is shown only when the app
// would have taken it at setup, or when it is held by the account the admin kept it for
// (../../account/chain_names.ts). Otherwise the account is shown in its place, with one plain line.
// Every view that shows a chain name goes through here; names.test.tsx walks them.

import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { ChainContext } from "@kalux/chain";
import { type ShownName, checkChainName, exemptionKnown, refusalOf, shownName } from "../../account/chain_names";
import { useAccountIfAny } from "../app/session";
import { CHAIN_NAME } from "./copy";

/**
 * What to show for `name` beside `account`, from what is known now; when the name is refused and
 * whether it is exempt has not been read, it is read once (from `chain`, or the open account's) and
 * the answer replaces this one.
 */
export function useShownName(name: string, account: string | null, chain?: ChainContext | null): ShownName {
  const fallback = useAccountIfAny()?.chain ?? null;
  const from = chain ?? fallback;
  const [, setRead] = useState(0);
  const needsRead = account !== null && refusalOf(name) !== null && !exemptionKnown(name, account);
  useEffect(() => {
    if (!needsRead || from === null || account === null) return;
    const stop = new AbortController();
    void checkChainName(from, name, account, { signal: stop.signal }).then(() => {
      if (!stop.signal.aborted) setRead((n) => n + 1);
    });
    return () => stop.abort();
  }, [needsRead, from, name, account]);
  return shownName(name, account);
}

/** The text that stands for a name in words around it ("Answer from …"): the name, or the account. */
export function shownText(shown: ShownName): string {
  return shown.kind === "name" ? shown.name : (shown.account ?? CHAIN_NAME.noAccount);
}

/** The plain line under a refused name's place, or nothing. */
export function RefusedLine({ shown, className = "" }: { shown: ShownName; className?: string }) {
  if (shown.kind === "name") return null;
  return (
    <span data-chain-name="refused" className={`mt-1 flex items-start gap-1.5 text-step--1 font-medium text-warning ${className}`}>
      <TriangleAlert aria-hidden="true" size={14} strokeWidth={1.75} className="mt-1 shrink-0" />
      <span className="text-text">{CHAIN_NAME.line}</span>
    </span>
  );
}

/** The name itself, or the account in its place: inline, no line. */
export function NameText({ shown }: { shown: ShownName }) {
  if (shown.kind === "name") return <bdi data-chain-name={shown.trust}>{shown.name}</bdi>;
  if (shown.account === null) return <span data-chain-name="account">{CHAIN_NAME.noAccount}</span>;
  return (
    <span data-chain-name="account" aria-label={`${CHAIN_NAME.accountLabel} ${shown.account}`} className="font-mono text-step--1 font-normal break-all">
      {shown.account}
    </span>
  );
}

/**
 * A name read from the chain, as a page shows it: the name, or the account with the plain line
 * below it. `chain` is what an exemption is read from; the open account's when left out.
 */
export function ChainName({ name, account, chain }: { name: string; account: string | null; chain?: ChainContext | null }) {
  const shown = useShownName(name, account, chain);
  return (
    <>
      <NameText shown={shown} />
      <RefusedLine shown={shown} />
    </>
  );
}
