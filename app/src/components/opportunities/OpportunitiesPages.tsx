"use client";

import { ArrowLeft, CircleAlert } from "lucide-react";
import Link from "next/link";
import { type ReactNode, Suspense, useCallback, useEffect, useState } from "react";
import type { OpportunityId } from "@kalux/core";
import { EMPTY_FORM, formOf } from "../../opportunities/form";
import { hasKey, idOfChain } from "../../opportunities/service";
import { useAddress } from "../address/useAddress";
import { AppShell } from "../app/AppShell";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { Button, buttonClass } from "../ui/Button";
import { OPPORTUNITIES, refusalText } from "./copy";
import { LiveOpportunities, type OpportunitiesModel, type Row, useOpportunitiesModel } from "./model";
import { Board } from "./BoardPages";
import { LiveResponding } from "./respond_model";
import { Actions, CloseConfirm, Done, OpportunityFormView, PendingList, PostButton, SampleMark, SendBanners, StandingLine, daysLeft } from "./OpportunitiesParts";
import { OpportunityCard, viewOf } from "./OpportunityCard";
import { OPPORTUNITIES_PATHS, opportunityIdIn } from "./paths";
import { RECEIVED } from "./received_copy";
import { PRIVATE } from "./private_copy";

// The opportunity pages: the home, "Post an opportunity", "Edit the opportunity", "Close the
// opportunity" and "Your opportunities". Each needs an open account, and the last four a
// business's; each reads and sends through the opportunities model (model.tsx). With the program
// absent, as on the real build today, each shows what would be sent and sends nothing. The home
// also carries the board of open opportunities (./BoardPages.tsx), whose cards open one
// opportunity in place, where a business responds.

const O = OPPORTUNITIES;

function Page({ children }: { children: ReactNode }) {
  return <div className="page py-8 lg:py-12">{children}</div>;
}

function Back() {
  return (
    <Link href={OPPORTUNITIES_PATHS.yours} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
      <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
      {O.done.yours}
    </Link>
  );
}

/** Who may use the business's pages: a business with its registered name. Null when this one may. */
function notHere(model: OpportunitiesModel): ReactNode {
  if (model.me === null) return <EmptyState title={O.noName.title} line={O.noName.line} />;
  if (model.me.kind !== "business") return <EmptyState title={O.home.notBusiness.title} line={O.home.notBusiness.line} />;
  return null;
}

function Banners({ model }: { model: OpportunitiesModel }) {
  return (
    <div className="mt-6 grid max-w-3xl gap-4 empty:hidden">
      <SendBanners model={model} />
      {model.problem ? (
        <Banner kind="error">
          <p>{O.damaged}</p>
        </Banner>
      ) : null}
    </div>
  );
}

