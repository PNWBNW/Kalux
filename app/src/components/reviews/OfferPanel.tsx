"use client";

// The job offer panel in a conversation, and the "Job offers" page. A business sees the offers it
// sent and where each stands, extends one not yet accepted, and makes a new one from "Make an
// offer": the terms form of OfferForm.tsx (docs/architecture/HANDOFF.md, slice H7), which reads the
// partner list each time it opens. The account an offer was made to (a person's, or a business's
// in a conversation with another business) checks for offers and sees each one with the acceptor's
// check of part 5: the terms, the letter, the deadline and the partner app of an open one, and the
// onward choice before Accept; every failed check with its own words and no Accept (slice H8).
// An accepted job shows "Export for the partner app" on a side that holds its hand-off record
// (ExportPanel.tsx, slice H9).
// Every action goes through the offers model (model.tsx).

import { BriefcaseBusiness, RefreshCw } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import { type Conversation, type LocalId, NO_PARTNER, type OfferedJob, type ReceivedJob, partnerApp, theirHello } from "@kalux/core";
import { acceptorCanExport, businessCanExport } from "../../reviews/export";
import type { ExtendSend, OfferSend } from "../../reviews/kept";
import { ACCEPT_WINDOW_BLOCKS, type FoundOffer, beforeBound, onwardRefusal } from "../../reviews/service";
import { EmptyState } from "../app/EmptyState";
import { Banner, RadioGroup, TextField } from "../app/Field";
import { useAccountIfAny } from "../app/session";
import { threadHref } from "../messages/copy";
import { ChainName } from "../names/ChainName";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { CheckList } from "../ui/CheckList";
import { SampleTag, StateTag, StatusTag } from "../ui/Tag";
import { CANNOT_ACCEPT, OFFERS, OFFERS_PATHS, outcomeLine, stateLine } from "./copy";
import { ExportPanel, noExportLine } from "./ExportPanel";
import { OfferForm } from "./OfferForm";
import { TermsView } from "./TermsView";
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

/** Where an extension stands, from what is kept: null when there is none. */
const extendState = (e: ExtendSend | null): keyof typeof OFFERS.extend.states | null =>
  e === null ? null : e.status === "asking" ? "asking" : e.mayHaveLanded ? "uncertain" : e.status === "failed" ? "failed" : null;

/** Extend: the days from now, then one approval (part 2, step 19). Not offered once the offer is accepted. */
function ExtendForm({ o, model, onDone }: { o: OfferedJob; model: OffersModel; onDone: (r: ActResult) => void }) {
  const id = useId();
  const [days, setDays] = useState("7");
  const [open, setOpen] = useState(false);
  const busy = model.stage !== "idle";
  if (!open)
    return (
      <div className="mt-3">
        <Button variant="secondary" disabled={!model.live || !model.connected || busy} onClick={() => setOpen(true)}>
          {OFFERS.extend.open}
        </Button>
      </div>
    );
  return (
    <form
      className="mt-3 grid gap-3 rounded-md border border-line p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const n = /^[0-9]{1,3}$/.test(days.trim()) ? Number(days.trim()) : Number.NaN;
        const r = await model.extend(o.ref, n);
        onDone(r);
        if (r.ok) setOpen(false);
      }}
    >
      <h4 className="font-semibold">{OFFERS.extend.heading}</h4>
      <TextField id={`${id}-days`} label={OFFERS.extend.daysLabel} hint={OFFERS.extend.daysHint} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} className="max-w-xs" />
      <CheckList items={OFFERS.extend.lines} className="text-step--1" />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy || !model.live || !model.connected}>
          {busy ? OFFERS.extend.sending : OFFERS.extend.button}
        </Button>
        <Button type="button" variant="quiet" onClick={() => setOpen(false)}>
          {OFFERS.extend.close}
        </Button>
      </div>
    </form>
  );
}

