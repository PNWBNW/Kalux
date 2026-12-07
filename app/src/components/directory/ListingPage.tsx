"use client";

import { ArrowLeft, Globe, MessageSquare } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, Suspense, useMemo, useState } from "react";
import { LETTERS_PROGRAM, NAMES_PROGRAM } from "@kalux/chain";
import { useShield, useWrite } from "@kalux/wallet";
import { type ProfileCard } from "../../directory/card";
import { type ContactOutcome, contactBusiness } from "../../directory/contact";
import { type ListingQuery, type OneListing, type ReadListing, parseListingQuery } from "../../directory/directory";
import { useAddress } from "../address/useAddress";
import type { Deps } from "../../messages/service";
import { lettersPort } from "../../messages/wallet_port";
import { chainLookup } from "../../messages/names_lookup";
import { PATHS } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { useAccount } from "../app/session";
import { Ago, BlockTimesProvider } from "../when/When";
import { WHEN } from "../when/copy";
import { JobsFrame } from "../jobs/JobsFrame";
import { threadHref } from "../messages/copy";
import { programOpen } from "../messages/model";
import { Button, buttonClass } from "../ui/Button";
import { DIRECTORY } from "./copy";
import { CardFaceView, DirectoryPageFrame, FailureBanner, NotLive, SampleNotice, StatusMark, TakingMark, fieldLabel } from "./parts";
import { DIRECTORY_PATHS, profileHref } from "./paths";
import { type OneState, useListing, useProfileCard } from "./reads";
import { SAMPLE_BUILD, useDirectorySource } from "./source";
import { NameText, RefusedLine, useShownName } from "../names/ChainName";
import { MarkPanel } from "../marks/MarkPanel";

// One listing, by the account that published it and its id in the address. Anyone can open it.
// The address is checked before anything is read; a removed listing is never shown. The business's
// card is drawn only when its holder shows it and still holds the name. "Contact" starts a
// conversation through the messages slice.

function Fact({ term, children, dir }: { term: string; children: ReactNode; dir?: "auto" }) {
  return (
    <div className="border-t border-line py-3 sm:grid sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="text-step--1 font-semibold text-muted">{term}</dt>
      <dd dir={dir} className="mt-1 min-w-0 [overflow-wrap:anywhere] sm:mt-0">
        {children}
      </dd>
    </div>
  );
}

export type ContactState = "logged_out" | "no_name" | "not_open" | "ready";

/** The contact part: what it does, and the button or why there is none. No reads of its own. */
export function ContactArea({ state, onContact, busy, outcome }: { state: ContactState; onContact: () => void; busy: boolean; outcome: ContactOutcome | null }) {
  return (
    <section aria-labelledby="contact-title" className="max-w-2xl rounded-md border border-line bg-surface p-5">
      <h2 id="contact-title" className="text-step-2 font-bold">
        {DIRECTORY.contact.heading}
      </h2>
      {state === "logged_out" ? (
        <Link href={PATHS.login} className={buttonClass("primary", "medium", "mt-4")}>
          {DIRECTORY.contact.logIn}
        </Link>
      ) : state === "no_name" ? (
        <p className="mt-2 text-step--1 text-muted">{DIRECTORY.contact.noName}</p>
      ) : state === "not_open" ? (
        <p className="mt-2 text-step--1 text-muted">{DIRECTORY.contact.notOpen}</p>
      ) : (
        <>
          <p className="mt-2 max-w-text text-step--1 text-muted">{DIRECTORY.contact.line}</p>
          <Button className="mt-4" aria-busy={busy ? true : undefined} aria-disabled={busy ? true : undefined} onClick={() => (busy ? undefined : onContact())}>
            <MessageSquare aria-hidden="true" size={18} strokeWidth={1.75} />
            {busy ? DIRECTORY.contact.starting : DIRECTORY.contact.button}
          </Button>
        </>
      )}
      {outcome && !outcome.ok ? (
        <div className="mt-4">
          <Banner kind="warning" title={DIRECTORY.contact.reasons[outcome.reason]} />
        </div>
      ) : null}
    </section>
  );
}

/** The business's card, as the listing shows it: drawn only when shown and held; otherwise nothing but a quiet line. */
export function ListingCardPart({ state }: { state: OneState<ProfileCard> }) {
  if (state.phase !== "done") return null;
  const card = state.value;
  if (card.state !== "shown") return null;
  return (
    <section aria-labelledby="business-card-title" className="min-w-0">
      <h2 id="business-card-title" className="text-step-3 font-bold">
        {DIRECTORY.listing.cardHeading}
      </h2>
      <div className="mt-4">
        <CardFaceView face={card.face} />
      </div>
    </section>
  );
}

