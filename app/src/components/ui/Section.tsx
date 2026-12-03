import type { ReactNode } from "react";

// A page section: a landmark named by its own heading, with the page's side gutters.
// The heading inside must carry the id `${id}-title`.

type Props = {
  id: string;
  children: ReactNode;
  // Classes for the full-width band (a background, a border).
  band?: string;
  // Classes for the inner column.
  className?: string;
};

export function Section({ id, children, band = "", className = "" }: Props) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`section ${band}`}>
      <div className={`page ${className}`}>{children}</div>
    </section>
  );
}

export function titleId(id: string): string {
  return `${id}-title`;
}
