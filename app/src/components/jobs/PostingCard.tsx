import { Banknote, Clock, MapPin, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ChainPosting, NameCheck } from "@kalux/chain";
import { FIELDS_OF_WORK, JOB_KINDS, PLACE_TYPES } from "@kalux/core";
import { Chip } from "../ui/Tag";
import { Ago, usePace } from "../when/When";
import { endsIn, payText } from "./board";
import { JOBS } from "./copy";
import { postingHref } from "./paths";
import { NameText, RefusedLine, useShownName } from "../names/ChainName";
import { MarkPanel } from "../marks/MarkPanel";

// One posting on a list: title, business, where, the kind and field of work, pay if shown, and
// when it was posted (from its block's time once read) and roughly when it closes. The whole card is one link to the posting.

export const labelOf = {
  jobKind: (k: string) => JOB_KINDS.byKey(k)?.label ?? k,
  placeType: (k: string) => PLACE_TYPES.byKey(k)?.label ?? k,
  fieldOfWork: (k: string) => FIELDS_OF_WORK.byKey(k)?.label ?? k,
};

export function NameMark({ name }: { name: NameCheck }) {
  if (name === "held") return null;
  return (
    <span className="inline-flex min-h-6 items-center gap-1.5 rounded-sm border border-warning px-2 text-step--1 font-medium text-warning">
      <TriangleAlert aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0" />
      {name === "not_held" ? JOBS.card.nameNotHeld : JOBS.card.nameUnchecked}
    </span>
  );
}

export function StatusMark({ status }: { status: ChainPosting["status"] }) {
  return <span className="inline-flex min-h-6 items-center rounded-sm border border-line-strong px-2 text-step--1 font-medium text-text">{JOBS.posting.status[status]}</span>;
}

// Everything a poster wrote may be long and unbroken, or written right to left: it may break
// anywhere, and sits in its own direction so the text around it keeps its place.
export function PostingCard({ posting, name, showStatus = false }: { posting: ChainPosting; name: NameCheck; showStatus?: boolean }) {
  const p = posting.posting;
  const pay = payText(p.pay);
  const shown = useShownName(posting.business, posting.key.poster);
  const pace = usePace();
  return (
    <article className="relative flex h-full min-h-60 flex-col rounded-md border border-line bg-surface p-5 text-text transition-colors hover:border-primary has-[a:focus-visible]:border-primary has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring has-[a:focus-visible]:outline-solid">
      <h3 className="line-clamp-2 text-step-2 font-bold [overflow-wrap:anywhere]">
        <Link href={postingHref(posting.key)} dir="auto" className="rounded-sm after:absolute after:inset-0 after:rounded-md focus-visible:underline focus-visible:outline-none">
          {p.title}
        </Link>
      </h3>
      <p className={`mt-1 text-muted ${shown.kind === "name" ? "truncate" : "[overflow-wrap:anywhere]"}`}>
        <NameText shown={shown} />
      </p>
      <RefusedLine shown={shown} />
      <MarkPanel name={posting.business} account={posting.key.poster} variant="card" />
      {name !== "held" || showStatus ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {showStatus ? <StatusMark status={posting.status} /> : null}
          <NameMark name={name} />
        </div>
      ) : null}
      <p className="mt-3 flex items-start gap-1.5 text-step--1 text-muted">
        <MapPin aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {p.location ? (
            <>
              <bdi dir="auto">{p.location}</bdi>
              {JOBS.card.placeJoin}
            </>
          ) : null}
          {labelOf.placeType(p.placeType)}
        </span>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Chip>{labelOf.jobKind(p.jobKind)}</Chip>
        <Chip>{labelOf.fieldOfWork(p.fieldOfWork)}</Chip>
      </div>
      <p className="mt-3 flex items-start gap-1.5 text-step--1 font-medium">
        <Banknote aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{pay ?? JOBS.card.noPay}</span>
      </p>
      <p className="mt-auto flex items-start gap-1.5 pt-4 text-step--1 text-muted">
        <Clock aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        <span>
          <Ago at={posting.postedAt} height={posting.height} render={JOBS.card.posted} /> · {posting.status === "open" ? JOBS.card.closes(endsIn(posting.expiresAt, posting.height, pace)) : JOBS.posting.status[posting.status]}
        </span>
      </p>
    </article>
  );
}
