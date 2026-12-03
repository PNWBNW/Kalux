import { EyeOff, MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { Chip } from "../ui/Tag";

// The requests a business can read: the ones in its own field. Each row shows the words
// and the area, never who the customer is. This is a picture of the list, so it holds
// nothing that looks like a control: what a business can do is said in words at the foot.

export type RequestRow = { words: string; area: string };

type Props = {
  title: string;
  field: string;
  hidden: string;
  rows: readonly RequestRow[];
  // One line under the rows, such as what a business can do with a request.
  note?: string;
  tag?: ReactNode;
  className?: string;
};

export function RequestList({ title, field, hidden, rows, note, tag, className = "" }: Props) {
  return (
    <div className={`overflow-hidden rounded-lg border border-line bg-surface text-text ${className}`}>
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h3 className="text-step-1 font-bold">{title}</h3>
          <Chip>{field}</Chip>
        </div>
        {tag ? <div className="shrink-0">{tag}</div> : null}
      </div>
      <ul>
        {rows.map((row) => (
          <li key={row.words} className="border-b border-line px-5 py-5 last:border-b-0 sm:px-6">
            <p className="max-w-text text-step-1">{row.words}</p>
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
          </li>
        ))}
      </ul>
      {note ? <p className="border-t border-line px-5 py-4 text-step--1 text-muted sm:px-6">{note}</p> : null}
    </div>
  );
}