function SentRow({ o, model }: { o: OfferedJob; model: OffersModel }) {
  const [result, setResult] = useState<ActResult | null>(null);
  const send = model.store?.sends.offers.find((s) => s.ref === o.ref) ?? null;
  const ext = model.store?.sends.extends.find((e) => e.ref === o.ref) ?? null;
  const extState = extendState(ext);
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
        <span className="text-step--1 text-muted">{OFFERS.send.days(o.days)}</span>
        {left && state !== "accepted" ? <span className="text-step--1 text-muted">{left}</span> : null}
      </div>
      {send?.problem && state === "failed" ? (
        <p className="mt-2 max-w-text text-step--1">{send.stage === "message" ? `${OFFERS.outcome.wordsFirst} ${OFFERS.outcome[send.problem]}` : OFFERS.outcome[send.problem]}</p>
      ) : null}
      {state === "uncertain" ? <p className="mt-2 max-w-text text-step--1">{OFFERS.outcome.uncertain}</p> : null}
      {model.twice.includes(o.ref) && !o.accepted ? (
        <Banner kind="warning" className="mt-3">
          {OFFERS.sent.twice}
        </Banner>
      ) : null}
      {o.accepted && o.onward !== null && o.onward !== o.customer ? (
        <Banner kind="warning" className="mt-3">
          <span className="[overflow-wrap:anywhere]">{OFFERS.sent.otherOnward(o.onward)}</span>
        </Banner>
      ) : null}
      {o.accepted ? <SentExport o={o} model={model} /> : null}
      {state === "sent" && extState !== null ? (
        <div className="mt-3">
          <p className="font-semibold">{OFFERS.extend.states[extState]}</p>
          {extState === "failed" && ext?.problem ? <p className="mt-1 max-w-text text-step--1">{OFFERS.outcome[ext.problem]}</p> : null}
          {extState === "uncertain" ? <p className="mt-1 max-w-text text-step--1">{OFFERS.outcome.uncertain}</p> : null}
          {extState !== "asking" ? (
            <div className="mt-2 flex flex-wrap gap-3">
              <Button variant="secondary" disabled={busy} onClick={async () => setResult(await model.retryExtend(o.ref))}>
                <RefreshCw aria-hidden="true" size={18} strokeWidth={1.75} />
                {OFFERS.extend.retry}
              </Button>
              <Button variant="quiet" disabled={busy} onClick={async () => setResult(await model.giveUpExtend(o.ref))}>
                {OFFERS.extend.giveUp}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {state === "sent" && extState === null ? <ExtendForm o={o} model={model} onDone={setResult} /> : null}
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

/** The business's export of an accepted offer: always its own (JobAccepted), unless the offer names no partner app. */
function SentExport({ o, model }: { o: OfferedJob; model: OffersModel }) {
  const can = businessCanExport(o);
  if (can === "not_accepted") return null;
  if (can === "no_partner") return <p className="mt-3 max-w-text text-step--1 text-muted">{noExportLine(can)}</p>;
  return <ExportPanel target={{ side: "business", ref: o.ref }} partner={o.partner} customer={o.customer} model={model} />;
}

/** The acceptor's export of a job it accepted: only when the hand-off went to this account, and the offer names a partner app. */
function AcceptedExport({ r, model }: { r: ReceivedJob; model: OffersModel }) {
  if (model.address === null) return null;
  const can = acceptorCanExport(r, model.address);
  if (can !== "export") return <p className="mt-2 max-w-text text-step--1 text-muted">{noExportLine(can)}</p>;
  return <ExportPanel target={{ side: "acceptor", job: r.job }} partner={r.partner} customer={null} model={model} />;
}

function BusinessSide({ conversation: c, model }: { conversation: Conversation; model: OffersModel }) {
  const [checked, setChecked] = useState<ActResult | null>(null);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<ActResult | null>(null);
  const mine = (model.store?.jobs.offered ?? []).filter((o) => o.conversationId === c.id);
  const connected = c.hello.status === "connected";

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
      ) : open ? (
        <OfferForm
          conversation={c}
          model={model}
          earlier={mine.length > 0}
          onClose={() => setOpen(false)}
          onSent={(r) => {
            setSent(r);
            setOpen(false);
          }}
        />
      ) : (
        <div className="mt-4">
          {mine.length > 0 ? <p className="mb-3 max-w-text text-step--1 text-muted">{OFFERS.form.earlier}</p> : null}
          <Button
            onClick={() => {
              setSent(null);
              setOpen(true);
              void model.prepare(c);
            }}
          >
            {OFFERS.form.open}
          </Button>
          <Line result={sent} />
        </div>
      )}
      {theirHello(c)?.body.accountKind === "business" ? (
        <div className="mt-6 border-t border-line pt-4">
          <h3 className="font-semibold">{OFFERS.page.receivedBusinessTitle}</h3>
          <Received conversation={c} model={model} />
        </div>
      ) : null}
    </div>
  );
}

// ---- The customer -------------------------------------------------------------------------------

/** The partner app an offer names, in words: its name and line, or "No partner app". */
function PartnerWords({ partner }: { partner: number }) {
  const app = partner === NO_PARTNER ? undefined : partnerApp(partner);
  return (
    <div className="mt-3">
      <h3 className="font-semibold">{OFFERS.accept.partnerTitle}</h3>
      {app ? (
        <>
          <p className="mt-1 max-w-text">
            <span className="font-semibold">{app.name}</span>
            <span className="text-muted">. {app.line}</span>
          </p>
          <p className="mt-1 max-w-text text-step--1 text-muted">{OFFERS.accept.partnerBeingBuilt}</p>
        </>
      ) : (
        <p className="mt-1 max-w-text text-step--1">{OFFERS.accept.noPartner}</p>
      )}
    </div>
  );
}

/**
 * What is wrong with a typed onward account, in the form's words, before the confirm step: not an
 * address (a typo fails its checksum), the zero address, or the business's own. The service
 * refuses the same before Shield (`onwardRefusal`); this only says so sooner.
 */
export function onwardProblem(address: string, business: string): string | null {
  const why = onwardRefusal(address, business);
  const A = OFFERS.accept.onward;
  return why === null ? null : why === "onward_zero" ? A.zero : why === "onward_business" ? A.business : A.bad;
}

export type OnwardChoice = "mine" | "other";
/** Where the accept form starts: this account, nothing typed, nothing to confirm. Tests and the sample start it elsewhere. */
export type AcceptStart = { readonly choice: OnwardChoice; readonly typed: string; readonly confirming: string | null };

/**
 * Accept, with the onward choice (part 2, step 13): this account by default, or another address
 * typed in, shown again in full before signing. An offer that names no partner app does not ask.
 */
export function AcceptForm({ offer, model, onDone, start }: { offer: FoundOffer; model: OffersModel; onDone: (r: ActResult) => void; start?: AcceptStart }) {
  const id = useId();
  const A = OFFERS.accept.onward;
  const [choice, setChoice] = useState<OnwardChoice>(start?.choice ?? "mine");
  const [typed, setTyped] = useState(start?.typed ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(start?.confirming ?? null);
  const busy = model.stage !== "idle";
  const disabled = busy || !model.live || !model.connected;
  const asks = offer.partner !== NO_PARTNER;
  const label = busy ? OFFERS.accept.accepting : OFFERS.accept.button;

  if (confirming !== null)
    return (
      <div className="mt-3 rounded-md border border-warning p-3">
        <h3 className="font-semibold">{A.confirmTitle}</h3>
        <p className="mt-1 max-w-text text-step--1">{A.confirmLead}</p>
        <p className="mt-2 font-mono text-step--1 [overflow-wrap:anywhere]">{confirming}</p>
        <p className="mt-2 max-w-text font-semibold">{A.confirm}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <Button disabled={disabled} onClick={async () => onDone(await model.accept(offer.offerId, confirming))}>
            {busy ? OFFERS.accept.accepting : A.confirmButton}
          </Button>
          <Button variant="quiet" disabled={busy} onClick={() => setConfirming(null)}>
            {A.change}
          </Button>
        </div>
      </div>
    );

  return (
    <form
      className="mt-3 grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!asks || choice === "mine") {
          onDone(await model.accept(offer.offerId, null));
          return;
        }
        const address = typed.trim();
        const problem = onwardProblem(address, offer.account);
        if (problem !== null) return setError(problem);
        setError(null);
        setConfirming(address);
      }}
    >
      {asks ? (
        <>
          <p className="max-w-text text-step--1">{A.lead}</p>
          <RadioGroup
            name={`${id}-onward`}
            legend={A.legend}
            options={[
              { value: "mine", label: A.mine, line: A.mineLine },
              { value: "other", label: A.other, line: A.otherLine },
            ]}
            value={choice}
            onChange={(v) => {
              setChoice(v);
              setError(null);
            }}
          />
          {choice === "other" ? (
            <TextField id={`${id}-address`} label={A.address} hint={A.addressHint} error={error} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" />
          ) : null}
        </>
      ) : null}
      <div>
        <Button type="submit" disabled={disabled}>
          {label}
        </Button>
      </div>
    </form>
  );
}

