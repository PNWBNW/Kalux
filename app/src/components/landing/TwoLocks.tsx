import { KeyRound, Lock, Mail, Layers } from "lucide-react";
import { Chip } from "../ui/Tag";

// The two locks, drawn as boxes inside boxes: the message, the key the two people hold,
// the lock on Aleo, and around them the third layer that is planned.

type Props = {
  caption: string;
  third: string;
  outer: string;
  inner: string;
  message: string;
  plannedLabel: string;
};

const ROW = "flex items-start gap-2.5 text-step--1 font-medium";

export function TwoLocks({ caption, third, outer, inner, message, plannedLabel }: Props) {
  return (
    <figure className="m-0">
      <figcaption className="sr-only">{caption}</figcaption>
      <div className="rounded-lg border border-dashed border-line-strong p-3 sm:p-4">
        <p className={`${ROW} text-muted`}>
          <Layers aria-hidden="true" size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" />
          <span>
            {third} <Chip className="ml-1 align-middle">{plannedLabel}</Chip>
          </span>
        </p>
        <div className="mt-3 rounded-md border border-line-strong bg-surface p-3 sm:p-4">
          <p className={ROW}>
            <Lock aria-hidden="true" size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-teal" />
            {outer}
          </p>
          <div className="mt-3 rounded-md border-2 border-primary p-3 sm:p-4">
            <p className={ROW}>
              <KeyRound aria-hidden="true" size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-teal" />
              {inner}
            </p>
            <p className="mt-3 flex items-center gap-2.5 rounded-sm bg-sunk px-3 py-3 font-semibold">
              <Mail aria-hidden="true" size={18} strokeWidth={1.75} className="shrink-0" />
              {message}
            </p>
          </div>
        </div>
      </div>
    </figure>
  );
}
