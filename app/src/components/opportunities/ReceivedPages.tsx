"use client";

import { ArrowLeft, Info } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import type { OpportunityId } from "@kalux/core";
import { type ResponseRow, SET_ASIDE_REASONS, responseRows, setAsideCounts } from "../../opportunities/received";
import { AppShell, PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner, SelectField } from "../app/Field";
import { listingHref } from "../directory/paths";
import { threadHref } from "../messages/copy";
import { NameText, RefusedLine, shownText, useShownName } from "../names/ChainName";
import { Button } from "../ui/Button";
import { Chip, SampleTag } from "../ui/Tag";
import { OPPORTUNITIES } from "./copy";
import { OPPORTUNITIES_PATHS } from "./paths";
import { RECEIVED, setAsideText } from "./received_copy";
import { LiveReceived, type ReceivedModel, useReceivedModel } from "./received_model";

// "Responses received": the responses other businesses sent to this business's opportunities, all
// of them or one opportunity's (chosen on the page), newest first, each with its marks and a link to
// its conversation in Messages; then what was set aside, counted by reason. Every response was
// checked once when it was first read (../../opportunities/received.ts) and is shown with what was
// found then. With the programs absent, as on the real build today, the page says so and reads
// nothing; what the vault keeps still shows.

const R = RECEIVED;
const LINK = "inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function SampleMark({ model }: { model: ReceivedModel }) {
  return model.sample ? (
    <div className="mb-6 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={OPPORTUNITIES.sample} />
      <p className="min-w-0 flex-1 text-step--1 text-muted">{R.sampleNote}</p>
    </div>
  ) : null;
}

/** The line every responses page carries: what a business name says, and what it does not. */
export function FreeLine() {
  return (
    <p data-free-line className="flex max-w-text items-start gap-2 rounded-md border border-line bg-surface p-4 text-step--1">
      <Info aria-hidden="true" size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-muted" />
      <span>{R.free}</span>
    </p>
  );
}

function WalletBanner({ model }: { model: ReceivedModel }) {
  if (!model.live || model.connected) return null;
  const words = model.otherWallet ? R.otherWallet : R.noWallet;
  return (
    <Banner kind="warning" title={words.title}>
      <p>{words.text}</p>
      <Link href={PATHS.account} className={`mt-2 ${LINK}`}>
        {words.action}
      </Link>
    </Banner>
  );
}

function reportWords(model: ReceivedModel): string | null {
  const c = model.check;
  if (c.busy) return R.checking;
  if (c.failed) return R.failed;
  const r = c.report;
  if (!r) return null;
  if (r.noKeys) return R.report.noKeys;
  const setAside = Object.values(r.setAside).reduce((a, b) => a + b, 0);
  const parts = [r.added > 0 ? R.report.added(r.added) : R.report.none];
  if (setAside > 0) parts.push(R.report.setAside(setAside));
  if (r.deferred > 0) parts.push(R.report.deferred(r.deferred));
  return parts.join(" ");
}

function CheckRow({ model }: { model: ReceivedModel }) {
  const words = reportWords(model);
  const can = model.live && model.connected && !model.check.busy;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button variant="secondary" disabled={!can} onClick={() => void model.checkNow()}>
        {R.check}
      </Button>
      <p role="status" className={`min-w-0 flex-1 text-step--1 ${model.check.failed ? "font-medium text-danger" : "text-muted"}`}>
        {words ?? ""}
      </p>
    </div>
  );
}

function Mark({ label, line }: { label: string; line: string }) {
  return (
    <li className="flex flex-wrap items-start gap-x-2 gap-y-1">
      <Chip className="border border-line-strong">{label}</Chip>
      <span className="min-w-0 flex-1 text-step--1">{line}</span>
    </li>
  );
}

function ResponseItem({ row, showTitle }: { row: ResponseRow; showTitle: boolean }) {
  const shown = useShownName(row.name, row.from);
  const who = shownText(shown);
  const marks: { label: string; line: string }[] = [];
  if (row.standing === "given_up") marks.push({ label: R.marks.givenUp, line: R.marks.givenUpLine });
  if (row.repeat) marks.push({ label: R.marks.repeat, line: R.marks.repeatLine });
  if (row.outside === true) marks.push({ label: R.marks.outside, line: R.marks.outsideLine });
  const note = row.note ?? "";
  return (
    <li data-response={row.standing} className="rounded-md border border-line bg-surface p-4">
      <h3 className="font-bold [overflow-wrap:anywhere]">
        <span className="font-normal text-muted">{R.row.from} </span>
        <NameText shown={shown} />
      </h3>
      <RefusedLine shown={shown} />
      {showTitle ? (
        <p dir="auto" className="mt-1 text-step--1 [overflow-wrap:anywhere]">
          {R.forOpportunity(row.title ?? R.unknownTitle)}
        </p>
      ) : null}
      <p className="mt-1 text-step--1 text-muted">{R.row.received(day(row.at))}</p>
      {marks.length > 0 ? (
        <ul aria-label={R.marks.label} className="mt-3 grid gap-2">
          {marks.map((m) => (
            <Mark key={m.label} label={m.label} line={m.line} />
          ))}
        </ul>
      ) : null}
      <dl className="mt-3 grid gap-1 text-step--1">
        <dt className="font-semibold">{R.row.account}</dt>
        <dd className="font-mono break-all text-muted">{row.from}</dd>
      </dl>
      <p className="mt-2 text-step--1 text-muted">{row.standing === "given_up" ? R.row.givenUpAt(row.checkedAt) : R.row.nameAt(row.checkedAt)}</p>
      <p className="mt-3 text-step--1 font-semibold">{R.row.note}</p>
      <p dir="auto" className="mt-1 max-w-text whitespace-pre-line [overflow-wrap:anywhere]">
        {note.trim() === "" ? R.row.noNote : note}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1">
        <Link href={threadHref(row.conversationId)} aria-label={R.row.openFor(who)} className={LINK}>
          {R.row.open}
        </Link>
        {row.listing !== null ? (
          <Link href={listingHref({ poster: row.from, id: BigInt(row.listing) })} className={LINK}>
            {R.row.listing}
          </Link>
        ) : null}
        {row.unread > 0 ? <span className="text-step--1 font-medium">{R.row.unread(row.unread)}</span> : null}
      </div>
    </li>
  );
}

