"use client";

// The one way a page shows a business mark: <MarkPanel name={…} account={…} />, where `name` is the
// business name the page shows and `account` the account it shows beside it (a posting's or
// listing's poster, the account that sent an answer, the other side of a conversation, a card's
// holder). The mark shows only when chain's `markStanding` says shown for that account.
//
// Nothing is read and nothing drawn in a build whose table has no marks program (every real build
// until it is deployed): no guess, no "no mark". Otherwise the mark rule (MarkBody.tsx) loads,
// reads, and draws the label, "could not check", or nothing. A read is stopped when the page
// leaves or the name or account changes, and a stopped read never draws.

import { useEffect, useState } from "react";
import type { ComponentType } from "react";
import { MARK_COULD_NOT_CHECK } from "@kalux/core";
import { shownName } from "../../account/chain_names";
import { marksLive, namesLive } from "../../marks/live";
import type { MarkBody as MarkBodyType, MarkState, MarkVariant } from "./MarkBody";
import { SAMPLE_BUILD, useMarkChain } from "./source";

type Loaded = { readonly key: string; readonly Body: ComponentType<Parameters<typeof MarkBodyType>[0]>; readonly state: MarkState } | { readonly key: string; readonly Body: null };

export function MarkPanel({ name, account, variant = "full" }: { name: string; account: string | null; variant?: MarkVariant }) {
  const chain = useMarkChain();
  const live = variant === "profile" ? namesLive(chain) : marksLive(chain);
  const key = `${variant} ${name} ${account ?? ""}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!live || chain === null || account === null) return;
    const stop = new AbortController();
    import("./MarkBody")
      .then(async (m) => {
        const state = await m.readMarkState(chain, name, account, variant, stop.signal);
        if (stop.signal.aborted || state === "aborted") return;
        setLoaded({ key, Body: m.MarkBody, state });
      })
      .catch(() => {
        // The mark rule could not be loaded: the page cannot check, and says so.
        if (!stop.signal.aborted) setLoaded({ key, Body: null });
      });
    return () => stop.abort();
  }, [live, chain, name, account, variant, key]);
  if (!live || account === null || loaded === null || loaded.key !== key) return null;
  // Beside a name the page shows as the account in its place, nothing (readMarkState decides it
  // first; this holds when what this tab knows about the name changed since).
  if (shownName(name, account).kind !== "name") return null;
  if (loaded.Body === null) return <p className="mt-1 text-step--1 text-muted">{MARK_COULD_NOT_CHECK}</p>;
  const { Body } = loaded;
  return <Body state={loaded.state} name={name} account={account} variant={variant} sample={SAMPLE_BUILD} />;
}
