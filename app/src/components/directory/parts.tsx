"use client";

import { CircleAlert, Clock, MapPin, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef } from "react";
import type { NameCheck } from "@kalux/chain";
import { FIELDS_OF_WORK } from "@kalux/core";
import type { CardFaceData } from "../../directory/card";
import { type Failure, type ListingList, type ReadListing, type Row, firstNewRow } from "../../directory/directory";
import type { WriteOutcome } from "../../directory/writes";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { KaluxCard } from "../cards/KaluxCard";
import { Ago, useCardSince } from "../when/When";
import { WHEN } from "../when/copy";
import { Reading } from "../jobs/parts";
import { Button } from "../ui/Button";
import { Chip, SampleTag } from "../ui/Tag";
import { DIRECTORY } from "./copy";
import { DIRECTORY_PATHS, listingHref } from "./paths";
import { NameText, RefusedLine, shownText, useShownName } from "../names/ChainName";
import { MarkPanel } from "../marks/MarkPanel";
import { type ListPhase, busy } from "./reads";

// Small parts the directory pages share: a read's failure with a retry, the "not live yet" state,
// a gap where a listing could not be read, the sample notice, the tabs a business sees, a listing
// on a list, the card's face, the foot of a list, and what a write's outcome says.

export const fieldLabel = (code: number): string => FIELDS_OF_WORK.byCode(code)?.label ?? `Field ${code}`;

export function failureText(f: Failure): string {
  const words = DIRECTORY.failure.reasons[f.reason];
  return words ? words(f.retryAfterMs, f.status) : DIRECTORY.failure.other(f.reason);
}

export function FailureBanner({ failure, onRetry, busy: isBusy = false }: { failure: Failure; onRetry: () => void; busy?: boolean }) {
  return (
    <Banner kind="error" title={DIRECTORY.failure.title}>
      <p>{failureText(failure)}</p>
      <Button variant="secondary" className="mt-3" onClick={onRetry} disabled={isBusy}>
        {DIRECTORY.retry}
      </Button>
    </Banner>
  );
}

export function NotLive({ title = DIRECTORY.notLive.title, line = DIRECTORY.notLive.line }: { title?: string; line?: string }) {
  return <EmptyState title={title} line={line} tag={DIRECTORY.beingBuilt} />;
}

export function SampleNotice() {
  return (
    <div className="mb-6 flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={DIRECTORY.sample.tag} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{DIRECTORY.sample.title}</p>
        <p className="mt-1 max-w-text text-step--1 text-muted">{DIRECTORY.sample.text}</p>
      </div>
    </div>
  );
}

