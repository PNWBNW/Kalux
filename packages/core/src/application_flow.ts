// ---------------------------------------------------------------------------
// Where an application stands, as one state machine both sides run.
//
//   drafted    written on the applicant's device, not sent
//   sent       sent (the business's side starts here when it opens one)
//   seen       the business said it has read it
//   interview  the business proposed an interview
//   offered    the business made an offer
//   accepted   the offer was accepted on chain               (final)
//   declined   one side said no                            (final)
//   withdrawn  the applicant withdrew                      (final)
//   closed     the business closed it without a decision   (final)
//
// An event is either a step a message carries, with who took it, or this
// side reading its record of the acceptance on chain. Every pair of state
// and event not in the tables is refused, so neither side can, say, make an
// offer on a withdrawn application.
//
// No message accepts an offer (docs/architecture/HANDOFF.md, part 5): the
// acceptance is the `accept` or `accept_extended` call of kalux_reviews_v1,
// and each side learns of it from its own private record, the acceptor from
// its review ticket and the business from `JobAccepted`. An offer cannot be
// withdrawn on chain, so the record moves every sent application to
// "accepted", a final one too: what a message said before (a decline, a
// withdrawal, a close) does not undo what the chain holds. Which
// conversation a record belongs to is the app's to match.
// ---------------------------------------------------------------------------

import { type Result, fail, ok } from "./result";

export const APPLICATION_STATES = ["drafted", "sent", "seen", "interview", "offered", "accepted", "declined", "withdrawn", "closed"] as const;
export type ApplicationState = (typeof APPLICATION_STATES)[number];

/** No message moves an application out of these; reading the acceptance on chain does (ACCEPTED_FROM). */
export const FINAL_APPLICATION_STATES: readonly ApplicationState[] = ["accepted", "declined", "withdrawn", "closed"];

/** The steps messages carry. */
export const APPLICATION_ACTIONS = ["send", "seen", "interview", "offer", "decline", "withdraw", "close"] as const;
export type ApplicationAction = (typeof APPLICATION_ACTIONS)[number];

export type ApplicationRole = "applicant" | "business";

/** The record each side reads to learn its offer was accepted: the acceptor's review ticket, the business's `JobAccepted`. */
export const ACCEPTANCE_RECORDS = { applicant: "ReviewTicket", business: "JobAccepted" } as const satisfies Record<ApplicationRole, string>;
export type AcceptanceRecord = (typeof ACCEPTANCE_RECORDS)[ApplicationRole];

/** A step a message carries, and who took it. */
export type ApplicationStepEvent = { readonly action: ApplicationAction; readonly by: ApplicationRole };
/** This side (`side`) read its record of the acceptance on chain. */
export type ApplicationAcceptanceEvent = { readonly record: AcceptanceRecord; readonly side: ApplicationRole };
export type ApplicationEvent = ApplicationStepEvent | ApplicationAcceptanceEvent;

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
 * | decline   | business  | sent, seen, interview, offered    | declined  |
 * | decline   | applicant | interview, offered                | declined  |
 * | withdraw  | applicant | sent, seen, interview, offered    | withdrawn |
 * | close     | business  | sent, seen, interview, offered    | closed    |
 *
 * A second interview proposal moves the time; a second offer replaces the first. No message
 * accepts: ACCEPTED_FROM does.
 */
export const APPLICATION_RULES: readonly { action: ApplicationAction; by: ApplicationRole; from: readonly ApplicationState[]; to: ApplicationState }[] = [
  { action: "send", by: "applicant", from: ["drafted"], to: "sent" },
  { action: "seen", by: "business", from: ["sent"], to: "seen" },
  { action: "interview", by: "business", from: ["sent", "seen", "interview"], to: "interview" },
  { action: "offer", by: "business", from: OPEN, to: "offered" },
  { action: "decline", by: "business", from: OPEN, to: "declined" },
  { action: "decline", by: "applicant", from: ["interview", "offered"], to: "declined" },
  { action: "withdraw", by: "applicant", from: OPEN, to: "withdrawn" },
  { action: "close", by: "business", from: OPEN, to: "closed" },
];

/**
 * The states an application reaches "accepted" from when this side reads its record of the
 * acceptance (ACCEPTANCE_RECORDS): every state but the draft. "accepted" is among them, so reading
 * the record again changes nothing.
 */
export const ACCEPTED_FROM: readonly ApplicationState[] = ["sent", "seen", "interview", "offered", "accepted", "declined", "withdrawn", "closed"];

const isAcceptanceEvent = (event: ApplicationEvent): event is ApplicationAcceptanceEvent => Object.hasOwn(event, "record");

export function applicationStep(state: ApplicationState, event: ApplicationEvent): Result<ApplicationState, "illegal_transition"> {
  if (isAcceptanceEvent(event)) {
    const holds = Object.hasOwn(ACCEPTANCE_RECORDS, event.side) && ACCEPTANCE_RECORDS[event.side] === event.record;
    return holds && ACCEPTED_FROM.includes(state) ? ok("accepted") : fail("illegal_transition");
  }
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
