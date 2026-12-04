import { Hammer } from "lucide-react";
import type { ReactNode } from "react";

// What a place is for while there is nothing in it: what will be here, and why there is nothing
// yet. Marked "Being built" when it waits on something not built (rule K-04).
export function EmptyState({ title, line, tag, children }: { title: string; line?: string; tag?: string; children?: ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-line-strong bg-surface p-5 sm:p-6">
      {tag ? (
        <p className="mb-3 inline-flex min-h-6 items-center gap-1.5 rounded-sm border border-line-strong px-2 text-step--1 font-medium">
          <Hammer aria-hidden="true" size={14} strokeWidth={1.75} />
          {tag}
        </p>
      ) : null}
      <p className="font-semibold text-text">{title}</p>
      {line ? <p className="mt-1 max-w-text text-step--1 text-muted">{line}</p> : null}
      {children}
    </div>
  );
}
