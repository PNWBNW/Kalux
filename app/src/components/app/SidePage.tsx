"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FIELDS_OF_WORK, type FieldOfWork } from "@kalux/core";
import type { Role } from "@kalux/vault";
import { isUnfinished, resumeSetup } from "../../account/setup";
import { saveMove } from "../../account/store";
import Link from "next/link";
import { JOBS } from "../jobs/copy";
import { JOBS_PATHS } from "../jobs/paths";
import { POST } from "../post/copy";
import { POST_PATHS } from "../post/paths";
import { DIRECTORY } from "../directory/copy";
import { DIRECTORY_PATHS } from "../directory/paths";
import { REQUESTS, REQUESTS_PATHS } from "../requests/copy";
import { ASK } from "../marks/ask_copy";
import { MARKS_PATHS } from "../marks/paths";
import { OFFERS, OFFERS_PATHS } from "../reviews/copy";
import { REVIEWS, REVIEWS_PATHS } from "../reviews/review_copy";
import { HELD, HELD_PATHS } from "../credentials/held_copy";
import { CREDENTIALS_PATHS } from "../credentials/copy";
import { RESUME } from "../resume/copy";
import { RESUME_PATHS } from "../resume/paths";
import { Button, buttonClass } from "../ui/Button";
import { AppShell, PATHS } from "./AppShell";
import { APP, SIDE } from "./copy";
import { EmptyState } from "./EmptyState";
import { Banner, SelectField } from "./Field";
import { useAccount } from "./session";
import { StepHeading } from "./StepFrame";

// The person's own side: what their door opens onto. A worker sees where the job board will be, a
// business its postings, requests and applicants, a customer the businesses by kind of work. Each
// place is empty and says what will be there, because nothing is on chain yet.

const label = (field: FieldOfWork) => FIELDS_OF_WORK.byKey(field)?.label ?? field;

const PLACE_LINK = "inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";

/**
 * The places a door reaches beyond the top bar (docs/design/COMPONENTS.md keeps the bar to the five
 * places, Messages and Profile): job offers and reviews for every door, a person's credentials for
 * a worker, the credentials a business vouched and the check of one for a business. Each page also
 * opens from its panel in a conversation.
 */
export const SIDE_PLACES: Readonly<Record<Role, readonly { readonly href: string; readonly label: string }[]>> = {
  worker: [
    { href: HELD_PATHS.mine, label: HELD.tabs.mine },
    { href: OFFERS_PATHS.home, label: OFFERS.nav },
    { href: REVIEWS_PATHS.home, label: REVIEWS.nav },
  ],
  customer: [
    { href: OFFERS_PATHS.home, label: OFFERS.nav },
    { href: REVIEWS_PATHS.home, label: REVIEWS.nav },
  ],
  business: [
    { href: OFFERS_PATHS.home, label: OFFERS.nav },
    { href: REVIEWS_PATHS.home, label: REVIEWS.nav },
    { href: CREDENTIALS_PATHS.vouched, label: HELD.tabs.vouched },
    { href: HELD_PATHS.check, label: HELD.tabs.check },
  ],
};

function SidePlaces({ role, className = "" }: { role: Role; className?: string }) {
  return (
    <p className={`flex flex-wrap gap-x-6 ${className}`}>
      {SIDE_PLACES[role].map((p) => (
        <Link key={p.href} href={p.href} className={PLACE_LINK}>
          {p.label}
        </Link>
      ))}
    </p>
  );
}

export function Unfinished({ noWallet, onBack, busy }: { noWallet: boolean; onBack: () => void; busy: boolean }) {
  return (
    <Banner kind="warning" title={SIDE.unfinished.title}>
      <p>
        {noWallet ? SIDE.unfinished.noWallet : SIDE.unfinished.noName} {SIDE.unfinished.why}
      </p>
      <Button variant="secondary" className="mt-3" disabled={busy} onClick={onBack}>
        {SIDE.unfinished.back}
      </Button>
    </Banner>
  );
}

export function WorkerSide() {
  return (
    <section aria-labelledby="side-title">
      <StepHeading id="side-title">{SIDE.worker.heading}</StepHeading>
      <p className="mt-4 max-w-lead text-step-1 text-muted">{SIDE.worker.text}</p>
      <div className="mt-8">
        <EmptyState title={SIDE.worker.empty} line={SIDE.worker.emptyNext} tag={APP.beingBuilt}>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href={JOBS_PATHS.board} className={buttonClass("secondary")}>{JOBS.side.board}</Link>
            <Link href={RESUME_PATHS.mine} className={buttonClass("secondary")}>{RESUME.side.worker}</Link>
            <Link href={DIRECTORY_PATHS.all} className={buttonClass("secondary")}>{DIRECTORY.side.directory}</Link>
            <Link href={DIRECTORY_PATHS.card} className={buttonClass("secondary")}>{DIRECTORY.side.card}</Link>
          </div>
        </EmptyState>
      </div>
      <SidePlaces role="worker" className="mt-6" />
    </section>
  );
}

