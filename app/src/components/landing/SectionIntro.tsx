import type { ReactNode } from "react";
import { StateTag } from "../ui/Tag";

// The head of a section: the eyebrow with its state beside it, the heading, the text.
type Props = {
  titleId: string;
  eyebrow?: string;
  state?: string;
  heading: string;
  children?: ReactNode;
  className?: string;
};

export function SectionIntro({ titleId, eyebrow, state, heading, children, className = "" }: Props) {
  return (
    <div className={className}>
      {eyebrow || state ? (
        <div className="flex flex-wrap items-center gap-3">
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          {state ? <StateTag label={state} /> : null}
        </div>
      ) : null}
      <h2 id={titleId} className="mt-4 text-step-4 font-extrabold">
        {heading}
      </h2>
      {children ? <div className="mt-5 max-w-prose text-step-1 text-muted">{children}</div> : null}
    </div>
  );
}