/** A listing that was read, every fact of it. */
export function ListingDetail({ item, height, contact, card }: { item: ReadListing; height: number; contact: ReactNode; card: ReactNode }) {
  const l = item.listing;
  // The name links to a profile only while the account that published the listing holds it there:
  // once it does not, the profile is someone else's, and a link would put these words next to their card.
  // A name this app keeps back is not shown as a name, and links to no profile by it.
  const shown = useShownName(l.business, l.key.poster);
  const held = l.businessName === "held" && shown.kind === "name";
  return (
    <article aria-labelledby="listing-title">
      <div className="flex flex-wrap items-center gap-2">
        <StatusMark stored={l.stored} />
        <TakingMark taking={l.takingClients} />
        <span className="inline-flex min-h-6 items-center gap-1.5 rounded-sm border border-line px-2 text-step--1 font-medium text-text">
          <Globe aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0" />
          {DIRECTORY.listing.public}
        </span>
      </div>
      <p className="mt-2 max-w-text text-step--1 text-muted">{DIRECTORY.unchecked}</p>
      <h1 id="listing-title" dir="auto" className="mt-4 text-step-4 font-extrabold [overflow-wrap:anywhere]">
        {item.text.headline}
      </h1>
      <p className="mt-2 text-step-1 text-muted [overflow-wrap:anywhere]">
        {held ? (
          <Link href={profileHref(l.business)} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
            <NameText shown={shown} />
          </Link>
        ) : (
          <span className="font-semibold">
            <NameText shown={shown} />
          </span>
        )}
      </p>
      <RefusedLine shown={shown} />
      <MarkPanel name={l.business} account={l.key.poster} />
      {l.businessName !== "held" ? (
        <div className="mt-6 max-w-2xl">
          <Banner kind="warning" title={l.businessName === "not_held" ? DIRECTORY.listing.nameNotHeld.title : DIRECTORY.listing.nameUnchecked.title}>
            <p>{l.businessName === "not_held" ? DIRECTORY.listing.nameNotHeld.line : DIRECTORY.listing.nameUnchecked.line}</p>
          </Banner>
        </div>
      ) : null}
      {l.stored === "withdrawn" ? (
        <div className="mt-6 max-w-2xl">
          <Banner kind="info" title={DIRECTORY.listing.withdrawn} />
        </div>
      ) : null}
      {l.stored === "listed" && l.businessName === "held" ? <div className="mt-8">{contact}</div> : null}

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="min-w-0 space-y-10">
          <section aria-labelledby="about-title" className="min-w-0">
            <h2 id="about-title" className="text-step-3 font-bold">
              {DIRECTORY.listing.about}
            </h2>
            <p dir="auto" className="mt-4 max-w-text whitespace-pre-line [overflow-wrap:anywhere]">
              {item.text.description}
            </p>
          </section>
          {l.businessName === "held" ? card : null}
        </div>
        <section aria-labelledby="facts-title" className="min-w-0">
          <h2 id="facts-title" className="text-step-3 font-bold">
            {DIRECTORY.listing.facts}
          </h2>
          <dl className="mt-4 border-b border-line">
            <Fact term={DIRECTORY.listing.business}>
              <NameText shown={shown} />
            </Fact>
            <Fact term={DIRECTORY.listing.fieldOfWork}>{fieldLabel(l.fieldOfWork)}</Fact>
            <Fact term={DIRECTORY.listing.area} dir="auto">
              {item.text.area}
            </Fact>
            <Fact term={DIRECTORY.listing.taking}>{l.takingClients ? DIRECTORY.listing.yes : DIRECTORY.listing.no}</Fact>
            <Fact term={DIRECTORY.listing.statusLabel}>{DIRECTORY.status[l.stored]}</Fact>
            <Fact term={DIRECTORY.listing.listed}>
              <Ago at={l.listedAt} height={height} withDate />
            </Fact>
            {l.updatedAt !== l.listedAt ? <Fact term={DIRECTORY.listing.updated}>
                <Ago at={l.updatedAt} height={height} withDate />
              </Fact> : null}
            <Fact term={DIRECTORY.listing.poster}>
              <span className="font-mono text-step--1 break-all">{l.key.poster}</span>
            </Fact>
            <Fact term={DIRECTORY.listing.id}>
              <span className="font-mono text-step--1 break-all">{l.key.id.toString(10)}</span>
            </Fact>
          </dl>
          <p className="mt-3 text-step--1 text-muted">{WHEN.note}</p>
          {held ? (
            <p className="mt-4">
              <Link href={profileHref(l.business)} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
                {DIRECTORY.listing.profile}
              </Link>
            </p>
          ) : null}
        </section>
      </div>
    </article>
  );
}

