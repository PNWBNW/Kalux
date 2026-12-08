"use client";

// The job offer panel in a conversation, and the "Job offers" page. A business sends an offer from
// a connected conversation, with the warning that accepting lets the account review it for 365 days of 28,800 blocks
// and the line that this app never moves the job's money; a customer checks for offers, sees each
// one's checks, and accepts an open one. Every action goes through the offers model (model.tsx).

import { BriefcaseBusiness, RefreshCw } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import { type Conversation, DEFAULT_OFFER_DAYS, type LocalId, OFFER_DAYS, type OfferDays, type OfferedJob } from "@kalux/core";
import type { OfferSend } from "../../reviews/kept";
import { ACCEPT_WINDOW_BLOCKS, type FoundOffer, beforeBound } from "../../reviews/service";
import { EmptyState } from "../app/EmptyState";
import { Banner, RadioGroup } from "../app/Field";
import { useAccountIfAny } from "../app/session";
import { threadHref } from "../messages/copy";
import { ChainName } from "../names/ChainName";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { CheckList } from "../ui/CheckList";
import { SampleTag, StateTag, StatusTag } from "../ui/Tag";
import { OFFERS, OFFERS_PATHS, outcomeLine, stateLine } from "./copy";
import { useUntil } from "../when/When";
import { REVIEWS, REVIEWS_PATHS } from "./review_copy";
import { type ActResult, LiveOffers, type OffersModel, useOffers, useOffersIfAny } from "./model";

/**
 * The panel a conversation page draws. With an offers model above (the sample, or a page that has
 * one), it uses it; on the open account it makes the live one; with neither (the messages sample,
 * no account) it draws nothing.
 */
export function JobOfferPanel({ conversation }: { conversation: Conversation }) {
  const model = useOffersIfAny();
  const account = useAccountIfAny();
  if (model) return <Panel conversation={conversation} model={model} />;
  if (!account?.session) return null;
  return (
    <LiveOffers>
      <PanelInContext conversation={conversation} />
    </LiveOffers>
  );
}

function PanelInContext({ conversation }: { conversation: Conversation }) {
  return <Panel conversation={conversation} model={useOffers()} />;
}

function Line({ result }: { result: ActResult | null }) {
  if (!result) return null;
  return (
    <p role={result.ok ? "status" : "alert"} className={`mt-3 max-w-text text-step--1 font-medium ${result.ok ? "text-text" : "text-danger"}`}>
      {result.line}
    </p>
  );
}

function Tags({ model }: { model: OffersModel }) {
  return (
    <>
      {model.sample ? <SampleTag label={OFFERS.sample} /> : null}
      {!model.live ? <StateTag label={OFFERS.beingBuilt} /> : null}
    </>
  );
}

function WalletLine({ model }: { model: OffersModel }) {
  if (!model.live) return <p className="mt-3 max-w-text text-step--1 text-muted">{OFFERS.notLive}</p>;
  if (model.otherWallet) return <p className="mt-3 max-w-text text-step--1 text-muted">{OFFERS.wallet.other}</p>;
  if (!model.connected) return <p className="mt-3 max-w-text text-step--1 text-muted">{OFFERS.wallet.none}</p>;
  return null;
}

function Panel({ conversation, model }: { conversation: Conversation; model: OffersModel }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-6">
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <BriefcaseBusiness aria-hidden="true" size={20} strokeWidth={1.75} className="text-primary" />
          <h2 id={titleId} className="text-step-1 font-bold">
            {OFFERS.panel.title}
          </h2>
          <Tags model={model} />
          <Link href={OFFERS_PATHS.home} className="ml-auto inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline">
            {OFFERS.panel.all}
          </Link>
        </div>
        {model.problem ? (
          <Banner kind="error" className="mt-3">
            {OFFERS.refusal.damaged}
          </Banner>
        ) : null}
        {model.kind === "business" ? <BusinessSide conversation={conversation} model={model} /> : <CustomerSide conversation={conversation} model={model} />}
      </Card>
    </section>
  );
}

// ---- The business -------------------------------------------------------------------------------

/** Where one of the business's offers stands, from what it keeps. */
export function sentState(o: OfferedJob, send: OfferSend | null): keyof typeof OFFERS.sent.states {
  if (o.accepted) return "accepted";
  if (!send) return "sent";
  if (send.status === "given_up") return "given_up";
  if (send.status === "asking") return "asking";
  return send.mayHaveLanded ? "uncertain" : "failed";
}

