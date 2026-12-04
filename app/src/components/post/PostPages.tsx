"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { type ReactNode, Suspense, useCallback, useEffect, useState } from "react";
import type { ChainPosting } from "@kalux/chain";
import type { PostingId } from "@kalux/core";
import { EMPTY_FORM, formOf } from "../../post/form";
import { hasKey } from "../../post/service";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { JobsFrame } from "../jobs/JobsFrame";
import { JobsPage, JobsTabs } from "../jobs/parts";
import { JOBS_PATHS } from "../jobs/paths";
import { buttonClass } from "../ui/Button";
import { POST, postRefusalText } from "./copy";
import { LivePost, type PostModel, usePostModel } from "./model";
import { CloseConfirm, Done, PendingList, PostForm, SampleMark, SendBanners, StandingLine, daysLeft } from "./PostParts";
import { useAddress } from "../address/useAddress";
import { POST_ID_KEYS, postingIdIn } from "./paths";

// The three posting pages: "Post a job", "Edit the posting" and "Close the posting". Each needs a
// business's open account, and reads and sends through the posting model (model.tsx). With the
// jobs program absent, as on the real build today, each shows what would be sent and sends nothing.

function Back() {
  return (
    <Link href={JOBS_PATHS.yours} className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
      <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
      {POST.done.yours}
    </Link>
  );
}

/** Who may use these pages: a business with its registered name. Null when this one may. */
function notHere(model: PostModel): ReactNode {
  if (model.me === null) return <EmptyState title={POST.noName.title} line={POST.noName.line} />;
  if (model.me.kind !== "business") return <EmptyState title={POST.notBusiness.title} line={POST.notBusiness.line} />;
  return null;
}

function Head({ heading, lead, model }: { heading: string; lead: string; model: PostModel }) {
  return (
    <>
      <SampleMark model={model} />
      <h1 className="text-step-4 font-extrabold">{heading}</h1>
      <p className="mt-3 max-w-lead text-step-1 text-muted">{lead}</p>
      <div className="mt-4">
        <StandingLine model={model} />
      </div>
      <div className="mt-6 grid max-w-3xl gap-4 empty:hidden">
        <SendBanners model={model} />
        {model.problem ? (
          <Banner kind="error">
            <p>{POST.damaged}</p>
          </Banner>
        ) : null}
      </div>
    </>
  );
}

/** "Post a job": the form, its preview, what is public, and anything still on its way. */
export function PostJobBody({ height = 0 }: { height?: number }) {
  const model = usePostModel();
  const [done, setDone] = useState<PostingId | null>(null);
  if (!model) return null;
  const refusal = notHere(model);
  if (refusal) return refusal;
  return (
    <div>
      <Head heading={POST.form.heading} lead={POST.form.lead} model={model} />
      <div className="mt-6 max-w-3xl empty:hidden">
        <PendingList model={model} />
      </div>
      <div className="mt-8">{done && model.me ? <Done kind="post" postingId={done} poster={model.me.address} /> : <PostForm model={model} mode="post" initial={EMPTY_FORM} height={height} onDone={setDone} />}</div>
    </div>
  );
}

type Read = { phase: "loading" } | { phase: "failed"; reason: string } | { phase: "read"; posting: ChainPosting | null };