/** For an open account: the directory, a business's own listings, and the account's card. */
export function DirectoryTabs({ business }: { business: boolean }) {
  const pathname = usePathname() ?? "";
  const tabs = [
    { href: DIRECTORY_PATHS.all, label: DIRECTORY.tabs.all },
    ...(business ? [{ href: DIRECTORY_PATHS.yours, label: DIRECTORY.tabs.yours }] : []),
    { href: DIRECTORY_PATHS.card, label: DIRECTORY.tabs.card },
  ];
  return (
    <nav aria-label={DIRECTORY.tabs.label} className="mb-6 border-b border-line">
      <ul className="flex flex-wrap gap-1">
        {tabs.map((t) => {
          const current = pathname === t.href || pathname === t.href.slice(0, -1);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={current ? "page" : undefined}
                className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 font-semibold text-muted hover:text-primary aria-[current=page]:border-primary aria-[current=page]:text-text"
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function DirectoryPageFrame({ children }: { children: ReactNode }) {
  return <div className="page py-8 lg:py-12">{children}</div>;
}

export function NameMark({ name }: { name: NameCheck }) {
  if (name === "held") return null;
  return (
    <span className="inline-flex min-h-6 items-center gap-1.5 rounded-sm border border-warning px-2 text-step--1 font-medium text-warning">
      <TriangleAlert aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0" />
      {name === "not_held" ? DIRECTORY.card.nameNotHeld : DIRECTORY.card.nameUnchecked}
    </span>
  );
}

export function StatusMark({ stored }: { stored: "listed" | "withdrawn" | "removed" }) {
  return <span className="inline-flex min-h-6 items-center rounded-sm border border-line-strong px-2 text-step--1 font-medium text-text">{DIRECTORY.status[stored]}</span>;
}

export function TakingMark({ taking }: { taking: boolean }) {
  return <Chip>{taking ? DIRECTORY.card.taking : DIRECTORY.card.notTaking}</Chip>;
}

// Everything a business wrote may be long and unbroken, or written right to left: it may break
// anywhere, and sits in its own direction so the text around it keeps its place.
export function ListingCard({ item, name, height, showStatus = false, actions }: { item: ReadListing; name: NameCheck; height: number; showStatus?: boolean; actions?: ReactNode }) {
  const l = item.listing;
  const shown = useShownName(l.business, l.key.poster);
  return (
    <article className="relative flex h-full min-h-52 flex-col rounded-md border border-line bg-surface p-5 text-text transition-colors hover:border-primary has-[a:focus-visible]:border-primary">
      {/* The clamp sits inside the link: on the heading, its hidden overflow would cut the focus ring. */}
      <h3 className="text-step-2 font-bold [overflow-wrap:anywhere]">
        <Link href={listingHref(l.key)} dir="auto" className="block rounded-sm focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid">
          <span className="line-clamp-2">{item.text.headline}</span>
        </Link>
      </h3>
      <p className={`mt-1 text-muted ${shown.kind === "name" ? "truncate" : "[overflow-wrap:anywhere]"}`}>
        <NameText shown={shown} />
      </p>
      <RefusedLine shown={shown} />
      <MarkPanel name={l.business} account={l.key.poster} variant="card" />
      {name !== "held" || showStatus ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {showStatus ? <StatusMark stored={l.stored} /> : null}
          <NameMark name={name} />
        </div>
      ) : null}
      <p className="mt-3 flex items-start gap-1.5 text-step--1 text-muted">
        <MapPin aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        <bdi dir="auto" className="min-w-0 [overflow-wrap:anywhere]">
          {item.text.area}
        </bdi>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Chip>{fieldLabel(l.fieldOfWork)}</Chip>
        <TakingMark taking={l.takingClients} />
      </div>
      <p className="mt-auto flex items-start gap-1.5 pt-4 text-step--1 text-muted">
        <Clock aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        <Ago at={l.listedAt} height={height} render={DIRECTORY.card.listed} />
      </p>
      {actions ? <div className="mt-4 flex flex-wrap gap-2">{actions}</div> : null}
    </article>
  );
}

export function GapCard({ index, total, reason, failure }: { index: number; total: number; reason: keyof typeof DIRECTORY.gap.reasons; failure?: string }) {
  const more = failure ? failureText({ reason: failure }) : null;
  return (
    <div className="flex h-full min-h-52 flex-col rounded-md border border-dashed border-line-strong bg-surface p-5 text-text">
      <p className="flex items-start gap-2 font-semibold">
        <CircleAlert aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span>{DIRECTORY.gap.title}</span>
      </p>
      <p className="mt-2 text-step--1 text-muted">
        {DIRECTORY.gap.reasons[reason]}
        {more ? ` ${more}` : ""}
      </p>
      <p className="mt-auto pt-4 text-step--1 text-muted">{DIRECTORY.gap.at(index, total)}</p>
    </div>
  );
}

/** The grid of a list. Each column can shrink below its content, so one long word never widens the list. */
export function ListingGrid({
  rows,
  total,
  height,
  showStatus = false,
  gridRef,
  actions,
}: {
  rows: readonly Row[];
  total: number;
  height: number;
  showStatus?: boolean;
  gridRef?: RefObject<HTMLUListElement | null>;
  actions?: (row: Extract<Row, { kind: "listing" }>) => ReactNode;
}) {
  return (
    <ul ref={gridRef} className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      {rows.map((row) =>
        row.kind === "gap" ? (
          <li key={`gap-${row.index}`} data-index={row.index} tabIndex={-1} className="min-w-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid">
            <GapCard index={row.index} total={total} reason={row.reason} {...(row.failure ? { failure: row.failure } : {})} />
          </li>
        ) : (
          <li key={`${row.item.listing.key.poster}-${row.item.listing.key.id}`} data-index={row.index} className="min-w-0">
            <ListingCard item={row.item} name={row.name} height={height} showStatus={showStatus} actions={actions?.(row)} />
          </li>
        ),
      )}
    </ul>
  );
}

/** Keeps keyboard focus in place across "Load more": on the first listing the page added, or in the foot. */
export function useMoreFocus(list: ListingList | null, rows: readonly Row[], phase: ListPhase) {
  const gridRef = useRef<HTMLUListElement | null>(null);
  const footRef = useRef<HTMLDivElement | null>(null);
  const waiting = useRef<number | null>(null);
  const beforeMore = useCallback(() => {
    const active = typeof document === "undefined" ? null : document.activeElement;
    waiting.current = list?.next != null && active && footRef.current?.contains(active) ? list.next : null;
  }, [list]);
  useEffect(() => {
    const before = waiting.current;
    if (before === null || phase === "more") return;
    waiting.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && !footRef.current?.contains(active)) return;
    const row = phase === "idle" ? firstNewRow(rows, before) : null;
    const li = row ? gridRef.current?.querySelector<HTMLElement>(`li[data-index="${row.index}"]`) : null;
    const target = li?.querySelector<HTMLElement>("a") ?? li ?? footRef.current?.querySelector<HTMLElement>("button, [tabindex='-1']");
    target?.focus();
  }, [phase, rows]);
  return { gridRef, footRef, beforeMore };
}

/** The foot of a list: placeholders while the next page is read, a failure with its retry, then "Load more" or the end. */
export function ListFoot({ list, phase, failure, end, footRef, onMore, onRetry, beforeMore }: { list: ListingList; phase: ListPhase; failure: Failure | null; end: string; footRef: RefObject<HTMLDivElement | null>; onMore: () => void; onRetry: () => void; beforeMore: () => void }) {
  const reading = phase === "more";
  return (
    <div ref={footRef}>
      {reading ? (
        <div className="mt-4">
          <Reading label={DIRECTORY.directory.loadingMore} count={3} />
        </div>
      ) : null}
      {phase === "failed" && failure ? (
        <div className="mt-6 max-w-2xl">
          <FailureBanner failure={failure} onRetry={onRetry} />
        </div>
      ) : null}
      <div className="mt-8 flex min-h-11 flex-wrap items-center gap-4">
        {list.next === null ? (
          <p tabIndex={-1} className="rounded-sm text-step--1 text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid">
            {end}
          </p>
        ) : phase !== "failed" ? (
          <Button
            variant="secondary"
            aria-disabled={busy(phase) ? true : undefined}
            aria-busy={reading ? true : undefined}
            onClick={() => {
              if (busy(phase)) return;
              beforeMore();
              onMore();
            }}
          >
            {reading ? DIRECTORY.directory.loadingMore : DIRECTORY.directory.loadMore}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function RefreshButton({ phase, label, busyLabel, onRefresh }: { phase: ListPhase; label: string; busyLabel: string; onRefresh: () => void }) {
  const refreshing = phase === "refresh";
  return (
    <Button
      variant="quiet"
      className="px-0!"
      aria-disabled={busy(phase) ? true : undefined}
      aria-busy={refreshing ? true : undefined}
      onClick={() => {
        if (!busy(phase)) onRefresh();
      }}
    >
      {refreshing ? busyLabel : label}
    </Button>
  );
}

/**
 * The card's face: the name, the kind of account, since when and the block it was issued in.
 * Nothing else. "Since when" is the date its block records once that is read; until then an
 * estimate of how long ago, never a date.
 */
export function CardFaceView({ face, tag }: { face: CardFaceData; tag?: ReactNode }) {
  const since = useCardSince(face.issuedAt);
  const shown = useShownName(face.name, face.account);
  return (
    <div className="max-w-md">
      <KaluxCard
        card={{
          label: DIRECTORY.face.label,
          name: shownText(shown),
          rows: [
            { term: DIRECTORY.face.kind, value: DIRECTORY.face.kinds[face.kind] },
            ...(since.words === null ? [] : [{ term: WHEN.card.since, value: since.words }]),
            { term: WHEN.card.block, value: WHEN.card.blockNumber(face.issuedAt) },
          ],
          bound: DIRECTORY.face.bound,
        }}
        {...(tag ? { tag } : {})}
      />
      <RefusedLine shown={shown} className="mt-2" />
      <p className="mt-2 text-step--1 text-muted" data-when={since.time.kind}>
        {since.note}
      </p>
    </div>
  );
}

/** What a write's outcome says, as a banner. `done` is the words for a write that is in a block. */
export function OutcomeBanner({ outcome, done }: { outcome: WriteOutcome<string>; done: string }) {
  switch (outcome.state) {
    case "done":
      return <Banner kind="success" title={done} />;
    case "refused":
      return <Banner kind="warning" title={DIRECTORY.refusals[outcome.reason] ?? DIRECTORY.outcome.failed} />;
    case "not_live":
      return <Banner kind="info" title={DIRECTORY.outcome.not_live} />;
    case "declined":
      return <Banner kind="info" title={DIRECTORY.outcome.declined} />;
    case "failed":
      return <Banner kind="error" title={DIRECTORY.outcome.failed} />;
    case "unknown":
      return <Banner kind="warning" title={outcome.detail === "wallet_error" ? DIRECTORY.outcome.walletError : DIRECTORY.outcome.unknown} />;
  }
}
