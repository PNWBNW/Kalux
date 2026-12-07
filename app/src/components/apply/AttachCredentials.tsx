"use client";

// Credentials in a job application (slice C6), both sides. The applicant picks kept credentials to
// attach (at most four) and the fields of each; every one goes bound to this account. The page
// shows what each takes of the one signed record, what to leave off when the application does not
// fit, and the business's own check run on the very credentials that will go. The business sees
// each credential on an application it received checked by the same reader as the Check page,
// against the account that sent the application; one bound to another account, or to none, is set
// apart. Nothing here writes, signs or sends: the Apply panel's Send does, through the model.

import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { CREDENTIAL_FIELDS, type CredentialKind, MAX_APPLICATION_CREDENTIALS, type ResumeFact } from "@kalux/core";
import { type CredentialPick, type KeptToAttach, repeatsOf } from "../../apply/credentials";
import type { Room } from "../../apply/room";
import type { Received } from "../../apply/view";
import type { ReaderOutcome } from "../../credentials/reader";
import { CheckField } from "../app/Field";
import { valueText } from "../credentials/CredentialsPages";
import { ReaderReport } from "../credentials/HeldPages";
import { kindLabel } from "../credentials/copy";
import { HELD_PATHS } from "../credentials/held_copy";
import { ChainName } from "../names/ChainName";
import { factLabel } from "../resume/parts";
import { APPLY_CREDENTIALS } from "./credentials_copy";
import type { ApplyModel } from "./model";

const C = APPLY_CREDENTIALS;
const LINK = "mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";

/** The places of a kind's fields: 1 to its last (place 0, the kind, always goes). */
const placesOf = (kind: CredentialKind) => CREDENTIAL_FIELDS[kind].map((field, i) => ({ place: i + 1, field }));

/**
 * The fields ticked when a credential is first attached: every filled field but the summary, the
 * longest; the summary when it is the only one filled; the first field when none is.
 */
export function defaultPlaces(k: Pick<KeptToAttach, "kind" | "facts">): number[] {
  const places = placesOf(k.kind);
  const filled = places.filter(({ field }) => (k.facts.fields[field.name] ?? "") !== "");
  const short = filled.filter(({ field }) => field.name !== "summary").map((p) => p.place);
  if (short.length > 0) return short;
  if (filled.length > 0) return filled.map((p) => p.place);
  return [1];
}

/** A credential as one line: its kind and who issued it. */
function CredentialLine({ k }: { k: Pick<KeptToAttach, "kind" | "issuer" | "issuerName"> }) {
  return (
    <>
      {kindLabel(k.kind)}, {C.from.toLowerCase()} <ChainName name={k.issuerName} account={k.issuer} />
    </>
  );
}

/**
 * Picking credentials to attach: each kept credential with "Attach this credential" and, once
 * attached, the fields to show and the bytes it takes. A fifth cannot be ticked; the line under it
 * says why, and the box stays reachable by keyboard so the line is read with it.
 */
