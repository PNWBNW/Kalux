"use client";

import type { ChainPosting } from "@kalux/chain";
import { EmptyState } from "../app/EmptyState";
import { Banner } from "../app/Field";
import { ReceivedOn } from "../apply/ApplyParts";
import { useApplyModel } from "../apply/model";
import { JOBS } from "../jobs/copy";
import { StatusMark } from "../jobs/PostingCard";
import { POST_ENDS } from "./ends_copy";
import { ChainName } from "../names/ChainName";

// A posting the jobs program's administrator removed. Anyone else sees only that it was removed:
// no honest app shows its words. The business that posted it sees its own title, what removal
// means, and the applications it received: they open with the hiring key its vault keeps, which
// removal on chain does not touch (ReceivedOn says so when this device does not hold the key).

export function RemovedPosting({ posting }: { posting: ChainPosting }) {
  const model = useApplyModel();
  if (!model?.me || model.me.address !== posting.key.poster) return <EmptyState title={JOBS.posting.removed.title} line={JOBS.posting.removed.line} />;
  return (
    <article aria-labelledby="removed-title">
      <StatusMark status="removed" />
      <h1 id="removed-title" dir="auto" className="mt-4 text-step-4 font-extrabold [overflow-wrap:anywhere]">
        {posting.posting.title}
      </h1>
      <p className="mt-2 text-step-1 text-muted [overflow-wrap:anywhere]">
        <ChainName name={posting.business} account={posting.key.poster} />
      </p>
      <div className="mt-6 max-w-2xl">
        <Banner kind="info" title={POST_ENDS.removed.title}>
          <p>{POST_ENDS.removed.line}</p>
          <p className="mt-2">{POST_ENDS.removed.yours}</p>
        </Banner>
      </div>
      <div className="mt-8">
        <ReceivedOn posting={posting} model={model} />
      </div>
    </article>
  );
}
