"use client";

import Link from "next/link";
import { useState } from "react";
import { type OwnCard, issueCard, setCardShown } from "../../directory/card";
import type { WriteOutcome } from "../../directory/writes";
import { EmptyState } from "../app/EmptyState";
import { Banner, RadioGroup } from "../app/Field";
import { JobsFrame } from "../jobs/JobsFrame";
import { Button } from "../ui/Button";
import { SampleTag } from "../ui/Tag";
import { DIRECTORY } from "./copy";
import { BlockTimesProvider } from "../when/When";
import { useDirectoryModel } from "./model";
import { CardFaceView, DirectoryPageFrame, DirectoryTabs, FailureBanner, NotLive, OutcomeBanner, SampleNotice } from "./parts";
import { profileHref } from "./paths";
import { type OneState, useOwnCard } from "./reads";
import { SAMPLE_BUILD } from "./source";
import { walletBlock } from "./YourListingsPage";

// The account's own card: issuing it once the account's name is registered, and showing or hiding
// it. Each is public and permanent, and the page says so before anything is signed.

export type CardBodyProps = {
  readonly state: OneState<OwnCard>;
  readonly onRetry: () => void;
  readonly blocked: string | null;
  readonly busy: boolean;
  readonly onIssue: (shown: boolean) => void;
  readonly onSwitch: (shown: boolean) => void;
  readonly name: string | null;
};

/** What the card page shows for a read's state. No reads of its own. */
export function CardBody({ state, onRetry, blocked, busy, onIssue, onSwitch, name }: CardBodyProps) {
  const [start, setStart] = useState<"shown" | "hidden">("shown");
  if (state.phase === "not_live") return <NotLive title={DIRECTORY.ownCard.notLive.title} line={DIRECTORY.ownCard.notLive.line} />;
  if (state.phase === "failed") return <FailureBanner failure={state.failure} onRetry={onRetry} />;
  if (state.phase === "loading") {
    return (
      <div aria-busy="true" className="min-h-72">
        <p role="status" className="sr-only">
          {DIRECTORY.ownCard.loading}
        </p>
        <div aria-hidden="true" className="h-64 max-w-md rounded-lg bg-sunk" />
      </div>
    );
  }
  const card = state.value;
  if (card.state === "no_name") return <EmptyState title={DIRECTORY.ownCard.noName.title} line={DIRECTORY.ownCard.noName.line} />;
  const note = (
    <Banner kind="info">
      <p>{DIRECTORY.ownCard.publicNote}</p>
    </Banner>
  );
  if (card.state === "none") {
    return (
      <div className="max-w-2xl space-y-6">
        <p className="font-semibold">{DIRECTORY.ownCard.none}</p>
        {card.earlier ? <p className="text-step--1 text-muted">{DIRECTORY.ownCard.earlier}</p> : null}
        <RadioGroup
          name="card-start"
          legend={DIRECTORY.ownCard.startLegend}
          options={[
            { value: "shown", label: DIRECTORY.ownCard.startShown },
            { value: "hidden", label: DIRECTORY.ownCard.startHidden },
          ]}
          value={start}
          onChange={setStart}
        />
        {note}
        {blocked ? <p className="text-step--1 font-medium">{blocked}</p> : null}
        <Button disabled={blocked !== null} aria-busy={busy ? true : undefined} aria-disabled={busy ? true : undefined} onClick={() => (busy ? undefined : onIssue(start === "shown"))}>
          {busy ? DIRECTORY.ownCard.issuing : DIRECTORY.ownCard.issue}
        </Button>
      </div>
    );
  }
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
      <CardFaceView face={card.face} />
      <div className="max-w-2xl space-y-6">
        <p className="font-semibold">{card.shown ? DIRECTORY.ownCard.isShown : DIRECTORY.ownCard.isHidden}</p>
        {note}
        {blocked ? <p className="text-step--1 font-medium">{blocked}</p> : null}
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" disabled={blocked !== null} aria-busy={busy ? true : undefined} aria-disabled={busy ? true : undefined} onClick={() => (busy ? undefined : onSwitch(!card.shown))}>
            {busy ? DIRECTORY.ownCard.switching : card.shown ? DIRECTORY.ownCard.hide : DIRECTORY.ownCard.show}
          </Button>
          {name ? (
            <Link href={profileHref(name)} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
              {DIRECTORY.ownCard.profile}
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Card() {
  const model = useDirectoryModel();
  const { source, deps, linked, name, role } = model;
  const [version, setVersion] = useState(0);
  const { state, retry } = useOwnCard(source.chain, name, linked, version);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ result: WriteOutcome<string>; done: string } | null>(null);

  async function run(write: () => Promise<WriteOutcome<string>>, done: string) {
    if (!deps) return;
    setBusy(true);
    setOutcome(null);
    try {
      const result = await write();
      setOutcome({ result, done });
      if (result.state === "done") setVersion((v) => v + 1);
    } finally {
      setBusy(false);
    }
  }

  const me = { name, linked };
  return (
    <DirectoryPageFrame>
      {role ? <DirectoryTabs business={role === "business"} /> : null}
      {SAMPLE_BUILD ? <SampleNotice /> : null}
      <h1 className="text-step-4 font-extrabold">{DIRECTORY.ownCard.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{DIRECTORY.ownCard.lead}</p>
      {model.sample ? (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-step--1 text-muted">
          <SampleTag label={DIRECTORY.sample.tag} />
          {DIRECTORY.yours.sampleAccount}
        </p>
      ) : null}
      {outcome ? (
        <div className="mt-6 max-w-2xl">
          <OutcomeBanner outcome={outcome.result} done={outcome.done} />
        </div>
      ) : null}
      <div className="mt-8">
        <BlockTimesProvider chain={source.chain}>
          <CardBody
            state={source.chain === null ? { phase: "loading" } : state}
            onRetry={retry}
            blocked={walletBlock(model)}
            busy={busy}
            name={name}
            onIssue={(shown) => void run(() => (deps ? issueCard(deps, me, shown) : Promise.resolve({ state: "not_live" })), DIRECTORY.outcome.issued)}
            onSwitch={(shown) => void run(() => (deps ? setCardShown(deps, me, shown) : Promise.resolve({ state: "not_live" })), shown ? DIRECTORY.outcome.shown : DIRECTORY.outcome.hidden)}
          />
        </BlockTimesProvider>
      </div>
    </DirectoryPageFrame>
  );
}

export function CardPage() {
  return (
    <JobsFrame needsAccount>
      <Card />
    </JobsFrame>
  );
}