export function AttachCredentials({
  id,
  kept,
  damaged,
  picks,
  sizes,
  onChange,
}: {
  id: string;
  kept: readonly KeptToAttach[];
  /** The credentials collection did not read: none can be attached, and the panel says so in place of "none kept". */
  damaged: boolean;
  picks: readonly CredentialPick[];
  /** The bytes each attached credential takes, by its reference; absent while it is being made. */
  sizes: ReadonlyMap<string, number>;
  onChange: (next: readonly CredentialPick[]) => void;
}) {
  const full = picks.length >= MAX_APPLICATION_CREDENTIALS;
  return (
    <fieldset aria-describedby={`${id}-creds-hint ${id}-creds-bound`}>
      <legend className="font-semibold text-text">{C.legend}</legend>
      <p id={`${id}-creds-hint`} className="mt-1 max-w-text text-step--1 text-muted">
        {C.hint(MAX_APPLICATION_CREDENTIALS)}
      </p>
      <p id={`${id}-creds-bound`} className="mt-2 max-w-text text-step--1 text-muted">
        {C.bound}
      </p>
      {damaged ? (
        <p role="status" className="mt-3 max-w-text text-step--1 font-medium text-danger">
          {C.damaged}
        </p>
      ) : kept.length === 0 ? (
        <div className="mt-3">
          <p className="max-w-text text-step--1 text-muted">{C.none}</p>
          <Link href={HELD_PATHS.mine} className={LINK}>
            {C.toCredentials}
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-2 text-step--1 font-medium text-text">{C.count(picks.length, MAX_APPLICATION_CREDENTIALS)}</p>
          <ul className="mt-3 grid gap-3">
            {kept.map((k) => {
              const pick = picks.find((p) => p.ref === k.ref) ?? null;
              const base = `${id}-cred-${k.ref}`;
              const blocked = pick === null && full;
              const toggle = (place: number, on: boolean) => {
                if (!pick) return;
                const chosen = on ? [...new Set([...pick.chosen, place])].sort((a, b) => a - b) : pick.chosen.filter((p) => p !== place);
                onChange(picks.map((p) => (p.ref === k.ref ? { ref: k.ref, chosen } : p)));
              };
              const size = sizes.get(k.ref);
              return (
                <li key={k.ref} className="min-w-0 rounded-md border border-line bg-surface p-4">
                  <p className="font-bold text-text">{kindLabel(k.kind)}</p>
                  <p className="mt-1 text-step--1 text-muted [overflow-wrap:anywhere]">
                    {C.from} <ChainName name={k.issuerName} account={k.issuer} />
                  </p>
                  <CheckField
                    className="mt-3"
                    id={`${base}-attach`}
                    label={C.attach}
                    hint={blocked ? C.full(MAX_APPLICATION_CREDENTIALS) : C.attachHint}
                    checked={pick !== null}
                    // Not `disabled`: a disabled box is skipped by Tab, and its line would go unread.
                    aria-disabled={blocked ? true : undefined}
                    onChange={(e) => {
                      if (blocked) return;
                      onChange(e.target.checked ? [...picks, { ref: k.ref, chosen: defaultPlaces(k) }] : picks.filter((p) => p.ref !== k.ref));
                    }}
                  />
                  {pick ? (
                    <fieldset className="mt-4 border-t border-line pt-3" aria-describedby={`${base}-fields-hint`}>
                      <legend className="sr-only">{C.fieldsLegend}</legend>
                      <p className="font-semibold text-text" aria-hidden="true">
                        {C.fieldsLegend}
                      </p>
                      <p id={`${base}-fields-hint`} className="mt-1 max-w-text text-step--1 text-muted">
                        {C.fieldsHint}
                      </p>
                      <div className="mt-3 grid gap-3">
                        {placesOf(k.kind).map(({ place, field }) => {
                          const value = k.facts.fields[field.name] ?? "";
                          return (
                            <CheckField
                              key={place}
                              id={`${base}-place-${place}`}
                              label={field.label}
                              hint={value === "" && field.name !== "to" ? C.emptyValue : valueText(field, value)}
                              checked={pick.chosen.includes(place)}
                              onChange={(e) => toggle(place, e.target.checked)}
                            />
                          );
                        })}
                      </div>
                      <p className={`mt-3 text-step--1 ${pick.chosen.length === 0 ? "font-medium text-danger" : "text-muted"}`}>
                        {pick.chosen.length === 0 ? C.noFields : size === undefined ? C.making : C.takes(size)}
                      </p>
                    </fieldset>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 max-w-text text-step--1 text-muted">{C.ceiling(MAX_APPLICATION_CREDENTIALS)}</p>
        </>
      )}
    </fieldset>
  );
}

/**
 * What to leave off when the application does not fit one signed record: any one of the items, or
 * all of them together, each named as the page lists it. Null when it fits.
 */
export function DropLine({
  room,
  picks,
  kept,
  facts,
}: {
  room: Room | null;
  picks: readonly CredentialPick[];
  kept: readonly KeptToAttach[];
  facts: readonly ResumeFact[];
}) {
  if (!room || room.left >= 0) return null;
  const drop = room.drop;
  const items: { key: string; line: ReactNode }[] = (drop?.items ?? []).flatMap((item) => {
    if (item.kind === "fact") {
      const fact = facts[item.index];
      return fact ? [{ key: `fact-${item.index}`, line: <>{C.drop.fact} <span dir="auto">{factLabel(fact)}</span></> }] : [];
    }
    const pick = picks[item.index];
    const k = pick ? kept.find((x) => x.ref === pick.ref) : undefined;
    return k ? [{ key: `cred-${k.ref}`, line: <>{C.drop.credential} <CredentialLine k={k} /></> }] : [];
  });
  return (
    <div className="mt-2">
      <p className="font-medium">{C.drop.over(-room.left)}</p>
      {drop === null || items.length === 0 ? (
        <p className="mt-1">{C.drop.noteOnly}</p>
      ) : (
        <>
          <p className="mt-1">{drop.kind === "any" ? C.drop.any : C.drop.all}</p>
          <ul className="mt-1 grid list-disc gap-1 pl-5 [overflow-wrap:anywhere]">
            {items.map((i) => (
              <li key={i.key}>{i.line}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** One reader's report per credential, numbered, with the failed line under one that failed. */
function Reports({ outcomes, of, failedLine }: { outcomes: readonly { outcome: ReaderOutcome; place: number }[]; of: number; failedLine?: string }) {
  return (
    <ol className="grid gap-6">
      {outcomes.map(({ outcome, place }) => (
        <li key={place} className="min-w-0 rounded-md border border-line bg-bg p-4">
          <p className="mb-3 text-step--2 font-semibold tracking-[0.12em] text-muted uppercase">{C.preview.item(place, of)}</p>
          <ReaderReport outcome={outcome} headingLevel={4} />
          {failedLine && outcome.state !== "checked" ? <p className="mt-2 max-w-text text-step--1 text-muted">{failedLine}</p> : null}
        </li>
      ))}
    </ol>
  );
}

/** The business's own check of the credentials that will go, run before sending: what the business will see. */
export function CredentialsPreview({ id, count, outcomes }: { id: string; count: number; outcomes: readonly ReaderOutcome[] | null }) {
  if (count === 0) return null;
  return (
    <section aria-labelledby={`${id}-creds-reader`} className="mt-6 rounded-md border border-line bg-bg p-4">
      <h3 id={`${id}-creds-reader`} className="text-step-1 font-bold">
        {C.preview.heading}
      </h3>
      <p className="mt-1 max-w-text text-step--1 text-muted">{C.preview.text}</p>
      <div className="mt-4">
        {outcomes === null ? (
          <p role="status" className="text-step--1 text-muted" aria-busy="true">
            {C.preview.checking}
          </p>
        ) : (
          <Reports outcomes={outcomes.map((outcome, i) => ({ outcome, place: i + 1 }))} of={outcomes.length} />
        )}
      </div>
    </section>
  );
}

const setApart = (o: ReaderOutcome) => o.state === "checked" && o.words.setApart;

/**
 * The credentials attached to one application received, each checked against the account that
 * sent it: those checked first, then those set apart. The rest of the application reads either way.
 */
export function ReceivedCredentials({ row, model }: { row: Received; model: ApplyModel }) {
  const preset = model.checked?.[row.conversationId] ?? null;
  const list = row.credentials;
  const sender = row.sender;
  // The list's contents and the sender: the same credentials from the same account are checked once,
  // even when the page reads its data again (Check for applications) and hands a new array.
  const key = `${sender ?? ""} ${JSON.stringify(list)}`;
  const [checked, setChecked] = useState<{ key: string; list: readonly ReaderOutcome[] } | null>(() => (preset ? { key, list: preset } : null));
  const check = model.checkCredentials;
  useEffect(() => {
    if (preset !== null || list.length === 0 || checked?.key === key) return;
    let stop = false;
    check(list, sender)
      .then((o) => {
        if (!stop) setChecked({ key, list: o });
      })
      .catch(() => {
        if (!stop) setChecked({ key, list: list.map(() => ({ state: "unknown", reason: "unreadable" }) as const) });
      });
    return () => {
      stop = true;
    };
    // `key` stands for the list's contents and the sender.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, check, preset]);
  const outcomes = preset ?? (checked?.key === key ? checked.list : null);

  if (list.length === 0) return <p className="mt-2 text-muted">{C.received.none}</p>;
  if (outcomes === null) {
    return (
      <p role="status" aria-busy="true" className="mt-2 text-step--1 text-muted">
        {C.received.checking}
      </p>
    );
  }
  const repeats = repeatsOf(outcomes);
  const numbered = outcomes.map((outcome, i) => ({ outcome, place: i + 1, first: repeats[i] ?? null }));
  const once = numbered.filter((x) => x.first === null);
  const main = once.filter((x) => !setApart(x.outcome));
  const apart = once.filter((x) => setApart(x.outcome));
  const repeated = numbered.filter((x) => x.first !== null);
  return (
    <div className="mt-3">
      <p className="mb-4 max-w-text text-step--1 text-muted">{C.received.text}</p>
      {main.length > 0 ? <Reports outcomes={main} of={outcomes.length} failedLine={C.received.failed} /> : null}
      {apart.length > 0 ? (
        <div className={`${main.length > 0 ? "mt-6 " : ""}rounded-md border border-dashed border-warning p-4`}>
          <p className="font-semibold text-text">{C.received.setApartHeading}</p>
          <p className="mt-1 mb-4 max-w-text text-step--1 text-muted">{C.received.setApartText}</p>
          <Reports outcomes={apart} of={outcomes.length} />
        </div>
      ) : null}
      {repeated.length > 0 ? (
        <div className={`${main.length + apart.length > 0 ? "mt-6 " : ""}rounded-md border border-dashed border-warning p-4`}>
          <p className="font-semibold text-text">{C.received.repeatedHeading}</p>
          <ul className="mt-2 grid list-disc gap-1 pl-5 text-step--1 text-muted">
            {repeated.map((x) => (
              <li key={x.place}>{C.received.repeated(x.place, outcomes.length, x.first as number)}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
