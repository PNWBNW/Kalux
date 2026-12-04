// ---------------------------------------------------------------------------
// Where an application stands, as one state machine both sides run.
//
//   drafted    written on the applicant's device, not sent
//   sent       sent (the business's side starts here when it opens one)
//   seen       the business said it has read it
//   interview  the business proposed an interview
//   offered    the business made an offer
//   accepted   the applicant accepted the offer             (final)
//   declined   one side said no                            (final)
//   withdrawn  the applicant withdrew                      (final)
//   closed     the business closed it without a decision   (final)
//
// An event is what happened and who did it. Every pair of state and event
// not in the table is refused, so neither side can, say, accept an offer
// that was never made or make an offer on a withdrawn application.
// ---------------------------------------------------------------------------

import { type Result, fail, ok } from "./result";

export const APPLICATION_STATES = ["drafted", "sent", "seen", "interview", "offered", "accepted", "declined", "withdrawn", "closed"] as const;
export type ApplicationState = (typeof APPLICATION_STATES)[number];

export const FINAL_APPLICATION_STATES: readonly ApplicationState[] = ["accepted", "declined", "withdrawn", "closed"];

export const APPLICATION_ACTIONS = ["send", "seen", "interview", "offer", "accept", "decline", "withdraw", "close"] as const;
export type ApplicationAction = (typeof APPLICATION_ACTIONS)[number];

export type ApplicationRole = "applicant" | "business";
export type ApplicationEvent = { readonly action: ApplicationAction; readonly by: ApplicationRole };

const OPEN: readonly ApplicationState[] = ["sent", "seen", "interview", "offered"];

/**
 * The whole machine: for each action, who may take it, from which states, and where it goes.
 *
 * | Action    | By        | From                              | To        |
 * |-----------|-----------|-----------------------------------|-----------|
 * | send      | applicant | drafted                           | sent      |
 * | seen      | business  | sent                              | seen      |
 * | interview | business  | sent, seen, interview             | interview |
 * | offer     | business  | sent, seen, interview, offered    | offered   |
 * | accept    | applicant | offered                           | accepted  |
 * | decline   | business  | sent, seen, interview, offered    | declined  |
 * | decline   | applicant | interview, offered                | declined  |
 * | withdraw  | applicant | sent, seen, interview, offered    | withdrawn |
 * | close     | business  | sent, seen, interview, offered    | closed    |
 *
 * A second interview proposal moves the time; a second offer replaces the first.
 */
export const APPLICATION_RULES: readonly { action: ApplicationAction; by: ApplicationRole; from: readonly ApplicationState[]; to: ApplicationState }[] = [
  { action: "send", by: "applicant", from: ["drafted"], to: "sent" },
  { action: "seen", by: "business", from: ["sent"], to: "seen" },
  { action: "interview", by: "business", from: ["sent", "seen", "interview"], to: "interview" },
  { action: "offer", by: "business", from: OPEN, to: "offered" },
  { action: "accept", by: "applicant", from: ["offered"], to: "accepted" },
  { action: "decline", by: "business", from: OPEN, to: "declined" },
  { action: "decline", by: "applicant", from: ["interview", "offered"], to: "declined" },
  { action: "withdraw", by: "applicant", from: OPEN, to: "withdrawn" },
  { action: "close", by: "business", from: OPEN, to: "closed" },
];

export function applicationStep(state: ApplicationState, event: ApplicationEvent): Result<ApplicationState, "illegal_transition"> {
  const rule = APPLICATION_RULES.find((r) => r.action === event.action && r.by === event.by && r.from.includes(state));
  return rule ? ok(rule.to) : fail("illegal_transition");
}

export const isApplicationState = (v: unknown): v is ApplicationState => typeof v === "string" && (APPLICATION_STATES as readonly string[]).includes(v);

/** The words a screen shows for each state, from the applicant's side. */
export const APPLICATION_STATE_LABELS: Readonly<Record<ApplicationState, string>> = {
  drafted: "Draft",
  sent: "Applied",
  seen: "Seen",
  interview: "Interviewing",
  offered: "Offer made",
  accepted: "Accepted",
  declined: "Not going ahead",
  withdrawn: "Withdrawn",
  closed: "Closed",
};
