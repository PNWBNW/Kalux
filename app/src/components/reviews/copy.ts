// Every word the job offer pages show: the panel in a conversation (the business's offers and the
// offer form, or find, check and accept one) and the "Job offers" page. Plain and direct, no dashes
// for pauses, nothing from fishing. What is not live says so (rule K-04): the reviews program is not
// deployed, so no offer is sent or accepted until it is, and taking a hand-off to a partner app is
// being built. The form's words (`form`) say what docs/architecture/HANDOFF.md, part 10, allows once
// sending is built (slice H7), and nothing of what later slices build.

import { MAX_OFFER_DAYS, MIN_OFFER_DAYS, PRODUCT_NAME } from "@kalux/core";
import type { OutboxProblem } from "../../messages/outbox";
import type { AcceptRefusal, OfferRefusal, OfferState } from "../../reviews/service";
import { ACCEPT_WINDOW_BLOCKS } from "../../reviews/window";
import type { Until } from "../when/days";
import { DAY_WORDS, blocksTime, cap, realDays, withPace } from "../when/days_copy";

/** The last stretch before an offer's deadline in which this app no longer sends an acceptance (window.ts beforeBound), at the measured pace: "about 45 minutes (1,200 blocks)". */
const LAST_STRETCH = blocksTime(ACCEPT_WINDOW_BLOCKS);

export const OFFERS_PATHS = { home: "/offers/" } as const;

/** How long is left to accept here (until ACCEPT_WINDOW_BLOCKS before the deadline, window.ts beforeBound): at the chain's measured pace, or in days of 28,800 blocks with the pace measured on testnet. */
const leftToAccept = (until: Until): string => withPace(until, `${cap(until.words)} left to accept`);

/** The line shown when an acceptance was refused on chain, or can no longer be sent. Exactly as written. */
export const CANNOT_ACCEPT = "This offer can no longer be accepted; do not start work";

