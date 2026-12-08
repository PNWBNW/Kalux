"use client";

import { Banknote, Clock, MapPin, TriangleAlert } from "lucide-react";
import type { NameCheck, OpportunityStatus } from "@kalux/chain";
import { type AmountCurrency, FIELDS_OF_WORK, OPPORTUNITY_DIRECTIONS, OPPORTUNITY_KINDS, OPPORTUNITY_PLACES, type Opportunity, type OpportunityValue, VALUE_TYPES, formatAmount, isAcceptedCurrency } from "@kalux/core";
import { CURRENCY } from "../jobs/currency_copy";
import { endsIn } from "../jobs/board";
import { NameText, RefusedLine, useShownName } from "../names/ChainName";
import { Chip } from "../ui/Tag";
import { Ago, usePace } from "../when/When";
import { OPPORTUNITIES } from "./copy";
import type { Row } from "./model";

// One opportunity as a card: title, business, area and where the work is done, the kind, whether it
// is offered or sought, the field of work, the value if shown, when it was posted and roughly when it
// closes. On the board its title is a button that opens the opportunity in place, with Respond. The
// business name is shown through the one name view (../names/ChainName.tsx).

const C = OPPORTUNITIES.card;

/** What a card shows: the opportunity's words and facts, and what the chain says of it. */
export type CardView = Opportunity & {
  readonly business: string;
  readonly poster: string;
  readonly postedAt: number;
  readonly expiresAt: number;
  readonly height: number;
  readonly status: OpportunityStatus;
  readonly businessName: NameCheck;
};

/** A row as a card shows it: the chain's own members, with the words and facts read back in place of the codes. Null when they do not read. */
export const viewOf = (row: Row): CardView | null => (row.read === null ? null : { ...row.chain, ...row.read, poster: row.chain.key.poster });

export const labels = {
  kind: (k: string) => OPPORTUNITY_KINDS.byKey(k)?.label ?? k,
  direction: (k: string) => OPPORTUNITY_DIRECTIONS.byKey(k)?.label ?? k,
  place: (k: string) => OPPORTUNITY_PLACES.byKey(k)?.label ?? k,
  field: (k: string) => (k === "none" ? OPPORTUNITIES.form.anyField : (FIELDS_OF_WORK.byKey(k)?.label ?? k)),
};

/** The value with its currency, as a card shows it: "$4,000 to $6,500 for the whole job, in US dollars". Null when not shown. */
export function valueText(v: OpportunityValue): string | null {
  if (v.type === "not-shown" || !isAcceptedCurrency(v.currency)) return null;
  const label = VALUE_TYPES.byKey(v.type)?.label ?? "";
  const per = label.charAt(0).toLowerCase() + label.slice(1);
  const money = (units: number) => formatAmount(v.currency as AmountCurrency, units);
  const amount = v.min === v.max ? C.value(money(v.max), per) : v.min === 0 ? C.upTo(money(v.max), per) : C.range(money(v.min), money(v.max), per);
  return CURRENCY.withCurrency(amount, v.currency);
}

function NameMark({ name }: { name: NameCheck }) {
  if (name === "held") return null;
  return (
    <span className="inline-flex min-h-6 items-center gap-1.5 rounded-sm border border-warning px-2 text-step--1 font-medium text-warning">
      <TriangleAlert aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0" />
      {name === "not_held" ? C.nameNotHeld : C.nameUnchecked}
    </span>
  );
}

// Everything a business wrote may be long and unbroken, or written right to left: it may break
// anywhere, and sits in its own direction so the text around it keeps its place.
export function OpportunityCard({ view, showStatus = false, headingLevel = 3, onOpen, openId }: { view: CardView; showStatus?: boolean; headingLevel?: 2 | 3; onOpen?: () => void; openId?: string }) {
  const shown = useShownName(view.business, view.poster);
  const pace = usePace();
  const value = valueText(view.value);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <article className="flex h-full min-h-60 flex-col rounded-md border border-line bg-surface p-5 text-text">
      {/* With a button, the clamp sits inside it: on the heading, its hidden overflow would cut the focus ring. */}
      <Heading dir="auto" className={`${onOpen ? "" : "line-clamp-2 "}text-step-2 font-bold [overflow-wrap:anywhere]`}>
        {onOpen ? (
          <button type="button" id={openId} onClick={onOpen} className="block min-h-11 rounded-sm text-left text-primary underline underline-offset-4 hover:no-underline">
            <span className="line-clamp-2">{view.title}</span>
          </button>
        ) : (
          view.title
        )}
      </Heading>
      <p className={`mt-1 text-muted ${shown.kind === "name" ? "truncate" : "[overflow-wrap:anywhere]"}`}>
        <NameText shown={shown} />
      </p>
      <RefusedLine shown={shown} />
      {view.businessName !== "held" || showStatus ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {showStatus ? <span className="inline-flex min-h-6 items-center rounded-sm border border-line-strong px-2 text-step--1 font-medium text-text">{C.status[view.status]}</span> : null}
          <NameMark name={view.businessName} />
        </div>
      ) : null}
      <p className="mt-3 flex items-start gap-1.5 text-step--1 text-muted">
        <MapPin aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {view.area ? (
            <>
              <bdi dir="auto">{view.area}</bdi>
              {C.placeJoin}
            </>
          ) : null}
          {labels.place(view.place)}
        </span>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Chip>{labels.direction(view.direction)}</Chip>
        <Chip>{labels.kind(view.kind)}</Chip>
        <Chip>{labels.field(view.fieldOfWork)}</Chip>
      </div>
      <p className="mt-3 flex items-start gap-1.5 text-step--1 font-medium">
        <Banknote aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{value ?? C.noValue}</span>
      </p>
      <p className="mt-auto flex items-start gap-1.5 pt-4 text-step--1 text-muted">
        <Clock aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
        <span>
          <Ago at={view.postedAt} height={view.height} render={C.posted} /> · {view.status === "open" ? C.closes(endsIn(view.expiresAt, view.height, pace)) : C.status[view.status]}
        </span>
      </p>
    </article>
  );
}