function SentRow({ o, model }: { o: OfferedJob; model: OffersModel }) {
  const [result, setResult] = useState<ActResult | null>(null);
  const send = model.store?.sends.offers.find((s) => s.ref === o.ref) ?? null;
  const state = sentState(o, send);
  const busy = model.stage !== "idle";
  // Three cases: time left while this app still accepts (until ACCEPT_WINDOW_BLOCKS before the
  // deadline); the last stretch, when an acceptance already sent (or one from another app) can
  // still land; and after the deadline, when none can.
  const until = useUntil(model.height === null ? 0 : Math.max(0, o.acceptBy - ACCEPT_WINDOW_BLOCKS - model.height));
  const left =
    model.height === null
      ? null
      : beforeBound(model.height, o.acceptBy)
        ? OFFERS.sent.deadline(until)
        : model.height <= o.acceptBy
          ? OFFERS.sent.closing
          : OFFERS.sent.deadlinePassed;
  return (
    <li className="rounded-md border border-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        {state === "accepted" || state === "sent" ? <StatusTag label={OFFERS.sent.states[state]} /> : <span className="font-semibold">{OFFERS.sent.states[state]}</span>}
        <span className="text-step--1 text-muted">{OFFERS.send.days[o.days]}</span>
        {left && state !== "accepted" ? <span className="text-step--1 text-muted">{left}</span> : null}
      </div>
      {send?.problem && state === "failed" ? <p className="mt-2 max-w-text text-step--1">{OFFERS.outcome[send.problem]}</p> : null}
      {state === "uncertain" ? <p className="mt-2 max-w-text text-step--1">{OFFERS.outcome.uncertain}</p> : null}
      {state === "failed" || state === "uncertain" ? (
        <div className="mt-3 flex flex-wrap gap-3">
          <Button variant="secondary" disabled={busy} onClick={async () => setResult(await model.retry(o.ref))}>
            <RefreshCw aria-hidden="true" size={18} strokeWidth={1.75} />
            {OFFERS.sent.retry}
          </Button>
          <Button variant="quiet" disabled={busy} onClick={async () => setResult(await model.giveUp(o.ref))}>
            {OFFERS.sent.giveUp}
          </Button>
        </div>
      ) : null}
      <Line result={result} />
    </li>
  );
}

function BusinessSide({ conversation: c, model }: { conversation: Conversation; model: OffersModel }) {
  const [days, setDays] = useState<OfferDays>(DEFAULT_OFFER_DAYS);
  const [result, setResult] = useState<ActResult | null>(null);
  const [checked, setChecked] = useState<ActResult | null>(null);
  const name = useId();
  const mine = (model.store?.jobs.offered ?? []).filter((o) => o.conversationId === c.id);
  const connected = c.hello.status === "connected";
  const busy = model.stage !== "idle";
  const canSend = model.live && model.connected && connected && !busy;

  return (
    <div>
      {mine.length > 0 ? (
        <div className="mt-4">
          <h3 className="font-semibold">{OFFERS.sent.title}</h3>
          <ul className="mt-2 grid gap-3">
            {mine.map((o) => (
              <SentRow key={o.ref} o={o} model={model} />
            ))}
          </ul>
          {mine.some((o) => !o.accepted) ? (
            <div className="mt-3">
              <Button variant="secondary" disabled={!model.live || !model.connected || model.checking} onClick={async () => setChecked(await model.checkSent())}>
                {OFFERS.sent.check}
              </Button>
              <p className="mt-1 text-step--1 text-muted">{OFFERS.sent.checkLine}</p>
              <Line result={checked} />
            </div>
          ) : null}
        </div>
      ) : null}

      {!connected ? (
        <p className="mt-4 max-w-text text-muted">{OFFERS.panel.notConnected}</p>
      ) : (
        <form
          className="mt-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!canSend) return;
            setResult(null);
            setResult(await model.send(c.id, days));
          }}
        >
          <p className="max-w-text">{OFFERS.send.lead}</p>
          <Banner kind="warning" className="mt-3" title={OFFERS.send.warning} />
          <p className="mt-3 max-w-text font-medium">{OFFERS.money}</p>
          <div className="mt-4 max-w-md">
            <RadioGroup<string>
              name={`${name}-days`}
              legend={OFFERS.send.daysLegend}
              options={OFFER_DAYS.map((d) => ({ value: String(d), label: OFFERS.send.days[d] }))}
              value={String(days)}
              onChange={(v) => setDays(Number(v) as OfferDays)}
            />
            <p className="mt-2 text-step--1 text-muted">{OFFERS.send.daysLine}</p>
          </div>
          <h3 className="mt-4 font-semibold">{OFFERS.send.whatTitle}</h3>
          <CheckList items={OFFERS.send.what} className="mt-2 text-step--1" />
          <WalletLine model={model} />
          <div className="mt-4">
            <Button type="submit" disabled={!canSend}>
              {busy ? OFFERS.send.sending : OFFERS.send.button}
            </Button>
          </div>
          {!model.live ? <p className="mt-2 text-step--1 text-muted">{OFFERS.notLiveSend}</p> : null}
          <Line result={result} />
        </form>
      )}
    </div>
  );
}