export const OFFERS = {
  nav: "Job offers",
  sample: "Sample",
  beingBuilt: "Being built",
  sampleNote: "Sample offers, to show how these pages will look when job offers are live. Nothing here was sent or accepted.",
  notLive: "Job offers open when the reviews program is live. Nothing is sent until then.",
  notLiveSend: "Sending opens when the reviews program is live. Nothing was sent.",
  money: `${PRODUCT_NAME} never moves the money for a job. Once the offer is accepted, paying for the work happens in Hewn, not here.`,
  wallet: {
    none: "Connect Shield to the account linked to this one to send or check job offers. Nothing was sent.",
    other: "Shield is connected to another account than this one's. Nothing is sent or read.",
  },
  panel: {
    title: "Job offer",
    all: "All job offers",
    notConnected: "A job offer can be sent once you are both connected.",
    personOnly: "Only a business account sends job offers.",
  },
  send: {
    lead: "Send a job offer before work starts. The other account accepts it, and from then on it can review your business.",
    warning: `Accepting this lets the account review you until ${DAY_WORDS.blockDays(365)} after the deadline, about ${realDays(365)} days at today's pace, whether or not the job goes ahead.`,
    days: (d: number): string => (d === 1 ? "1 day" : `${d} days`),
  },
  /** The offer form: the kind, the terms of each kind, the letter, the deadline in days, the partner app, then send. */
  form: {
    open: "Make an offer",
    close: "Close the form",
    heading: "Make a job offer",
    reading: "Reading the list of partner apps on chain.",
    partnersNotLive: "The list of partner apps is read on chain once the reviews program is live.",
    partnersUnread: "The list of partner apps could not be read on chain, so no offer can be sent now. Close the form and open it again in a moment.",
    earlier: "A new offer does not cancel an earlier one. The earlier offer can still be accepted until its deadline, and a changed app on the other side could accept both.",
    kindLegend: "What kind of offer",
    kinds: {
      1: { label: "A job", line: "They work for your business." },
      2: { label: "Customer work", line: "A service you do for them, as a customer." },
      3: { label: "Business to business", line: "A subcontract, a supply or a service between two businesses." },
    },
    kindBusiness: "They are a business account, so this offer is business to business.",
    kindUnknown: "Their kind of account is read on chain before anything is sent: a job or customer work for a person, business to business for a business.",
    termsTitle: "The terms",
    termsLead: "Every term below goes to them sealed in this conversation. The form's fields are the terms; a letter cannot change them.",
    title: "Title",
    titleHint: "One line, up to 120 bytes.",
    employmentType: "Kind of job",
    payType: "Pay is counted",
    rate: "Pay, in US dollars",
    rateHint: "For one unit of the pay above, such as 32.50 for an hour.",
    payFrequency: "Paid",
    startDate: "Start date",
    startDateOptional: "Start date (optional)",
    endDateOptional: "End date (optional)",
    hoursLegend: "Hours of work a week",
    hoursHint: "Leave both empty when the hours are not fixed.",
    hours: "Hours",
    minutes: "Minutes",
    weekStart: "The pay week starts on",
    workDaysLegend: "Work days",
    workDaysHint: "Leave all unticked when the days are not fixed.",
    scope: "What will be done",
    scopeHint: "Up to 4,000 bytes.",
    priceType: "The price is",
    amount: "Amount, in US dollars",
    amountHint: "The price, the hourly rate, the estimate or the price per unit, as chosen above.",
    closes: "The work is done with",
    warrantyDays: "Warranty, in days",
    relationship: "Relationship",
    provider: "Who provides, and who pays",
    netDays: "Days to pay an invoice",
    netDaysHint: "0 means due on receipt; at most 365.",
    letter: "Letter (optional)",
    letterHint: (n: number) => `Goes with the terms and is bound to them. ${n.toLocaleString("en-US")} of 16,000 bytes.`,
    choose: "Choose",
    daysLabel: "Days to accept",
    daysHint: `A whole number from ${MIN_OFFER_DAYS} to ${MAX_OFFER_DAYS}. The deadline is the end of a whole day at least that many days ahead, so it says little about when the offer was made. The offer can be accepted until ${LAST_STRETCH} before it. ${DAY_WORDS.dayHere}`,
    partnerLegend: "Partner app",
    partnerHint: "The app the two of you would take an accepted offer to, for the agreement and the payment. Taking a hand-off to a partner app is being built. Only partner apps active on the list on chain are offered.",
    noPartner: "No partner app",
    noPartnerLine: "The offer can be accepted and the job reviewed. It can never be handed to a partner app.",
    money: `${PRODUCT_NAME} never moves the money for a job.`,
    whatTitle: "What is sent",
    what: [
      "To the other account, sealed in this conversation: every term and your letter. Only the two of you can read them.",
      "In the offer's private records: the kind, the deadline, the partner app and a salted hash of the terms. Never the terms themselves.",
      "Public: that a message was sent, and that an offer was made through the reviews program. A long letter goes as several messages, so their number shows its size roughly. No account, term, deadline or partner app is shown.",
      "Shield's proving service sees both accounts, the kind, the deadline, the terms hash and the partner app while it proves. It never sees the terms.",
      "The fee is paid privately. If Shield cannot pay it privately, nothing is sent.",
    ],
    approvals: "Two approvals in Shield: the words first, then the offer. A long letter takes one more for each extra page. The offer is never sent before its words.",
    button: "Send the job offer",
    sending: "Sending the job offer",
    fix: "Some fields need a change. Nothing was sent.",
  },
  sent: {
    title: "Offers you sent here",
    states: {
      sent: "Sent",
      asking: "Waiting for Shield",
      failed: "Not sent",
      uncertain: "May have been sent",
      given_up: "Given up",
      accepted: "Accepted",
    },
    deadline: leftToAccept,
    closing: `${cap(LAST_STRETCH)} or less to the deadline. An acceptance already sent can still arrive until then.`,
    deadlinePassed: "The deadline has passed",
    retry: "Try again",
    giveUp: "Give up",
    check: "Check for acceptances",
    checkLine: "Shield asks before it shows this app your records.",
    checked: (n: number) => (n === 0 ? "No new acceptances." : n === 1 ? "1 offer was accepted." : `${n} offers were accepted.`),
  },
  find: {
    lead: "This business may send you a job offer. Accept it before work starts.",
    button: "Check for job offers",
    checkLine: "Shield asks before it shows this app your records.",
    none: "No job offer yet. Ask for one before work starts; without it you cannot review this business.",
    ignored: (n: number) => (n === 1 ? "1 offer from outside your conversations was left out." : `${n} offers from outside your conversations were left out.`),
  },
  accept: {
    text: "This business offers to take this job. Accept it before work starts: accepting is what lets you review the job later, and the business cannot take that back.",
    deadline: leftToAccept,
    whatTitle: "What is sent",
    what: [
      `Public: the last block your acceptance can be added in, ${LAST_STRETCH} from now. Never the offer's deadline, not your account, not the business.`,
      `You can accept until ${LAST_STRETCH} before the deadline. After that this app does not send an acceptance.`,
      "Shield's proving service sees the offer while it proves, so it can tell this account accepted an offer from that business.",
      "The fee is paid privately. If Shield cannot pay it privately, nothing is sent.",
    ],
    button: "Accept the job offer",
    accepting: "Accepting",
    states: {
      open: "Open",
      accepted: "Accepted",
      accepting: "Being accepted",
      bad_offer: "Not a usable offer",
      not_this_business: "Not from this business",
      person_account: "From a person's account",
      past_accept_by: "Too late to accept here",
      unchecked: "Not checked",
    } satisfies Record<OfferState, string>,
    lines: {
      accepted: "You accepted this job offer. Paying for the work happens in Hewn, not here.",
      accepting: "Your acceptance is on its way. Check again in a few minutes.",
      bad_offer: "This offer's deadline is not one this app sets, so it cannot be accepted here. Do not start work on it.",
      not_this_business: "This offer does not come from the account that holds this conversation's business name now. Do not start work on it.",
      person_account: "This offer comes from a person's account, which is never reviewed. Do not start work on it.",
      past_accept_by: CANNOT_ACCEPT,
      unchecked: "The chain could not be read, so this offer was not checked. Check again in a moment.",
    } satisfies Record<Exclude<OfferState, "open">, string>,
    giveUp: "Give up",
    givenUp: "The acceptance was given up. Nothing more is sent.",
  },
  outcome: {
    sentOffer: "The job offer is on chain.",
    wordsFirst: "The words of the offer did not go, so the offer was not sent.",
    accepted: "You accepted the job offer.",
    declined: "You declined it in Shield. Nothing was sent.",
    not_allowed: "Shield did not allow this call. Nothing was sent.",
    refused: "The wallet refused it before sending. Nothing was sent.",
    rejected: "The chain refused it. Nothing changed.",
    wallet_failed: "Shield could not send it. Nothing was sent.",
    uncertain: "Shield did not say whether it was sent. It may still land. Try again looks for it first, and sends the same offer, never a different one.",
  } satisfies Record<OutboxProblem | "sentOffer" | "accepted" | "wordsFirst", string>,
  refusal: {
    not_live: "The reviews program is not live yet. Nothing was sent.",
    chain_unreadable: "The chain could not be read just now. Nothing was sent. Try again in a moment.",
    records_unreadable: "Your records could not be read in Shield. Nothing was sent. Approve the request in Shield, then try again.",
    damaged: "What this account keeps for job offers did not read. Nothing was sent.",
    not_a_business: "Only a business account sends job offers. Nothing was sent.",
    no_name: "This account has no name yet. Nothing was sent.",
    name_not_held: "This account does not hold its name on chain now. Nothing was sent.",
    person_account: "This is a person's account on chain. Nothing was sent.",
    offers_closed: "The reviews program is not taking new offers right now. Nothing was sent.",
    no_conversation: "That conversation is not here. Nothing was sent.",
    not_connected: "You are not connected in this conversation yet. Nothing was sent.",
    to_self: "An offer cannot go to your own account. Nothing was sent.",
    bad_days: `Write a whole number of days from ${MIN_OFFER_DAYS} to ${MAX_OFFER_DAYS}. Nothing was sent.`,
    bad_terms: "The terms of this offer could not be read. Nothing was sent.",
    bad_partner: "This offer names a partner app this version of the app does not know. Nothing was sent.",
    partner_retired: "That partner app is no longer on the list on chain. Nothing was sent. Choose another, or no partner app.",
    partner_not_listed: "That partner app is not on the list on chain. Nothing was sent. Choose another, or no partner app.",
    wrong_kind: "That kind of offer does not fit their account: a person's account takes a job or customer work, a business's takes business to business. Nothing was sent.",
    kind_unknown: "Their kind of account could not be found on chain. Nothing was sent.",
    message_refused: "The message that carries the terms could not be made in this conversation. Nothing was sent.",
    message_not_sent: "The words of the offer were not handed to Shield, so the offer was not sent. Try again.",
    bad_input: "That offer could not be made. Nothing was sent.",
    full: "This account keeps as many offers as it can. Nothing was sent.",
    in_progress: "This is being sent from another tab. Nothing more was sent.",
    no_entry: "There is nothing to send again.",
    still_pending: "The last try may still land. Wait a few minutes, then try again.",
    given_up: "This offer was given up. It is not sent again.",
    may_still_land: "The last try may still land, so it is kept for now.",
    past_accept_by: CANNOT_ACCEPT,
    too_many_tries: "This was tried too many times. Give it up, then send a new offer.",
    no_offer: "That offer is not in your records. Nothing was sent.",
    not_this_business: "This offer does not come from this conversation's business. Nothing was sent. Do not start work on it.",
    bad_offer: "This offer's deadline is not one this app sets, so it cannot be accepted here. Nothing was sent. Do not start work on it.",
    already_accepted: "You accepted this offer already. Nothing more was sent.",
  } satisfies Record<OfferRefusal | AcceptRefusal, string>,
  page: {
    title: "Job offers",
    lead: "Job offers sent and received in your conversations. An accepted offer is what lets a customer review a business.",
    sentTitle: "Offers you sent",
    receivedTitle: "Offers you received",
    acceptedTitle: "Jobs you accepted",
    noneSent: "No job offers sent yet.",
    noneReceived: "No job offers found. Check for them, or ask the business for one in your conversation.",
    open: "Open the conversation",
    unnamed: "An account with no name",
  },
} as const;

/** The words for an offer state's line, or null for an open offer. */
export const stateLine = (state: OfferState): string | null => (state === "open" ? null : OFFERS.accept.lines[state]);

/** The words for a send that did not end on chain. An acceptance the chain refused gets the "do not start work" line. */
export function outcomeLine(problem: OutboxProblem, side: "offer" | "accept"): string {
  if (side === "accept" && problem === "rejected") return CANNOT_ACCEPT;
  return OFFERS.outcome[problem];
}
