"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { normalizeName } from "@kalux/core";
import type { ProfileCard } from "../../directory/card";
import { EmptyState } from "../app/EmptyState";
import { JobsFrame } from "../jobs/JobsFrame";
import { DIRECTORY } from "./copy";
import { BlockTimesProvider } from "../when/When";
import { CardFaceView, DirectoryPageFrame, FailureBanner, NotLive, SampleNotice } from "./parts";
import { useAddress } from "../address/useAddress";
import { DIRECTORY_PATHS } from "./paths";
import { type OneState, useProfileCard } from "./reads";
import { SAMPLE_BUILD, useDirectorySource } from "./source";
import { useShownName } from "../names/ChainName";
import { MarkPanel } from "../marks/MarkPanel";
import { ProfileReviews } from "../reviews/ProfileReviews";
import { CHAIN_NAME } from "../names/copy";

// A profile: an account's card, by its registered name in the address. Anyone can open it. The
// name is checked before anything is read; the card is drawn only when its holder shows it and
// still holds the name. Nothing else about the account is shown, and nothing counts what it does.

/** What a profile shows for a read's state. No reads of its own. */
export function ProfileBody({ state, onRetry }: { state: OneState<ProfileCard>; onRetry: () => void }) {
  if (state.phase === "not_live") return <NotLive title={DIRECTORY.ownCard.notLive.title} line={DIRECTORY.ownCard.notLive.line} />;
  if (state.phase === "failed") {
    return (
      <div className="max-w-2xl">
        <FailureBanner failure={state.failure} onRetry={onRetry} />
      </div>
    );
  }
  if (state.phase === "loading") {
    return (
      <div aria-busy="true" className="min-h-72">
        <p role="status" className="sr-only">
          {DIRECTORY.profile.loading}
        </p>
        <div aria-hidden="true" className="h-64 max-w-md rounded-lg bg-sunk" />
      </div>
    );
  }
  const card = state.value;
  if (card.state === "shown") return <CardFaceView face={card.face} />;
  const words = DIRECTORY.profile.states[card.state];
  return <EmptyState title={words.title} line={words.line} />;
}

// The name after "#" in the address. Another name there (a link, Back, or an edit of the
// address) starts the profile afresh, with nothing kept from the one before.
export function ProfileFromAddress() {
  const address = useAddress();
  if (address === null) return null;
  const parsed = normalizeName(address.get("name") ?? "");
  const name = parsed.ok ? parsed.value : null;
  return <ProfileAt key={name ?? ""} name={name} />;
}

function ProfileAt({ name }: { name: string | null }) {
  const source = useDirectorySource();
  const { state, retry } = useProfileCard(source.chain, name);
  // The heading names the profile only when the app would show the name: a name it keeps back is
  // replaced by its holder's account on the card, once read, where the plain line says why.
  const holder = state.phase === "done" && state.value.state === "shown" ? state.value.face.account : null;
  const shown = useShownName(name ?? "", holder, source.chain);
  if (name === null) return <EmptyState title={DIRECTORY.profile.bad.title} line={DIRECTORY.profile.bad.line} />;
  return (
    <>
      <h1 className="text-step-4 font-extrabold [overflow-wrap:anywhere]">{shown.kind === "name" ? DIRECTORY.profile.heading(name) : CHAIN_NAME.profileHeading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{DIRECTORY.profile.lead}</p>
      <div className="mt-8">
        <BlockTimesProvider chain={source.chain}>
          <ProfileBody state={source.chain === null ? { phase: "loading" } : state} onRetry={retry} />
        </BlockTimesProvider>
        <MarkPanel name={name} account={holder} variant="profile" />
        {source.chain !== null ? <ProfileReviews name={name} chain={source.chain} /> : null}
      </div>
    </>
  );
}

function Profile() {
  return (
    <DirectoryPageFrame>
      {SAMPLE_BUILD ? <SampleNotice /> : null}
      <Link href={DIRECTORY_PATHS.all} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
        <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
        {DIRECTORY.listing.back}
      </Link>
      <Suspense fallback={null}>
        <ProfileFromAddress />
      </Suspense>
    </DirectoryPageFrame>
  );
}

export function ProfilePage() {
  return (
    <JobsFrame>
      <Profile />
    </JobsFrame>
  );
}