// ---- The customer -------------------------------------------------------------------------------

function OfferRow({ offer, model }: { offer: FoundOffer; model: OffersModel }) {
  const [result, setResult] = useState<ActResult | null>(null);
  const busy = model.stage !== "idle";
  const line = stateLine(offer.state);
  const until = useUntil(model.height === null ? 0 : Math.max(0, offer.acceptBy - ACCEPT_WINDOW_BLOCKS - model.height));
  const left = model.height !== null && beforeBound(model.height, offer.acceptBy) ? OFFERS.accept.deadline(until) : null;
  const kept = model.store?.sends.accepts.find((a) => a.offerId === offer.offerId) ?? null;
  return (
    <li className="rounded-md border border-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        {offer.state === "open" || offer.state === "accepted" ? <StatusTag label={OFFERS.accept.states[offer.state]} /> : <span className="font-semibold">{OFFERS.accept.states[offer.state]}</span>}
        {left && offer.state === "open" ? <span className="text-step--1 text-muted">{left}</span> : null}
      </div>
      {offer.state === "open" ? (
        <>
          <p className="mt-2 max-w-text">{OFFERS.accept.text}</p>
          <p className="mt-2 max-w-text text-step--1 font-medium">{OFFERS.money}</p>
          <h3 className="mt-3 font-semibold">{OFFERS.accept.whatTitle}</h3>
          <CheckList items={OFFERS.accept.what} className="mt-2 text-step--1" />
          <div className="mt-3">
            <Button disabled={busy || !model.live || !model.connected} onClick={async () => setResult(await model.accept(offer.offerId))}>
              {busy ? OFFERS.accept.accepting : OFFERS.accept.button}
            </Button>
          </div>
        </>
      ) : line ? (
        <p className={`mt-2 max-w-text ${offer.state === "accepted" || offer.state === "accepting" || offer.state === "unchecked" ? "" : "font-semibold text-danger"}`}>{line}</p>
      ) : null}
      {kept && kept.status === "failed" && !kept.mayHaveLanded && kept.problem !== null && outcomeLine(kept.problem, "accept") !== line ? (
        <p className="mt-2 max-w-text text-step--1 text-muted">{outcomeLine(kept.problem, "accept")}</p>
      ) : null}
      {kept && kept.status === "failed" && !kept.mayHaveLanded ? (
        <div className="mt-3">
          <Button variant="quiet" disabled={busy} onClick={async () => setResult(await model.giveUpAccept(offer.offerId))}>
            {OFFERS.accept.giveUp}
          </Button>
        </div>
      ) : null}
      <Line result={result} />
    </li>
  );
}

/** The customer's offers for one conversation, or every conversation when `conversationId` is null. */
function FoundList({ model, conversationId }: { model: OffersModel; conversationId: LocalId | null }) {
  const offers = (model.found.offers ?? []).filter((o) => conversationId === null || o.conversationId === conversationId);
  if (offers.length === 0) return null;
  return (
    <ul className="mt-4 grid gap-3">
      {offers.map((o) => (
        <OfferRow key={o.offerId} offer={o} model={model} />
      ))}
    </ul>
  );
}

function FindButton({ model }: { model: OffersModel }) {
  return (
    <div className="mt-3">
      <Button variant="secondary" disabled={!model.live || !model.connected || model.found.busy} onClick={() => void model.find()}>
        <RefreshCw aria-hidden="true" size={18} strokeWidth={1.75} />
        {OFFERS.find.button}
      </Button>
      <p className="mt-1 text-step--1 text-muted">{OFFERS.find.checkLine}</p>
      {model.found.line ? (
        <p role="alert" className="mt-2 max-w-text text-step--1 font-medium text-danger">
          {model.found.line}
        </p>
      ) : null}
    </div>
  );
}