/** This business's posting named in the address, read through the model. */
function useOwn(model: PostModel | null, id: PostingId | null) {
  const [read, setRead] = useState<Read>({ phase: "loading" });
  const readOwn = model?.readOwn;
  const load = useCallback(async () => {
    if (!readOwn || id === null) return;
    setRead({ phase: "loading" });
    const r = await readOwn(id);
    setRead(r.ok ? { phase: "read", posting: r.posting } : { phase: "failed", reason: r.reason });
  }, [readOwn, id]);
  useEffect(() => {
    void load();
    // Read once per posting: the model's functions are made again on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, model?.me?.address]);
  return { read, load };
}

/** Why a posting read for a change cannot take it, or null when it can. */
function postingRefusal(read: Read, forEdit: boolean, onRetry: () => void): ReactNode {
  if (read.phase === "loading") {
    return (
      <p role="status" className="text-muted">
        {POST.edit.loading}
      </p>
    );
  }
  if (read.phase === "failed") {
    return (
      <Banner kind="error">
        <p>{postRefusalText(read.reason)}</p>
        <button type="button" onClick={onRetry} className={buttonClass("secondary", "medium", "mt-3")}>
          {POST.stage.retry}
        </button>
      </Banner>
    );
  }
  const p = read.posting;
  if (p === null) return <EmptyState title={postRefusalText("no_posting")} />;
  if (p.stored === "removed") return <EmptyState title={postRefusalText("removed")} />;
  if (p.stored !== "open") return <EmptyState title={postRefusalText("not_open")} />;
  if (forEdit && p.status === "expired") return <EmptyState title={postRefusalText("expired")} />;
  return null;
}

function BadLink() {
  return (
    <EmptyState title={POST.edit.badLink.title} line={POST.edit.badLink.line}>
      <Link href={JOBS_PATHS.yours} className={buttonClass("secondary", "medium", "mt-4")}>
        {POST.done.yours}
      </Link>
    </EmptyState>
  );
}

/** "Edit the posting": the form filled from the chain, the same hiring key sent again. */
export function EditBody({ id }: { id: PostingId | null }) {
  const model = usePostModel();
  const { read, load } = useOwn(model, id);
  const [done, setDone] = useState(false);
  if (!model) return null;
  const refusal = notHere(model);
  if (refusal) return refusal;
  if (id === null) return <BadLink />;
  const blocked = postingRefusal(read, true, () => void load());
  const posting = read.phase === "read" ? read.posting : null;
  const keyHere = model.data ? hasKey(model.data.keys, id) : false;
  return (
    <div>
      <Head heading={POST.edit.heading} lead={POST.edit.lead} model={model} />
      <div className="mt-6 max-w-3xl empty:hidden">
        <PendingList model={model} only={id} />
      </div>
      <div className="mt-8">
        {done && model.me ? (
          <Done kind="edit" postingId={id} poster={model.me.address} />
        ) : blocked || !posting ? (
          <div className="max-w-3xl">{blocked}</div>
        ) : (
          <>
            {!keyHere && model.data ? (
              <div className="mb-6 max-w-3xl">
                <Banner kind="warning" title={POST.key.noKey.title}>
                  <p>{POST.key.noKey.text}</p>
                </Banner>
              </div>
            ) : null}
            <p className="mb-6 max-w-text text-step--1 text-muted">{POST.edit.note}</p>
            <PostForm model={model} mode="edit" postingId={id} initial={formOf(posting.posting, daysLeft(posting))} height={posting.height} canSend={keyHere} onDone={() => setDone(true)} />
          </>
        )}
      </div>
    </div>
  );
}

/** "Close the posting": the confirmation, then the close. */
export function CloseBody({ id }: { id: PostingId | null }) {
  const model = usePostModel();
  const { read, load } = useOwn(model, id);
  const [done, setDone] = useState(false);
  if (!model) return null;
  const refusal = notHere(model);
  if (refusal) return refusal;
  if (id === null) return <BadLink />;
  const blocked = postingRefusal(read, false, () => void load());
  const posting = read.phase === "read" ? read.posting : null;
  return (
    <div>
      <Head heading={POST.close.heading} lead={POST.close.lead} model={model} />
      <div className="mt-6 max-w-3xl empty:hidden">
        <PendingList model={model} only={id} />
      </div>
      <div className="mt-8">
        {done && model.me ? (
          <Done kind="close" postingId={id} poster={model.me.address} />
        ) : blocked || !posting ? (
          <div className="max-w-3xl">{blocked}</div>
        ) : (
          <CloseConfirm model={model} posting={posting} onDone={() => setDone(true)} />
        )}
      </div>
    </div>
  );
}

// The posting id after "#" in the address. Another id there (a link, Back, or an edit of the
// address) starts the page afresh: a half-filled form for one posting never carries over to another.
function FromAddress({ page }: { page: "edit" | "close" }) {
  const address = useAddress(POST_ID_KEYS);
  if (address === null) return null;
  const id = postingIdIn(address);
  return page === "edit" ? <EditBody key={id ?? ""} id={id} /> : <CloseBody key={id ?? ""} id={id} />;
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <JobsFrame needsAccount>
      <LivePost>
        <JobsPage>
          <JobsTabs />
          <Back />
          {children}
        </JobsPage>
      </LivePost>
    </JobsFrame>
  );
}

export function PostJobPage() {
  return (
    <Frame>
      <PostJobBody />
    </Frame>
  );
}

export function EditPostingPage() {
  return (
    <Frame>
      <Suspense fallback={null}>
        <FromAddress page="edit" />
      </Suspense>
    </Frame>
  );
}

export function ClosePostingPage() {
  return (
    <Frame>
      <Suspense fallback={null}>
        <FromAddress page="close" />
      </Suspense>
    </Frame>
  );
}
