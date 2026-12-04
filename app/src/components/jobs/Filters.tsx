"use client";

import { useId } from "react";
import { FIELDS_OF_WORK, JOB_KINDS, PLACE_TYPES } from "@kalux/core";
import { CheckField, SelectField } from "../app/Field";
import { Button } from "../ui/Button";
import { type Filters, NO_FILTERS, isFiltered } from "./board";
import { JOBS } from "./copy";

// The filters, in one row above the list: kind of work, where, field of work, pay shown only.
// They sort through the postings already read; the note under them says so.

export function FilterBar({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  const id = useId();
  const set = (part: Partial<Filters>) => onChange({ ...value, ...part });
  return (
    <section aria-labelledby={`${id}-label`} className="rounded-md border border-line bg-surface p-4">
      <h2 id={`${id}-label`} className="sr-only">
        {JOBS.filters.label}
      </h2>
      <div className="grid items-end gap-4 sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto_auto]">
        <SelectField id={`${id}-kind`} label={JOBS.filters.jobKind} value={value.jobKind} onChange={(e) => set({ jobKind: e.target.value as Filters["jobKind"] })}>
          <option value="">{JOBS.filters.any}</option>
          {JOB_KINDS.entries.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </SelectField>
        <SelectField id={`${id}-place`} label={JOBS.filters.placeType} value={value.placeType} onChange={(e) => set({ placeType: e.target.value as Filters["placeType"] })}>
          <option value="">{JOBS.filters.any}</option>
          {PLACE_TYPES.entries.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </SelectField>
        <SelectField id={`${id}-field`} label={JOBS.filters.fieldOfWork} value={value.fieldOfWork} onChange={(e) => set({ fieldOfWork: e.target.value as Filters["fieldOfWork"] })}>
          <option value="">{JOBS.filters.any}</option>
          {FIELDS_OF_WORK.entries
            .filter((f) => f.key !== "none")
            .map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
        </SelectField>
        <CheckField id={`${id}-pay`} label={JOBS.filters.payShown} className="flex min-h-11 items-center" checked={value.payShown} onChange={(e) => set({ payShown: e.target.checked })} />
        <Button variant="quiet" className="justify-start px-0 lg:px-2" disabled={!isFiltered(value)} onClick={() => onChange(NO_FILTERS)}>
          {JOBS.filters.clear}
        </Button>
      </div>
      <p className="mt-3 text-step--1 text-muted">{JOBS.filters.note}</p>
    </section>
  );
}