function CustomerSide({ conversation: c, model }: { conversation: Conversation; model: OffersModel }) {
  const accepted = (model.store?.jobs.received ?? []).filter((r) => r.conversationId === c.id);
  const found = (model.found.offers ?? []).filter((o) => o.conversationId === c.id);
  return (
    <div>
      <p className="mt-3 max-w-text">{OFFERS.find.lead}</p>
      {accepted.length > 0 ? (
        <ul className="mt-3 grid gap-2">
          {accepted.map((r) => (
            <li key={r.job} className="flex flex-wrap items-center gap-2">
              <StatusTag label={OFFERS.accept.states.accepted} />
              <span className="max-w-text text-step--1">{OFFERS.accept.lines.accepted}</span>
              <Link href={REVIEWS_PATHS.home} className="inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline">
                {REVIEWS.page.reviewJob}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {accepted.length === 0 && found.length === 0 ? <p className="mt-3 max-w-text font-medium">{OFFERS.find.none}</p> : null}
      <FoundList model={model} conversationId={c.id} />
      <WalletLine model={model} />
      <FindButton model={model} />
    </div>
  );
}

// ---- The page -----------------------------------------------------------------------------------

function PartyName({ model, id }: { model: OffersModel; id: LocalId }) {
  const p = model.parties.find((x) => x.id === id);
  if (!p || p.name === null) return <span>{OFFERS.page.unnamed}</span>;
  return <ChainName name={p.name} account={p.account} />;
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="text-step-1 font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The "Job offers" page: offers sent (a business) or received and accepted (anyone else), each with a link to its conversation. */
export function OffersPage() {
  const model = useOffers();
  const business = model.kind === "business";
  const offered = model.store?.jobs.offered ?? [];
  const received = model.store?.jobs.received ?? [];
  return (
    <div className="page py-8 lg:py-12">
      <div className="max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-step-3 font-bold">{OFFERS.page.title}</h1>
          <Tags model={model} />
        </div>
        <p className="mt-3 max-w-text text-muted">{OFFERS.page.lead}</p>
        {model.sample ? <p className="mt-3 max-w-text text-step--1 text-muted">{OFFERS.sampleNote}</p> : null}
        <p className="mt-3 max-w-text font-medium">{OFFERS.money}</p>
        <WalletLine model={model} />
        {business ? (
          <Block title={OFFERS.page.sentTitle}>
            {offered.length === 0 ? (
              <div className="mt-3">
                <EmptyState title={OFFERS.page.noneSent} />
              </div>
            ) : (
              <ul className="mt-3 grid gap-3">
                {offered.map((o) => (
                  <li key={o.ref} className="grid gap-2">
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      <PartyName model={model} id={o.conversationId} />
                      <Link href={threadHref(o.conversationId)} className="inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline">
                        {OFFERS.page.open}
                      </Link>
                    </div>
                    <ul>
                      <SentRow o={o} model={model} />
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Block>
        ) : (
          <>
            <Block title={OFFERS.page.receivedTitle}>
              <FindButton model={model} />
              {model.found.ignored > 0 ? <p className="mt-2 text-step--1 text-muted">{OFFERS.find.ignored(model.found.ignored)}</p> : null}
              {(model.found.offers ?? []).length === 0 ? <p className="mt-3 max-w-text">{OFFERS.page.noneReceived}</p> : null}
              {(model.found.offers ?? []).map((o) => (
                <div key={o.offerId} className="mt-4">
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    <PartyName model={model} id={o.conversationId} />
                    <Link href={threadHref(o.conversationId)} className="inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline">
                      {OFFERS.page.open}
                    </Link>
                  </div>
                  <ul className="mt-2">
                    <OfferRow offer={o} model={model} />
                  </ul>
                </div>
              ))}
            </Block>
            {received.length > 0 ? (
              <Block title={OFFERS.page.acceptedTitle}>
                <ul className="mt-3 grid gap-3">
                  {received.map((r) => (
                    <li key={r.job} className="flex flex-wrap items-center gap-2">
                      <StatusTag label={OFFERS.accept.states.accepted} />
                      <PartyName model={model} id={r.conversationId} />
                      <Link href={threadHref(r.conversationId)} className="inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline">
                        {OFFERS.page.open}
                      </Link>
                      <Link href={REVIEWS_PATHS.home} className="inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline">
                        {REVIEWS.page.reviewJob}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Block>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