function OfferRow({ offer, model }: { offer: FoundOffer; model: OffersModel }) {
  const [result, setResult] = useState<ActResult | null>(null);
  const busy = model.stage !== "idle";
  const line = stateLine(offer.state);
  const until = useUntil(model.height === null ? 0 : Math.max(0, offer.acceptBy - ACCEPT_WINDOW_BLOCKS - model.height));
  const left = model.height !== null && beforeBound(model.height, offer.acceptBy) ? OFFERS.accept.deadline(until) : null;
  const kept = model.store?.sends.accepts.find((a) => a.offerId === offer.offerId) ?? null;
  const kindWords = offer.kind === 1 || offer.kind === 2 || offer.kind === 3 ? OFFERS.accept.kinds[offer.kind] : null;
  const calm = offer.state === "accepting" || offer.state === "unchecked" || offer.state === "second_copy";
  return (
    <li className="rounded-md border border-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        {offer.state === "open" ? <StatusTag label={OFFERS.accept.states.open} /> : <span className="font-semibold">{OFFERS.accept.states[offer.state]}</span>}
      </div>
      {offer.state === "open" ? (
        <>
          {kindWords ? <p className="mt-2 font-semibold">{kindWords}</p> : null}
          {offer.terms ? <TermsView terms={offer.terms} /> : null}
          <div className="mt-3">
            <h3 className="font-semibold">{OFFERS.accept.deadlineTitle}</h3>
            <p className="mt-1 max-w-text text-step--1">{left ?? CANNOT_ACCEPT}</p>
            {offer.extended ? <p className="mt-1 max-w-text text-step--1 text-muted">{OFFERS.accept.extended}</p> : null}
          </div>
          <PartnerWords partner={offer.partner} />
          <p className="mt-3 max-w-text">{OFFERS.accept.text}</p>
          <p className="mt-2 max-w-text text-step--1 font-medium">{OFFERS.money}</p>
          <h3 className="mt-3 font-semibold">{OFFERS.accept.whatTitle}</h3>
          <CheckList items={OFFERS.accept.what} className="mt-2 text-step--1" />
          <AcceptForm offer={offer} model={model} onDone={setResult} />
        </>
      ) : line ? (
        <p className={`mt-2 max-w-text ${calm ? "" : "font-semibold text-danger"}`}>{line}</p>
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

/** Words of an offer whose offer has not arrived: no terms, no button (part 5, "Words without an offer"). */
function LooseWordsList({ model, conversationId }: { model: OffersModel; conversationId: LocalId | null }) {
  const words = (model.found.words ?? []).filter((w) => conversationId === null || w.conversationId === conversationId);
  if (words.length === 0) return null;
  return (
    <ul className="mt-4 grid gap-3">
      {words.map((w) => (
        <li key={w.messageId} className="rounded-md border border-line p-4">
          <p className="font-semibold">{OFFERS.accept.wordsOnly}</p>
          <p className="mt-1 max-w-text text-step--1 text-muted">{OFFERS.accept.wordsOnlyLine}</p>
        </li>
      ))}
    </ul>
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
  return (
    <div>
      <p className="mt-3 max-w-text">{OFFERS.find.lead}</p>
      <Received conversation={c} model={model} />
    </div>
  );
}

/** Offers made to this account in one conversation: those accepted, those found, and words with no offer. */
function Received({ conversation: c, model }: { conversation: Conversation; model: OffersModel }) {
  const accepted = (model.store?.jobs.received ?? []).filter((r) => r.conversationId === c.id);
  const found = (model.found.offers ?? []).filter((o) => o.conversationId === c.id);
  return (
    <div>
      {accepted.length > 0 ? (
        <ul className="mt-3 grid gap-2">
          {accepted.map((r) => (
            <li key={r.job}>
              <div className="flex flex-wrap items-center gap-2">
                <StatusTag label={OFFERS.accept.accepted} />
                <span className="max-w-text text-step--1">{OFFERS.accept.acceptedLine}</span>
                <Link href={REVIEWS_PATHS.home} className="inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline">
                  {REVIEWS.page.reviewJob}
                </Link>
              </div>
              <AcceptedExport r={r} model={model} />
            </li>
          ))}
        </ul>
      ) : null}
      {accepted.length === 0 && found.length === 0 ? <p className="mt-3 max-w-text font-medium">{OFFERS.find.none}</p> : null}
      <FoundList model={model} conversationId={c.id} />
      <LooseWordsList model={model} conversationId={c.id} />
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

/** The "Job offers" page: offers sent (a business), and offers received and accepted (every account: a business receives business to business offers), each with a link to its conversation. */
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
        <p className="mt-3 max-w-text text-step--1">{OFFERS.page.privacy}</p>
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
        ) : null}
        <Block title={business ? OFFERS.page.receivedBusinessTitle : OFFERS.page.receivedTitle}>
          <FindButton model={model} />
          {model.found.ignored > 0 ? <p className="mt-2 text-step--1 text-muted">{OFFERS.find.ignored(model.found.ignored)}</p> : null}
          {(model.found.offers ?? []).length === 0 ? <p className="mt-3 max-w-text">{OFFERS.page.noneReceived}</p> : null}
          <LooseWordsList model={model} conversationId={null} />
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
                <li key={r.job} className="rounded-md border border-line p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusTag label={OFFERS.accept.accepted} />
                    <PartyName model={model} id={r.conversationId} />
                    <Link href={threadHref(r.conversationId)} className="inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline">
                      {OFFERS.page.open}
                    </Link>
                    <Link href={REVIEWS_PATHS.home} className="inline-flex min-h-11 items-center text-step--1 font-semibold text-primary underline-offset-4 hover:underline">
                      {REVIEWS.page.reviewJob}
                    </Link>
                  </div>
                  <AcceptedExport r={r} model={model} />
                </li>
              ))}
            </ul>
          </Block>
        ) : null}
      </div>
    </div>
  );
}
