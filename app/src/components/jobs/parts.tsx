"use client";

import { CircleAlert } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { Button } from "../ui/Button";
import { SampleTag } from "../ui/Tag";
import type { Failure } from "./board";
import { JOBS } from "./copy";
import { JOBS_PATHS } from "./paths";

// Small parts the jobs pages share: the failure in plain words with a retry, the "not live yet"
// state, a gap where a posting could not be read, the placeholders while reading, the sample
// notice and the tabs a business sees.

/** A read's failure in plain words: the chain's typed reason, and how long to wait when the explorer said. */
export function failureText(f: Failure): string {
  const words = JOBS.failure.reasons[f.reason];
  return words ? words(f.retryAfterMs, f.status) : JOBS.failure.other(f.reason);
}

export function FailureBanner({ failure, onRetry, busy = false }: { failure: Failure; onRetry: () => void; busy?: boolean }) {
  return (
    <Banner kind="error" title={JOBS.failure.title}>
      <p>{failureText(failure)}</p>
      <Button variant="secondary" className="mt-3" onClick={onRetry} disabled={busy}>
        {JOBS.retry}
      </Button>
    </Banner>
  );
}

export function NotLive() {
  return <EmptyState title={JOBS.notLive.title} line={JOBS.notLive.line} tag={JOBS.beingBuilt} />;
}

/** Where a posting could not be read: marked, at its place, saying why. */
export function GapCard({ index, total, reason, failure }: { index: number; total: number; reason: keyof typeof JOBS.gap.reasons; failure?: string }) {
  const why = JOBS.gap.reasons[reason];
  const more = failure ? failureText({ reason: failure }) : null;
  return (
    <div className="flex h-full min-h-60 flex-col rounded-md border border-dashed border-line-strong bg-surface p-5 text-text">
      <p className="flex items-start gap-2 font-semibold">
        <CircleAlert aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span>{JOBS.gap.title}</span>
      </p>
      <p className="mt-2 text-step--1 text-muted">
        {why}
        {more ? ` ${more}` : ""}
      </p>
      <p className="mt-auto pt-4 text-step--1 text-muted">{JOBS.gap.at(index, total)}</p>
    </div>
  );
}

/** A placeholder the size of a card, so the list does not jump when the postings arrive. */
export function CardPlaceholder() {
  return (
    <div aria-hidden="true" className="h-full min-h-60 rounded-md border border-line bg-surface p-5">
      <div className="h-6 w-3/4 rounded-sm bg-sunk" />
      <div className="mt-3 h-4 w-1/2 rounded-sm bg-sunk" />
      <div className="mt-6 h-4 w-2/3 rounded-sm bg-sunk" />
      <div className="mt-3 flex gap-2">
        <div className="h-6 w-20 rounded-sm bg-sunk" />
        <div className="h-6 w-24 rounded-sm bg-sunk" />
      </div>
      <div className="mt-6 h-4 w-1/2 rounded-sm bg-sunk" />
    </div>
  );
}

/** A grid of placeholders with a line saying what is being read, for screen readers too. */
export function Reading({ label, count }: { label: string; count: number }) {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        {label}
      </p>
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <li key={i} className="min-w-0">
            <CardPlaceholder />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SampleNotice() {
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-md border border-dashed border-line-strong bg-surface p-4">
      <SampleTag label={JOBS.sample.tag} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{JOBS.sample.title}</p>
        <p className="mt-1 max-w-text text-step--1 text-muted">{JOBS.sample.text}</p>
      </div>
    </div>
  );
}

/** For an open account: the board, and a business's own postings or a person's own applications. */
export function JobsTabs({ kind = "business" }: { kind?: "business" | "person" }) {
  const pathname = usePathname() ?? "";
  const tabs = [
    { href: JOBS_PATHS.board, label: JOBS.tabs.board },
    kind === "business" ? { href: JOBS_PATHS.yours, label: JOBS.tabs.yours } : { href: JOBS_PATHS.applications, label: JOBS.tabs.applications },
  ];
  return (
    <nav aria-label={JOBS.tabs.label} className="mb-6 border-b border-line">
      <ul className="flex gap-1">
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

/** A page's own frame inside the shell: the page width and its spacing. */
export function JobsPage({ children }: { children: ReactNode }) {
  return <div className="page py-8 lg:py-12">{children}</div>;
}
