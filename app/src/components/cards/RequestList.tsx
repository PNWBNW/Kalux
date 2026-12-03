import { EyeOff, MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { Chip } from "../ui/Tag";

// The requests a business can read: the ones in its own field. Each row shows the words
// and the area, never who the customer is.

export type RequestRow = { words: string; area: string };

type Props = {
  title: string;
  field: string;
  hidden: string;
  rows: readonly RequestRow[];
  // What a business can do with a row. Shown as labels when the list is an example.
  actions: readonly string[];
  tag?: ReactNode;
  className?: string;
};

export function RequestList({ title, field, hidden, rows, actions, tag, className = "" }: Props) {
  return (
    <div className={`overflow-hidden rounded-lg border border-line bg-surface text-text ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-step-1 font-bold">{title}</h3>
          <Chip>{field}</Chip>
        </div>
        {tag}
      </div>
      <ul>
        {rows.map((row) => (
          <li
            key={row.words}
            className="grid gap-4 border-b border-line px-5 py-5 last:border-b-0 sm:px-6 md:grid-cols-[1fr_auto] md:items-center md:gap-8"
          >
            <div>
              <p className="text-step-1">{row.words}</p>
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-step--1 text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
                  {row.area}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <EyeOff aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0" />
                  {hidden}
                </span>
              </div>
            </div>
            <div aria-hidden="true" className="flex gap-2">
              {actions.map((action, index) => (
                <span
                  key={action}
                  className={`inline-flex min-h-9 items-center rounded-md px-4 text-step--1 font-semibold ${
                    index === 0 ? "bg-sunk text-text" : "border border-line text-muted"
                  }`}
                >
                  {action}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