/** What the listing page shows for a read's state. No reads of its own. */
export function ListingBody({ state, onRetry, contact, card }: { state: OneState<OneListing>; onRetry: () => void; contact: ReactNode; card: ReactNode }) {
  if (state.phase === "not_live") return <NotLive />;
  if (state.phase === "failed") {
    return (
      <div className="max-w-2xl">
        <FailureBanner failure={state.failure} onRetry={onRetry} />
      </div>
    );
  }
  if (state.phase === "loading") {
    return (
      <div aria-busy="true" className="min-h-96">
        <p role="status" className="sr-only">
          {DIRECTORY.listing.loading}
        </p>
        <div aria-hidden="true">
          <div className="h-6 w-40 rounded-sm bg-sunk" />
          <div className="mt-5 h-12 w-3/4 rounded-sm bg-sunk" />
          <div className="mt-3 h-6 w-1/3 rounded-sm bg-sunk" />
        </div>
      </div>
    );
  }
  const { item, height } = state.value;
  if (item === null) return <EmptyState title={DIRECTORY.listing.none.title} line={DIRECTORY.listing.none.line} />;
  if (item === "removed") return <EmptyState title={DIRECTORY.listing.removed.title} line={DIRECTORY.listing.removed.line} />;
  if (item === "bad") return <EmptyState title={DIRECTORY.listing.bad.title} line={DIRECTORY.listing.bad.line} />;
  if (item.listing.stored === "removed") return <EmptyState title={DIRECTORY.listing.removed.title} line={DIRECTORY.listing.removed.line} />;
  return <ListingDetail item={item} height={height} contact={contact} card={card} />;
}

export function BadLink({ problem }: { problem: "missing" | "bad_poster" | "bad_id" }) {
  return (
    <EmptyState title={DIRECTORY.listing.badLink.title} line={`${DIRECTORY.listing.badLink[problem]} ${DIRECTORY.listing.badLink.line}`}>
      <Link href={DIRECTORY_PATHS.all} className={buttonClass("secondary", "medium", "mt-4")}>
        {DIRECTORY.listing.back}
      </Link>
    </EmptyState>
  );
}

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** Contact, live: builds the messages slice's dependencies from the open account and calls its startConversation. */
function LiveContact({ business }: { business: string }) {
  const account = useAccount();
  const shield = useShield();
  const write = useWrite();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ContactOutcome | null>(null);
  const { session, state, chain } = account;
  const { send: writeSend } = write;
  const { readRecords } = shield;
  const address = state?.setup.wallet ?? null;
  const name = state?.profile.name ?? null;
  const deps: Deps | null = useMemo(() => {
    if (!session || !state || !address || !name) return null;
    return {
      session,
      me: { address, name, kind: state.profile.accountKind },
      letters: lettersPort({ write: (r) => writeSend(r), records: () => readRecords(LETTERS_PROGRAM) }),
      lookup: chainLookup(chain),
      now: () => Date.now(),
      random: randomBytes,
    };
  }, [session, state, address, name, chain, writeSend, readRecords]);

  const contactState: ContactState =
    account.status !== "in" ? "logged_out" : !programOpen(chain, NAMES_PROGRAM) || !programOpen(chain, LETTERS_PROGRAM) ? "not_open" : deps === null ? "no_name" : "ready";

  async function contact() {
    setBusy(true);
    setOutcome(null);
    try {
      const out = await contactBusiness(deps, business);
      setOutcome(out);
      if (out.ok) router.push(threadHref(out.id));
    } finally {
      setBusy(false);
    }
  }
  return <ContactArea state={contactState} onContact={() => void contact()} busy={busy} outcome={outcome} />;
}

// The listing named after "#" in the address. Another listing named there (a link, Back, or an
// edit of the address) starts its page afresh, with nothing kept from the one before.
export function ListingFromAddress() {
  const address = useAddress();
  if (address === null) return null;
  const query = parseListingQuery(address);
  return <ListingAt key={query.ok ? `${query.poster}#${query.id}` : query.problem} query={query} />;
}

function ListingAt({ query }: { query: ListingQuery }) {
  const source = useDirectorySource();
  const account = useAccount();
  const key = query.ok ? { poster: query.poster, id: query.id } : null;
  const { state, retry } = useListing(source.chain, key);
  const business = state.phase === "done" && state.value.item !== null && typeof state.value.item !== "string" ? state.value.item.listing.business : null;
  const card = useProfileCard(source.chain, business);
  if (!query.ok) return <BadLink problem={query.problem} />;
  const contact = account.status === "in" && business ? <LiveContact business={business} /> : <ContactArea state="logged_out" onContact={noop} busy={false} outcome={null} />;
  return (
    <BlockTimesProvider chain={source.chain}>
      <ListingBody state={source.chain === null ? { phase: "loading" } : state} onRetry={retry} contact={contact} card={<ListingCardPart state={card.state} />} />
    </BlockTimesProvider>
  );
}

const noop = () => {};

function Listing() {
  return (
    <DirectoryPageFrame>
      {SAMPLE_BUILD ? <SampleNotice /> : null}
      <Link href={DIRECTORY_PATHS.all} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
        <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
        {DIRECTORY.listing.back}
      </Link>
      <Suspense fallback={null}>
        <ListingFromAddress />
      </Suspense>
    </DirectoryPageFrame>
  );
}

export function ListingPage() {
  return (
    <JobsFrame>
      <Listing />
    </JobsFrame>
  );
}
