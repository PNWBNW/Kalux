import { KeyRound, Lock, Mail } from "lucide-react";
import { keepTogether } from "./keep_together";

// The two locks, drawn as boxes inside boxes: the lock on Aleo outside, the key only the two
// people hold inside it, and the message at the centre. Under each lock, one line says what it
// is built to hold against: the inner key is made from P-256 and ML-KEM-768 together, so it is
// built to hold against quantum computers; the outer lock is Aleo's own, and is not.

type Props = {
  caption: string;
  outer: string;
  outerNote: string;
  inner: string;
  innerNote: string;
  message: string;
};

const ROW = "flex items-start gap-2.5 text-step--1 font-medium";
const NOTE = "mt-1.5 pl-7 text-step--1 text-muted";

export function TwoLocks({ caption, outer, outerNote, inner, innerNote, message }: Props) {
  return (
    <figure className="m-0">
      <figcaption className="sr-only">{caption}</figcaption>
      <div className="rounded-lg border border-line-strong bg-surface p-3 sm:p-4">
        <p className={ROW}>
          <Lock aria-hidden="true" size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-teal" />
          {outer}
        </p>
        <p className={NOTE}>{keepTogether(outerNote)}</p>
        <div className="mt-3 rounded-md border-2 border-primary p-3 sm:p-4">
          <p className={ROW}>
            <KeyRound aria-hidden="true" size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-teal" />
            {inner}
          </p>
          <p className={NOTE}>{keepTogether(innerNote)}</p>
          <p className="mt-3 flex items-center gap-2.5 rounded-sm bg-sunk px-3 py-3 font-semibold">
            <Mail aria-hidden="true" size={18} strokeWidth={1.75} className="shrink-0" />
            {message}
          </p>
        </div>
      </div>
    </figure>
  );
}
