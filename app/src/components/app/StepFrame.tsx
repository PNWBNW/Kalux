"use client";

import { Check } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { SETUP_STEPS, type SetupStep } from "../../account/setup";
import { STEPS } from "./copy";

// One step of setup: the progress list, then the step's own heading, which takes focus when the
// step changes so a keyboard or screen reader user starts at the top of what is new.

export function StepHeading({ children, id }: { children: ReactNode; id: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: false });
  }, []);
  return (
    <h1 ref={ref} id={id} tabIndex={-1} className="text-step-4 font-extrabold outline-none">
      {children}
    </h1>
  );
}

export function Progress({ step }: { step: SetupStep }) {
  const at = step === "done" ? SETUP_STEPS.length : SETUP_STEPS.indexOf(step);
  return (
    <nav aria-label={STEPS.label}>
      <ol className="flex flex-wrap gap-x-4 gap-y-2 text-step--1">
        {SETUP_STEPS.map((s, i) => {
          const done = i < at;
          const current = i === at;
          return (
            <li key={s} aria-current={current ? "step" : undefined} className={`flex items-center gap-2 ${current ? "font-semibold text-text" : "text-muted"}`}>
              <span
                aria-hidden="true"
                className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-step--2 ${done ? "border-primary bg-primary text-on-primary" : current ? "border-primary text-primary" : "border-line-strong"}`}
              >
                {done ? <Check size={14} strokeWidth={2} /> : i + 1}
              </span>
              <span>
                {STEPS.names[s]}
                {done ? <span className="sr-only">, {STEPS.done}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function StepFrame({ step, children }: { step: SetupStep; children: ReactNode }) {
  return (
    <div className="page py-8 lg:py-12">
      <Progress step={step} />
      <div className="mt-8 max-w-2xl">{children}</div>
    </div>
  );
}