function Head({ heading, lead, model }: { heading: string; lead: string; model: OpportunitiesModel }) {
  return (
    <>
      <SampleMark model={model} />
      <h1 className="text-step-4 font-extrabold">{heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{lead}</p>
      <div className="mt-4">
        <StandingLine model={model} />
      </div>
      <Banners model={model} />
    </>
  );
}

/** "Opportunities": what they are, and for a business the way to post and to its own list. */
export function OpportunitiesHome() {
  const model = useOpportunitiesModel();
  if (!model) return null;
  const business = model.me?.kind === "business";
  // Null while the account opens, or for a business with no registered name yet: not "only a business posts".
  const who = model.me === null ? O.noName : O.home.notBusiness;
  return (
    <div>
      <SampleMark model={model} />
      <h1 className="text-step-4 font-extrabold">{O.home.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{O.home.lead}</p>
      {business ? (
        <>
          <p className="mt-4 max-w-text">{O.home.business}</p>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <PostButton />
            <Link href={OPPORTUNITIES_PATHS.yours} className={buttonClass("secondary", "medium")}>
              {O.home.yours}
            </Link>
            <Link href={OPPORTUNITIES_PATHS.sent} className={buttonClass("secondary", "medium")}>
              {O.home.sent}
            </Link>
            <Link href={OPPORTUNITIES_PATHS.received} className={buttonClass("secondary", "medium")}>
              {RECEIVED.homeLink}
            </Link>
            <Link href={OPPORTUNITIES_PATHS.private} className={buttonClass("secondary", "medium")}>
              {PRIVATE.homeLink}
            </Link>
          </div>
          <div className="mt-4">
            <StandingLine model={model} />
          </div>
          <Banners model={model} />
        </>
      ) : (
        <div className="mt-8 max-w-3xl">
          <EmptyState title={who.title} line={who.line} />
        </div>
      )}
      <div className="mt-12">
        <Board />
      </div>
    </div>
  );
}

/** "Post an opportunity": the form, its preview, what is public, and anything still on its way. */
export function PostOpportunityBody({ height = 0 }: { height?: number }) {
  const model = useOpportunitiesModel();
  const [done, setDone] = useState(false);
  if (!model) return null;
  const refusal = notHere(model);
  if (refusal) return refusal;
  return (
    <div>
      <Head heading={O.form.heading} lead={O.form.lead} model={model} />
      <div className="mt-6 max-w-3xl empty:hidden">
        <PendingList model={model} />
      </div>
      <div className="mt-8">{done ? <Done kind="post" /> : <OpportunityFormView model={model} mode="post" initial={EMPTY_FORM} height={height} onDone={() => setDone(true)} />}</div>
    </div>
  );
}

type Read = { phase: "loading" } | { phase: "failed"; reason: string } | { phase: "read"; row: Row | null };

/** This business's opportunity named in the address, read through the model. */
function useOwn(model: OpportunitiesModel | null, id: OpportunityId | null) {
  const [read, setRead] = useState<Read>({ phase: "loading" });
  const readOwn = model?.readOwn;
  const load = useCallback(async () => {
    if (!readOwn || id === null) return;
    setRead({ phase: "loading" });
    const r = await readOwn(id);
    setRead(r.ok ? { phase: "read", row: r.row } : { phase: "failed", reason: r.reason });
  }, [readOwn, id]);
  useEffect(() => {
    void load();
    // Read once per opportunity: the model's functions are made again on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, model?.me?.address]);
  return { read, load };
}

/** Why an opportunity read for a change cannot take it, or null when it can. */
function rowRefusal(read: Read, forEdit: boolean, onRetry: () => void): ReactNode {
  if (read.phase === "loading") {
    return (
      <p role="status" className="text-muted">
        {O.edit.loading}
      </p>
    );
  }
  if (read.phase === "failed") {
    return (
      <Banner kind="error">
        <p>{refusalText(read.reason)}</p>
        <button type="button" onClick={onRetry} className={buttonClass("secondary", "medium", "mt-3")}>
          {O.stage.retry}
        </button>
      </Banner>
    );
  }
  const r = read.row;
  if (r === null) return <EmptyState title={refusalText("no_opportunity")} />;
  if (r.chain.stored === "removed") return <EmptyState title={refusalText("removed")} />;
  if (r.chain.stored !== "open") return <EmptyState title={refusalText("not_open")} />;
  if (forEdit && r.chain.status === "expired") return <EmptyState title={refusalText("expired")} />;
  if (forEdit && r.read === null) return <EmptyState title={refusalText("bad_opportunity")} />;
  return null;
}

function BadLink() {
  return (
    <EmptyState title={O.edit.badLink.title} line={O.edit.badLink.line}>
      <Link href={OPPORTUNITIES_PATHS.yours} className={buttonClass("secondary", "medium", "mt-4")}>
        {O.done.yours}
      </Link>
    </EmptyState>
  );
}

/** "Edit the opportunity": the form filled from the chain, the same response key sent again or a new one. */
export function EditBody({ id }: { id: OpportunityId | null }) {
  const model = useOpportunitiesModel();
  const { read, load } = useOwn(model, id);
  const [done, setDone] = useState(false);
  if (!model) return null;
  const refusal = notHere(model);
  if (refusal) return refusal;
  if (id === null) return <BadLink />;
  const blocked = rowRefusal(read, true, () => void load());
  const row = read.phase === "read" ? read.row : null;
  const keyHere = model.data ? hasKey(model.data.keys, id) : false;
  return (
    <div>
      <Head heading={O.edit.heading} lead={O.edit.lead} model={model} />
      <div className="mt-6 max-w-3xl empty:hidden">
        <PendingList model={model} only={id} />
      </div>
      <div className="mt-8">
        {done ? (
          <Done kind="edit" />
        ) : blocked || !row || !row.read ? (
          <div className="max-w-3xl">{blocked}</div>
        ) : (
          <>
            {!keyHere && model.data ? (
              <div className="mb-6 max-w-3xl">
                <Banner kind="warning" title={O.key.noKey.title}>
                  <p>{O.key.noKey.text}</p>
                </Banner>
              </div>
            ) : null}
            <p className="mb-6 max-w-text text-step--1 text-muted">{O.edit.note}</p>
            <OpportunityFormView model={model} mode="edit" opportunityId={id} initial={formOf(row.read, daysLeft(row))} height={row.chain.height} canSend={model.data !== null} keyLocked={!keyHere} onDone={() => setDone(true)} />
          </>
        )}
      </div>
    </div>
  );
}

/** "Close the opportunity": the confirmation, then the close. */
export function CloseBody({ id }: { id: OpportunityId | null }) {
  const model = useOpportunitiesModel();
  const { read, load } = useOwn(model, id);
  const [done, setDone] = useState(false);
  if (!model) return null;
  const refusal = notHere(model);
  if (refusal) return refusal;
  if (id === null) return <BadLink />;
  const blocked = rowRefusal(read, false, () => void load());
  const row = read.phase === "read" ? read.row : null;
  return (
    <div>
      <Head heading={O.close.heading} lead={O.close.lead} model={model} />
      <div className="mt-6 max-w-3xl empty:hidden">
        <PendingList model={model} only={id} />
      </div>
      <div className="mt-8">{done ? <Done kind="close" /> : blocked || !row ? <div className="max-w-3xl">{blocked}</div> : <CloseConfirm model={model} id={id} row={row} onDone={() => setDone(true)} />}</div>
    </div>
  );
}

function Gap() {
  return (
    <div className="flex h-full min-h-60 flex-col rounded-md border border-dashed border-line-strong bg-surface p-5 text-text">
      <p className="flex items-start gap-2 font-semibold">
        <CircleAlert aria-hidden="true" size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <span>{O.yours.gap}</span>
      </p>
    </div>
  );
}

/** "Your opportunities": every one this business posted, newest first, with Edit and Close. */
export function YoursBody() {
  const model = useOpportunitiesModel();
  const readYours = model?.readYours;
  const ready = model?.me?.kind === "business" && model.live;
  useEffect(() => {
    if (ready && readYours) void readYours();
    // Read once the account and the program are there; the model's functions are made again on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, model?.me?.address]);
  if (!model) return null;
  const refusal = notHere(model);
  if (refusal) return refusal;
  const y = model.yours;
  return (
    <div>
      <SampleMark model={model} />
      <h1 className="text-step-4 font-extrabold">{O.yours.heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{O.yours.lead}</p>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <PostButton />
        <Link href={OPPORTUNITIES_PATHS.received} className={buttonClass("secondary", "medium")}>
          {RECEIVED.homeLink}
        </Link>
        <StandingLine model={model} />
      </div>
      <Banners model={model} />
      <div className="mt-6 max-w-3xl empty:hidden">
        <PendingList model={model} />
      </div>
      <div className="mt-8">
        {!model.live ? (
          <EmptyState title={O.yours.notLive.title} line={O.yours.notLive.line} tag={O.beingBuilt} />
        ) : y.phase === "failed" && y.entries.length === 0 ? (
          <Banner kind="error">
            <p>{O.yours.failed}</p>
            <Button variant="secondary" className="mt-3" onClick={() => void model.readYours()}>
              {O.yours.readAgain}
            </Button>
          </Banner>
        ) : (y.phase === "reading" || y.phase === "idle") && y.entries.length === 0 ? (
          <p role="status" className="text-muted">
            {O.yours.reading}
          </p>
        ) : y.entries.length === 0 ? (
          <EmptyState title={O.yours.empty.title} line={O.yours.empty.line} />
        ) : (
          <>
            <p className="mb-4 text-step--1 text-muted">{O.yours.total(y.total)}</p>
            <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
              {y.entries.map((e) => {
                if (e.kind === "gap") {
                  return (
                    <li key={`gap-${e.index}`}>
                      <Gap />
                    </li>
                  );
                }
                const id = idOfChain(e.row.chain);
                const view = viewOf(e.row);
                return (
                  <li key={id ?? String(e.row.chain.key.id)} className="grid grid-rows-[1fr_auto]">
                    <div className="min-w-0">{view ? <OpportunityCard view={view} showStatus /> : <Gap />}</div>
                    <div className="empty:hidden">
                      {view === null ? <p className="mt-2 text-step--1 text-muted">{O.yours.unread}</p> : null}
                      {id ? <Actions model={model} id={id} row={e.row} /> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
            {y.phase === "failed" ? (
              <p role="alert" className="mt-4 text-step--1 font-medium text-danger">
                {O.yours.failed}
              </p>
            ) : null}
            {y.next !== null ? (
              <Button variant="secondary" className="mt-6" disabled={y.phase === "reading"} onClick={() => void model.readYours(true)}>
                {O.yours.more}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

// The opportunity id after "#" in the address. Another id there (a link, Back, or an edit of the
// address) starts the page afresh: a half-filled form for one never carries over to another.
export function OpportunityFromAddress({ page }: { page: "edit" | "close" }) {
  const address = useAddress();
  if (address === null) return null;
  const id = opportunityIdIn(address);
  return page === "edit" ? <EditBody key={id ?? ""} id={id} /> : <CloseBody key={id ?? ""} id={id} />;
}

/** The frame of every opportunity page: the app's shell on the open account. Exported for the sample, which puts its own model above it. */
export function OpportunitiesFrame({ back = false, children }: { back?: boolean; children: ReactNode }) {
  return (
    <AppShell place="inside">
      <Page>
        {back ? <Back /> : null}
        {children}
      </Page>
    </AppShell>
  );
}

// The five routes, each on the open account (LiveOpportunities, and LiveResponding for the board).
// Nothing here imports the sample fixtures (sample.tsx, sample_responses.ts): only a page added for
// screenshots does, never a route of the app.

function Live({ back = false, children }: { back?: boolean; children: ReactNode }) {
  return (
    <AppShell place="inside">
      <LiveOpportunities>
        <LiveResponding>
          <Page>
            {back ? <Back /> : null}
            {children}
          </Page>
        </LiveResponding>
      </LiveOpportunities>
    </AppShell>
  );
}

export const OpportunitiesHomeRoute = () => (
  <Live>
    <OpportunitiesHome />
  </Live>
);

export const PostOpportunityRoute = () => (
  <Live back>
    <PostOpportunityBody />
  </Live>
);

export const YourOpportunitiesRoute = () => (
  <Live>
    <YoursBody />
  </Live>
);

export const EditOpportunityRoute = () => (
  <Live back>
    <Suspense fallback={null}>
      <OpportunityFromAddress page="edit" />
    </Suspense>
  </Live>
);

export const CloseOpportunityRoute = () => (
  <Live back>
    <Suspense fallback={null}>
      <OpportunityFromAddress page="close" />
    </Suspense>
  </Live>
);
