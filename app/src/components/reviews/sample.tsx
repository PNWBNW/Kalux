"use client";

// SAMPLE-FIXTURE-OFFERS. A fixture for screenshots only: sample job offers on the messages sample's
// conversations, every state the pages draw, kept in memory. Imported by no route of the app (a
// test checks it); a screenshot run adds its own page that uses SampleOffersRoute, then removes it.
//
//   ?side=business   the business's side (offers sent); otherwise a customer's (offers received)
//   ?programs=absent the programs as they are on the real build today

import type { AccountKind, Jobs, LocalId, OfferedJob, ReceivedJob } from "@kalux/core";
import { acceptByFor } from "@kalux/core";
import { type ReactNode, Suspense, useEffect, useState } from "react";
import type { OfferSend, Sends } from "../../reviews/kept";
import type { FoundOffer } from "../../reviews/service";
import { AppShell } from "../app/AppShell";
import { ThreadView } from "../messages/MessagesPages";
import { SampleMessages, buildBook } from "../messages/sample";
import { type OffersModel, OffersModelProvider, type Party } from "./model";
import { OffersPage } from "./OfferPanel";

const HEIGHT = 2_000_000;
const ACCEPT_BY = acceptByFor(HEIGHT - 2 * 28_800, 14) ?? 28_800 * 70;
const PASSED = acceptByFor(HEIGHT - 20 * 28_800, 7) ?? 28_800 * 69;
const B64 = (n: number, fill: number) => btoa(String.fromCharCode(...new Array(n).fill(fill))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const lid = (n: number) => n.toString(16).padStart(32, "0") as LocalId;
const ADDRESS = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";

function parties(): Party[] {
  const book = buildBook();
  return [...book.conversations.values()].map((c) => ({ name: c.them.name, account: c.them.address, id: c.id }));
}

/** The connected conversation of the messages sample with a business: the one the offers sit in. */
function firstConnected(): LocalId {
  const book = buildBook();
  const c = [...book.conversations.values()].find((x) => x.hello.status === "connected");
  return c ? c.id : lid(1);
}

function store(conversationId: LocalId): { jobs: Jobs; sends: Sends } {
  const offered = (ref: number, days: 7 | 14 | 30, extra: Partial<OfferedJob> = {}): OfferedJob => ({
    ref: lid(900 + ref),
    conversationId,
    customer: ADDRESS,
    nonce: B64(31, ref),
    about: B64(32, ref),
    days,
    acceptBy: ACCEPT_BY,
    job: null,
    accepted: false,
    at: 1_800_000_000_000,
    ...extra,
  });
  const failed: OfferSend = { ref: lid(902), status: "failed", problem: "declined", mayHaveLanded: false, lastTry: null, txIds: [] };
  const unsure: OfferSend = { ref: lid(903), status: "failed", problem: "uncertain", mayHaveLanded: true, lastTry: { at: 1_800_000_000_000, transactionId: null }, txIds: [] };
  const received: ReceivedJob = { job: "1234567890123456789", conversationId, business: ADDRESS, about: B64(32, 7), acceptBy: PASSED, stage: "accepted", at: 1_800_000_000_000 };
  return {
    jobs: { v: 1, offered: [offered(1, 14, { job: "987654321", accepted: true }), offered(2, 7), offered(3, 30)], received: [received] },
    sends: { v: 1, offers: [failed, unsure], accepts: [] },
  };
}

function found(conversationId: LocalId, other: LocalId): FoundOffer[] {
  const f = (n: number, state: FoundOffer["state"], acceptBy: number, at = conversationId): FoundOffer => ({ offerId: String(5000 + n), conversationId: at, account: ADDRESS, acceptBy, about: B64(32, n), state, record: null });
  return [f(1, "open", ACCEPT_BY), f(2, "past_accept_by", PASSED, other), f(3, "not_this_business", ACCEPT_BY, other)];
}

/** The offers model on fixed data. Every action answers that this is a sample, and nothing is sent. */
export function SampleOffers({ children }: { children: ReactNode }) {
  const [kind, setKind] = useState<AccountKind>("person");
  const [absent, setAbsent] = useState(false);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("side") === "business") setKind("business");
    setAbsent(query.get("programs") === "absent");
  }, []);
  const id = firstConnected();
  const all = parties();
  const other = all.find((p) => p.id !== id)?.id ?? id;
  const no = async () => ({ ok: false, line: "Sample: nothing was sent." });
  const model: OffersModel = {
    sample: true,
    live: !absent,
    kind,
    connected: !absent,
    otherWallet: false,
    stage: "idle",
    store: store(id),
    problem: null,
    height: HEIGHT,
    found: { busy: false, offers: found(id, other), ignored: 1, line: null },
    checking: false,
    parties: all,
    send: no,
    retry: no,
    giveUp: no,
    checkSent: no,
    find: async () => {},
    accept: no,
    giveUpAccept: no,
  };
  return <OffersModelProvider value={model}>{children}</OffersModelProvider>;
}

/** The two views on the sample, as a screenshot run's own pages use them. */
export function SampleOffersRoute({ view }: { view: "page" | "thread" }) {
  return (
    <SampleMessages>
      <SampleOffers>
        <AppShell place="inside">
          {view === "page" ? (
            <OffersPage />
          ) : (
            <Suspense fallback={null}>
              <ThreadView id={firstConnected()} />
            </Suspense>
          )}
        </AppShell>
      </SampleOffers>
    </SampleMessages>
  );
}
