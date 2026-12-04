"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { Role } from "@kalux/vault";
import { DOOR_ORDER } from "../../account/doors";
import { DOORS, DOOR_STEP } from "./copy";
import { StepHeading } from "./StepFrame";

// The first question: which of the three you are. Three buttons of equal weight, in a fixed order;
// none is ranked above another by colour. The door you picked is marked as current.

export function DoorButton({ role, current, onPick }: { role: Role; current: boolean; onPick: (role: Role) => void }) {
  const door = DOORS[role];
  return (
    <button
      type="button"
      onClick={() => onPick(role)}
      aria-pressed={current ? true : undefined}
      className="group flex h-full w-full cursor-pointer items-start justify-between gap-4 rounded-md border border-line-strong bg-surface p-4 text-left text-text transition-colors hover:border-primary aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary sm:p-5"
    >
      <span className="flex flex-col gap-1.5">
        <span className="font-display text-step-2 font-bold tracking-display">{door.title}</span>
        <span className="text-pretty text-muted">{door.line}</span>
      </span>
      <span
        aria-hidden="true"
        className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line text-primary transition-[transform,background-color,color,border-color] group-hover:translate-x-1 group-hover:border-primary group-hover:bg-primary group-hover:text-on-primary"
      >
        <ArrowRight size={18} strokeWidth={1.75} />
      </span>
    </button>
  );
}

export function DoorStep({ current, onPick }: { current: Role | null; onPick: (role: Role) => void }) {
  return (
    <section aria-labelledby="door-title">
      <StepHeading id="door-title">{DOOR_STEP.heading}</StepHeading>
      <p className="mt-4 max-w-lead text-step-1 text-muted">{DOOR_STEP.text}</p>
      <ul aria-label={DOOR_STEP.doorsLabel} className="mt-8 grid gap-3">
        {DOOR_ORDER.map((role) => (
          <li key={role}>
            <DoorButton role={role} current={current === role} onPick={onPick} />
          </li>
        ))}
      </ul>
      <p className="mt-8 text-muted">
        {DOOR_STEP.haveAccount}{" "}
        <Link href="/login/" className="font-semibold text-primary underline underline-offset-4">
          {DOOR_STEP.logIn}
        </Link>
      </p>
    </section>
  );
}