export function BusinessSide({ field }: { field: FieldOfWork }) {
  const parts = [
    { id: "postings", heading: SIDE.business.post.heading, empty: SIDE.business.post.empty, next: SIDE.business.post.next },
    { id: "requests", heading: SIDE.business.requests.heading, empty: SIDE.business.requests.empty(label(field)), next: SIDE.business.requests.next },
    { id: "applicants", heading: SIDE.business.applicants.heading, empty: SIDE.business.applicants.empty, next: SIDE.business.applicants.next },
  ];
  return (
    <section aria-labelledby="side-title">
      <StepHeading id="side-title">{SIDE.business.heading}</StepHeading>
      {field !== "none" ? <p className="mt-4 text-step-1 text-muted">{SIDE.business.field(label(field))}</p> : null}
      <p className="mt-4">
        <Link href={RESUME_PATHS.check} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {RESUME.side.business}
        </Link>
      </p>
      <p className="mt-2 flex flex-wrap gap-x-4">
        <Link href={POST_PATHS.new} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {POST.side.post}
        </Link>
        <Link href={JOBS_PATHS.yours} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {POST.side.yours}
        </Link>
      </p>
      <p className="mt-2 flex flex-wrap gap-x-4">
        <Link href={DIRECTORY_PATHS.yours} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {DIRECTORY.side.yours}
        </Link>
        <Link href={DIRECTORY_PATHS.card} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {DIRECTORY.side.card}
        </Link>
      </p>
      <p>
        <Link href={REQUESTS_PATHS.home} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {REQUESTS.side.business}
        </Link>
      </p>
      <p>
        <Link href={MARKS_PATHS.mine} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {ASK.mine.title}
        </Link>
      </p>
      <SidePlaces role="business" />
      <div className="mt-8 grid gap-8 lg:grid-cols-3 lg:gap-6">
        {parts.map((p) => (
          <section key={p.id} aria-labelledby={`${p.id}-title`}>
            <h2 id={`${p.id}-title`} className="text-step-2 font-bold">
              {p.heading}
            </h2>
            <div className="mt-3">
              <EmptyState title={p.empty} line={p.next} tag={APP.beingBuilt} />
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}

export function CustomerSide() {
  const id = useId();
  const [field, setField] = useState<FieldOfWork | "">("");
  return (
    <section aria-labelledby="side-title">
      <StepHeading id="side-title">{SIDE.customer.heading}</StepHeading>
      <p className="mt-4 max-w-lead text-step-1 text-muted">{SIDE.customer.text}</p>
      <p className="mt-4 flex flex-wrap gap-x-6">
        <Link href={DIRECTORY_PATHS.all} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {DIRECTORY.side.directory}
        </Link>
        <Link href={DIRECTORY_PATHS.card} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
          {DIRECTORY.side.card}
        </Link>
      </p>
      <p className="mt-2">
        <Link href={REQUESTS_PATHS.home} className={buttonClass("secondary")}>
          {REQUESTS.side.customer}
        </Link>
      </p>
      <SidePlaces role="customer" className="mt-2" />
      <SelectField id={`${id}-field`} label={SIDE.customer.filter} className="mt-8 max-w-sm" value={field} onChange={(e) => setField(e.target.value as FieldOfWork | "")}>
        <option value="">{SIDE.customer.any}</option>
        {FIELDS_OF_WORK.entries
          .filter((f) => f.key !== "none")
          .map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
      </SelectField>
      <div className="mt-6" aria-live="polite">
        <EmptyState title={field === "" ? SIDE.customer.empty : SIDE.customer.emptyIn(label(field))} tag={APP.beingBuilt} />
      </div>
    </section>
  );
}

export function SideFor({ role, field }: { role: Role; field: FieldOfWork }) {
  if (role === "business") return <BusinessSide field={field} />;
  if (role === "customer") return <CustomerSide />;
  return <WorkerSide />;
}

function Side() {
  const account = useAccount();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const { session, state } = account;
  if (!session || !state) return null;

  async function back() {
    if (!session) return;
    setBusy(true);
    try {
      await saveMove(session, resumeSetup);
      await account.reload();
      router.push(PATHS.setup);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page py-8 lg:py-12">
      {isUnfinished(account.facts) ? (
        <div className="mb-8 max-w-2xl">
          <Unfinished noWallet={state.setup.wallet === null} onBack={back} busy={busy} />
        </div>
      ) : null}
      <SideFor role={session.role} field={state.profile.fieldOfWork} />
    </div>
  );
}

export function SidePage() {
  return (
    <AppShell place="inside">
      <Side />
    </AppShell>
  );
}
