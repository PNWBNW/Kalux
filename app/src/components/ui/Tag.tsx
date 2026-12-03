import { Check, Eye, Globe, Hammer, Lock } from "lucide-react";
import type { ReactNode } from "react";

// Small labels. A chip names a property of the thing it sits on; the others each have
// one fixed job, so the same words always look the same wherever they appear.

const CHIP = "inline-flex min-h-6 items-center gap-1.5 rounded-sm px-2 text-step--1 font-medium";

export function Chip({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`${CHIP} bg-sunk text-text ${className}`}>{children}</span>;
}

// Marks an example. Until there are real listings, every example on a page carries one.
export function SampleTag({ label, className = "" }: { label: string; className?: string }) {
  return (
    <span
      className={`inline-flex min-h-6 items-center rounded-sm border border-dashed border-line-strong px-2 text-step--2 font-semibold uppercase tracking-[0.12em] text-text ${className}`}
    >
      {label}
    </span>
  );
}

// Marks something that is described on the page and not built yet (rule K-04).
export function StateTag({ label, className = "" }: { label: string; className?: string }) {
  return (
    <span className={`${CHIP} border border-line-strong text-text ${className}`}>
      <Hammer aria-hidden="true" size={14} strokeWidth={1.75} />
      {label}
    </span>
  );
}

export type Visibility = "public" | "shown" | "private";

const VISIBILITY_ICON = { public: Globe, shown: Eye, private: Lock } as const;

// Says who can see the thing it sits beside: "Public", "Only you", "Shown to: ...".
export function VisibilityTag({ kind, label }: { kind: Visibility; label: string }) {
  const Icon = VISIBILITY_ICON[kind];
  return (
    <span className={`${CHIP} border border-line text-text`}>
      <Icon aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0" />
      {label}
    </span>
  );
}

// A status in words with a mark beside it, never colour alone.
export function StatusTag({ label }: { label: string }) {
  return (
    <span className={`${CHIP} border border-line text-success`}>
      <Check aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0" />
      {label}
    </span>
  );
}