function SetAside({ model, id }: { model: ReceivedModel; id: OpportunityId | null }) {
  if (!model.data) return null;
  const counts = setAsideCounts(model.data, id);
  const lines = SET_ASIDE_REASONS.filter((r) => counts[r] > 0).map((r) => ({ reason: r, words: setAsideText(r, counts[r]) }));
  return (
    <section aria-labelledby="set-aside-title" className="mt-10 max-w-3xl">
      <h2 id="set-aside-title" className="text-step-2 font-bold">
        {R.setAside.heading}
      </h2>
      <p className="mt-1 max-w-text text-step--1 text-muted">{R.setAside.lead}</p>
      {lines.length === 0 ? (
        <p className="mt-3">{R.setAside.none}</p>
      ) : (
        <ul className="mt-3 grid list-disc gap-1 pl-5">
          {lines.map((l) => (
            <li key={l.reason} data-set-aside={l.reason}>
              {l.words}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Kept() {
  return (
    <section aria-labelledby="kept-title" className="mt-10 max-w-3xl">
      <h2 id="kept-title" className="text-step-2 font-bold">
        {R.kept.heading}
      </h2>
      <ul className="mt-3 grid max-w-text list-disc gap-2 pl-5 text-step--1">
        {R.kept.items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </section>
  );
}

/** Which opportunity's responses to show: every one, or one this business posted. */
function Which({ model, value, onChange }: { model: ReceivedModel; value: OpportunityId | null; onChange: (id: OpportunityId | null) => void }) {
  const id = useId();
  const posted = model.data?.opportunities.posted ?? [];
  if (posted.length < 2) return null;
  return (
    <SelectField id={`${id}-which`} label={R.which} className="max-w-md" value={value ?? ""} onChange={(e) => onChange(posted.find((p) => p.opportunityId === e.target.value)?.opportunityId ?? null)}>
      <option value="">{R.everyOpportunity}</option>
      {posted.map((p) => (
        <option key={p.opportunityId} value={p.opportunityId}>
          {p.title}
        </option>
      ))}
    </SelectField>
  );
}

/** "Responses received": every response kept, or one opportunity's, with what was set aside. */
export function ReceivedBody({ initial = null }: { initial?: OpportunityId | null }) {
  const model = useReceivedModel();
  const [id, setId] = useState<OpportunityId | null>(initial);
  if (!model) return null;
  if (model.me === null || model.me.kind !== "business") {
    const why = model.me === null ? R.noName : R.notBusiness;
    return (
      <div>
        <SampleMark model={model} />
        <h1 className="text-step-4 font-extrabold">{R.heading}</h1>
        <div className="mt-6 max-w-3xl">
          <EmptyState title={why.title} line={why.line} />
        </div>
      </div>
    );
  }
  const rows = model.data ? responseRows(model.data, id) : [];
  const empty = id !== null ? R.emptyOne : R.empty;
  return (
    <div>
      <SampleMark model={model} />
      <h1 className="text-step-4 font-extrabold">{R.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{R.lead}</p>
      <div className="mt-6">
        <FreeLine />
      </div>
      <div className="mt-6 grid max-w-3xl gap-4 empty:hidden">
        <WalletBanner model={model} />
        {model.problem ? (
          <Banner kind="error">
            <p>{R.damaged}</p>
          </Banner>
        ) : null}
      </div>
      {model.live ? (
        <div className="mt-6 max-w-3xl">
          <CheckRow model={model} />
        </div>
      ) : (
        <div className="mt-6 max-w-3xl">
          <EmptyState title={R.notLive.title} line={R.notLive.line} tag={OPPORTUNITIES.beingBuilt} />
        </div>
      )}
      <div className="mt-6 empty:hidden">
        <Which model={model} value={id} onChange={setId} />
      </div>
      {rows.length > 0 ? (
        <section aria-labelledby="responses-title" className="mt-8 max-w-3xl">
          <h2 id="responses-title" className="sr-only">
            {R.heading}
          </h2>
          <ul className="grid gap-4">
            {rows.map((r) => (
              <ResponseItem key={r.conversationId} row={r} showTitle={id === null} />
            ))}
          </ul>
        </section>
      ) : model.live || id !== null ? (
        <div className="mt-8 max-w-3xl">
          <EmptyState title={empty.title} line={empty.line} />
        </div>
      ) : null}
      <SetAside model={model} id={id} />
      <Kept />
    </div>
  );
}

function Back() {
  return (
    <Link href={OPPORTUNITIES_PATHS.home} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
      <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
      {R.back}
    </Link>
  );
}

/** The frame of "Responses received". Exported for the sample, which puts its own model above it. */
export function ReceivedFrame({ children }: { children: ReactNode }) {
  return (
    <AppShell place="inside">
      <div className="page py-8 lg:py-12">
        <Back />
        {children}
      </div>
    </AppShell>
  );
}

// The route, on the open account (LiveReceived). Nothing here imports the sample fixture
// (sample_received.ts): only sample.tsx does, for screenshots, never a route.

export const ResponsesReceivedRoute = () => (
  <ReceivedFrame>
    <LiveReceived>
      <ReceivedBody />
    </LiveReceived>
  </ReceivedFrame>
);
