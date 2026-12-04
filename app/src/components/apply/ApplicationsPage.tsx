"use client";

import { JobsFrame } from "../jobs/JobsFrame";
import { JobsPage, JobsTabs } from "../jobs/parts";
import { MyApplications, SampleMark } from "./ApplyParts";
import { APPLY } from "./copy";
import { LiveApply, useApplyModel } from "./model";

// "Your applications": a person's own applications, each with where it stands. Needs the account,
// so the frame is the app's shell, which sends a closed account to log in.

/** The page's body over whichever model is above it (the live one, or the sample for screenshots). */
export function ApplicationsBody() {
  const model = useApplyModel();
  return (
    <JobsPage>
      <JobsTabs kind="person" />
      <SampleMark model={model} />
      <h1 className="text-step-4 font-extrabold">{APPLY.mine.heading}</h1>
      <p className="mt-2 mb-6 max-w-text text-muted">{APPLY.mine.text}</p>
      <MyApplications model={model} />
    </JobsPage>
  );
}

export function ApplicationsPage() {
  return (
    <JobsFrame needsAccount>
      <LiveApply>
        <ApplicationsBody />
      </LiveApply>
    </JobsFrame>
  );
}
