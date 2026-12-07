import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import { Mark } from "../brand/Logo";

// The card every account carries: the name, the kind of account, since when. It sits on
// the evergreen surface in both themes, with the tie colour as one thin stripe.

export type CardFace = {
  label: string;
  name: string;
  rows: readonly { term: string; value: string }[];
  bound: string;
};

export function KaluxCard({ card, tag, className = "" }: { card: CardFace; tag?: ReactNode; className?: string }) {
  return (
    <div className={`on-evergreen relative overflow-hidden rounded-lg border border-line p-6 sm:p-7 ${className}`}>
      <div aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-tie" />
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Mark className="h-7 w-auto" />
          <span className="eyebrow">{card.label}</span>
        </div>
        {tag}
      </div>
      <p className="mt-8 font-display text-step-3 font-extrabold tracking-display [overflow-wrap:anywhere]">{card.name}</p>
      <dl className="mt-5 border-t border-line">
        {card.rows.map((row) => (
          <div key={row.term} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
            <dt className="text-step--1 text-muted">{row.term}</dt>
            <dd className="text-right font-medium">{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 inline-flex items-center gap-2 text-step--1 text-muted">
        <Lock aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
        {card.bound}
      </p>
    </div>
  );
}
