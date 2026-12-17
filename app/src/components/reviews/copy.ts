// Every word the job offer pages show: the panel in a conversation (the business's offers and the
// offer form, or find, check and accept one) and the "Job offers" page. Plain and direct, no dashes
// for pauses, nothing from fishing. What is not live says so (rule K-04): the reviews program is not
// deployed, so no offer is sent or accepted until it is, and taking a hand-off to a partner app is
// being built. The words say what docs/architecture/HANDOFF.md, part 10, allows now that slices H2
// to H9 are built: the form's (`form`) for sending, the accept side's (`accept`, `extend`) for
// receiving, each failed check of part 5 with its own words, the onward choice and its notice,
// extending; the export's (`export`) what part 7 says: the code shown once and kept nowhere, the
// warning for an offer accepted twice, and that no partner app reads the file yet. Paying for the
// work is never said to happen anywhere today (slice H10): accepting gives each side a hand-off
// record, and this app moves no money.

import { MAX_OFFER_DAYS, MIN_OFFER_DAYS, PRODUCT_NAME, partnerApp } from "@kalux/core";
import type { OutboxProblem } from "../../messages/outbox";
import type { ExportRefusal } from "../../reviews/export";
import type { ExtendRefusal } from "../../reviews/extend";
import type { AcceptRefusal, OfferRefusal, OfferState } from "../../reviews/service";
import { ACCEPT_WINDOW_BLOCKS } from "../../reviews/window";
import type { Until } from "../when/days";
import { DAY_WORDS, blocksTime, cap, realDays, withPace } from "../when/days_copy";

/** The last stretch before an offer's deadline in which this app no longer sends an acceptance (window.ts beforeBound), at the measured pace: "about 45 minutes (1,200 blocks)". */
const LAST_STRETCH = blocksTime(ACCEPT_WINDOW_BLOCKS);

export const OFFERS_PATHS = { home: "/offers/" } as const;

/** The first partner app, by its id in core's table (part 9), named in words only. */
const FIRST_PARTNER = partnerApp(1)?.name ?? "a partner app";

/** What this app does with money for a job, as docs/architecture/HANDOFF.md, part 10, allows. Exactly as written. */
export const MONEY = `Accepting gives each side a private hand-off record. ${PRODUCT_NAME} moves no money. The agreement and the payment are for a partner app to make from that record; taking a hand-off to ${FIRST_PARTNER} is being built.`;

/** Part 10's line on the fee, said beside each private fee: moving credits just before sending ties the two together. */
const CREDITS_AHEAD = "Move credits to private ahead of time. Doing it just before you send points at what you send.";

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
  money: MONEY,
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
    /** Part 10, said to the business before it sends. */
    final: `Once sent, an offer cannot be withdrawn or shortened on chain. You can move its deadline later. This app stops showing Accept while your business does not hold its name, or while the partner app the offer names is not on ${PRODUCT_NAME}'s list.`,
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
      CREDITS_AHEAD,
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
    /** Two unspent copies of one offer (HANDOFF.md, part 5, "A second copy"). Exactly as written. */
    twice: "This offer reached the chain twice. One acceptance is enough; a changed app on the other side could accept both.",
    /** Part 2, step 16, when `onward` in the JobAccepted is not the account the offer was made to. */
    otherOnward: (address: string) =>
      `The other side named another account for the partner app: ${address}. ${PRODUCT_NAME} cannot tell whose it is. Confirm it in the conversation before you sign anything there.`,
  },
  /** Extend: the business moves an offer's deadline later (part 2, step 19). */
  extend: {
    open: "Extend",
    close: "Close",
    heading: "Move the deadline later",
    daysLabel: "Days from now",
    daysHint: `A whole number from ${MIN_OFFER_DAYS} to ${MAX_OFFER_DAYS}. The new deadline is the end of a whole day at least that many days ahead, and it must be later than the one now. ${DAY_WORDS.dayHere}`,
    lines: [
      "A deadline can only move later. Once sent, an offer cannot be withdrawn or shortened on chain.",
      "To the other account, privately: a slip with the new deadline. Public: that some offer's deadline was moved later, and when. Not which offer, to when, or by whom.",
      "One approval in Shield. The fee is paid privately. If Shield cannot pay it privately, nothing is sent.",
      CREDITS_AHEAD,
    ],
    button: "Extend the offer",
    sending: "Extending",
    done: "The new deadline is on chain.",
    states: {
      asking: "Extension waiting for Shield",
      failed: "Extension not sent",
      uncertain: "Extension may have been sent",
    },
    retry: "Try the extension again",
    giveUp: "Forget the extension",
    givenUp: "The extension was forgotten. If a try lands anyway, its deadline shows here once read.",
    refusal: {
      not_live: "The reviews program is not live yet. Nothing was sent.",
      chain_unreadable: "The chain could not be read just now. Nothing was sent. Try again in a moment.",
      records_unreadable: "Your records could not be read in Shield. Nothing was sent. Approve the request in Shield, then try again.",
      damaged: "What this account keeps for job offers did not read. Nothing was sent.",
      full: "This account keeps as many extensions as it can. Nothing was sent.",
      in_progress: "This offer is being sent or extended from another tab. Nothing more was sent.",
      bad_days: `Write a whole number of days from ${MIN_OFFER_DAYS} to ${MAX_OFFER_DAYS}. Nothing was sent.`,
      bad_input: "That extension could not be made. Nothing was sent.",
      no_offer: "That offer is not kept here. Nothing was sent.",
      already_accepted: "This offer was accepted, so there is nothing to extend. Nothing was sent.",
      not_on_chain: "No copy of this offer is in your records yet, so it cannot be extended. Nothing was sent. Check for acceptances, then try again.",
      not_later: "That deadline is not later than the one the offer has now. Choose more days. Nothing was sent.",
      still_pending: "The last try may still land. Wait a few minutes, then try again.",
      no_entry: "There is no extension to send again.",
    } satisfies Record<ExtendRefusal, string>,
  },
  find: {
    lead: "This business may send you a job offer. Accept it before work starts. Accept appears only when the terms you were sent match the offer.",
    button: "Check for job offers",
    checkLine: "Shield asks before it shows this app your records.",
    none: "No job offer yet. Ask for one before work starts; without it you cannot review this business.",
    ignored: (n: number) => (n === 1 ? "1 offer from outside your conversations was left out." : `${n} offers from outside your conversations were left out.`),
  },
  accept: {
    text: "Accept it before work starts: accepting is what lets you review the job later, and the business cannot take that back.",
    /** The kind in words, above the terms (part 5): a person's account cannot tell kind 1 from kind 2 by itself; the business picked. */
    kinds: {
      1: "Offered as a job, not as customer work",
      2: "Offered as customer work, not as a job",
      3: "Offered business to business",
    },
    termsTitle: "The terms",
    endDate: "End date",
    notSet: "Not set",
    notFixed: "Not fixed",
    dueOnReceipt: "Due on receipt",
    governs: "The terms above are the offer. The letter below cannot change them.",
    letterTitle: "Letter",
    noLetter: "No letter.",
    deadlineTitle: "Deadline",
    partnerTitle: "Partner app",
    noPartner: "No partner app. The offer can be accepted and the job reviewed. It can never be handed to a partner app.",
    partnerBeingBuilt: "Taking a hand-off to a partner app is being built.",
    extended: "The business moved this offer's deadline later.",
    onward: {
      legend: "The account that takes the hand-off",
      lead: "Accepting gives each side a private hand-off record, for the partner app. Choose which of your accounts gets yours.",
      mine: "This account",
      mineLine: "If it is the account you use here, that app can see this account's other job offers and review tickets, and so which reviews you wrote.",
      other: "Another account",
      otherLine: "If it is another account, the app sees only the hand-offs sent there; it may still learn this account's address, because the network gives every record the address that signed for it. The business learns that account too.",
      address: "Its Aleo address",
      addressHint: "Starts with aleo1. Copy it from the wallet that holds the account.",
      bad: "That is not an Aleo address. Check it and type it again.",
      business: "That is the business's own account. Name one of yours.",
      zero: "That is the zero address, which no one holds. Name one of your accounts.",
      confirmTitle: "Check the account",
      confirmLead: "The hand-off goes to this account:",
      confirm: "This cannot be changed. If the address is wrong the hand-off is lost; only a new offer replaces it.",
      confirmButton: "Accept, with this account",
      change: "Change it",
    },
    wordsOnly: "The words of an offer arrived; the offer itself has not",
    wordsOnlyLine: "Nothing can be accepted yet. Check again later, or ask the business whether it sent the offer.",
    deadline: leftToAccept,
    whatTitle: "What is sent",
    what: [
      `Public: the last block your acceptance can be added in, ${LAST_STRETCH} from now. Never the offer's deadline, not your account, not the business.`,
      `You can accept until ${LAST_STRETCH} before the deadline. After that this app does not send an acceptance.`,
      "When the business moved the deadline later, public too: that some offer had been extended. Not which, or whose.",
      "Shield's proving service sees both accounts, the account you name for the hand-off, the kind, the deadline, the terms hash, the partner and the hand-off value when it proves, and can tell which review is yours. It never sees the terms or the export code.",
      "The fee is paid privately. If Shield cannot pay it privately, nothing is sent.",
      CREDITS_AHEAD,
    ],
    button: "Accept the offer",
    accepting: "Accepting",
    accepted: "Accepted",
    acceptedLine: `You accepted this job offer. Accepting gives each side a private hand-off record. ${PRODUCT_NAME} moves no money.`,
    states: {
      open: "Open",
      second_copy: "A second copy",
      accepting: "Being accepted",
      bad_offer: "Not a usable offer",
      not_this_business: "Not from this business",
      person_account: "From a person's account",
      unknown_kind: "Not an offer this app reads",
      kind_mismatch: "Not for this kind of account",
      partner_gone: "Partner app retired",
      partner_unlisted: "Partner app not listed",
      partner_unknown: "Partner app unknown",
      no_terms: "Its words do not match",
      past_accept_by: "Too late to accept here",
      unchecked: "Not checked",
    } satisfies Record<OfferState, string>,
    lines: {
      second_copy: "A second copy of an offer you already accepted. Nothing new was accepted. For a new job, ask the business for a new offer.",
      accepting: "Your acceptance is on its way. Check again in a few minutes.",
      bad_offer: "This offer's deadline is not one this app sets, so it cannot be accepted here. Do not start work on it.",
      not_this_business: "This offer does not come from the account that holds this conversation's business name now. Do not start work on it.",
      person_account: "This offer comes from a person's account, which is never reviewed. Do not start work on it.",
      unknown_kind: "This offer is of a kind this version of the app does not read, so it cannot be accepted here. Do not start work on it.",
      kind_mismatch: "This kind of offer does not fit this account: a person's account takes a job or customer work, a business's takes business to business. It cannot be accepted here. Do not start work on it.",
      partner_gone: `The partner app this offer names is no longer on ${PRODUCT_NAME}'s list. Ask for a new offer.`,
      partner_unlisted: `This offer names a partner app that is not on ${PRODUCT_NAME}'s list.`,
      partner_unknown: `This offer names a partner app this version of ${PRODUCT_NAME} does not know.`,
      no_terms: "No words in this conversation match this offer, so its terms cannot be shown and it cannot be accepted here. Do not start work on it. Ask the business to send the offer again.",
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
    second_copy: "This is a second copy of an offer you already accepted. Nothing was sent.",
    unknown_kind: "This offer is of a kind this version of the app does not read. Nothing was sent. Do not start work on it.",
    kind_mismatch: "This kind of offer does not fit this account. Nothing was sent. Do not start work on it.",
    partner_gone: `The partner app this offer names is no longer on ${PRODUCT_NAME}'s list. Nothing was sent. Ask for a new offer.`,
    partner_unlisted: `This offer names a partner app that is not on ${PRODUCT_NAME}'s list. Nothing was sent.`,
    partner_unknown: `This offer names a partner app this version of ${PRODUCT_NAME} does not know. Nothing was sent.`,
    no_terms: "No words in this conversation match this offer. Nothing was sent. Do not start work on it.",
    bad_onward: "That is not an Aleo address. Nothing was sent. Check it and type it again.",
    onward_zero: "The hand-off cannot go to the zero address, which no one holds. Nothing was sent. Name one of your accounts.",
    onward_business: "The hand-off cannot go to the business's own account. Nothing was sent. Name one of yours.",
    onward_no_partner: "This offer names no partner app, so the hand-off stays with this account. Nothing was sent.",
    onward_changed: "The last try named another account for the hand-off, and it may still land. Nothing was sent. Wait a few minutes, or try again with the same account.",
  } satisfies Record<OfferRefusal | AcceptRefusal, string>,
  /** "Export for the partner app" (HANDOFF.md, part 7, slice H9): the terms sealed in a file, the code shown once. */
  export: {
    button: "Export for the partner app",
    lead: (app: string) =>
      `The terms of this job, sealed in a small file for ${app}, the partner app this offer names. You give the file and the code to that app yourself. ${PRODUCT_NAME} sends nothing.`,
    beingBuilt: (app: string) => `Taking a hand-off to ${app} is being built: it does not read this file yet.`,
    unknownApp: "the partner app",
    making: "Reading your records in Shield, then sealing the file. Nothing is signed.",
    wallet: "Connect Shield to the account linked to this one to export. Nothing was made.",
    /** Two JobAccepted records with one offer id (part 7). Exactly as written. */
    twice: "This offer was sent twice and accepted twice. One agreement is enough; a second is your choice.",
    choose: "Each acceptance has its own hand-off. Choose the one to export.",
    choiceMine: (n: number) => `Hand-off ${n}: to the account you made the offer to`,
    choiceOther: (n: number, address: string) => `Hand-off ${n}: to ${address}`,
    exportThis: "Export this one",
    codeTitle: "Export code",
    codeOnce: `Shown once. ${PRODUCT_NAME} does not keep it or the file: close this and both are gone from here. Write the code down before you close.`,
    fileTitle: "The file",
    save: "Save the file",
    textLabel: "The same file as text, to paste",
    copy: "Copy the text",
    copied: "Copied.",
    copyFailed: "Could not copy. The text is selected: copy it yourself.",
    keepApart: "Give the file and the code only to the partner app, never to a person. Anyone who holds both, and the hand-off record they belong to, can read the terms.",
    lost: "Lost the file or the code? Export again for a new file and a new code.",
    close: "Close and forget the code",
    closeChoice: "Close",
    fileName: `${PRODUCT_NAME.toLowerCase()}-hand-off.bin`,
    noPartner: "This offer names no partner app, so there is nothing to export.",
    otherOnward: "You named another account for the hand-off. That account holds it, not this one, and the business would give it the terms in the partner app; nothing is exported here. Taking a hand-off to a partner app is being built.",
    refusal: {
      not_live: "Exporting opens when the reviews program is live. Nothing was made.",
      damaged: "What this account keeps could not be read. Nothing was made.",
      records_unreadable: "Shield did not show this account's records. Nothing was made. Try again in a moment.",
      no_job: "This job is not kept on this device. Nothing was made.",
      not_accepted: "This offer is not accepted yet. Nothing was made.",
      no_partner: "This offer names no partner app, so there is nothing to export.",
      other_onward: "You named another account for the hand-off. That account holds it, not this one. Nothing was made.",
      no_record: "This account holds no hand-off record for this job. Check that Shield is connected to the account that accepted. Nothing was made.",
      no_words: "The terms kept here do not match the hand-off record, so no file was made. Nothing the partner app would refuse is exported.",
    } satisfies Record<ExportRefusal, string>,
  },
  page: {
    title: "Job offers",
    lead: "Job offers sent and received in your conversations. An accepted offer is what lets a customer review a business.",
    /** Part 10's first sentence, exactly as written. */
    privacy: "A job offer, its terms, its deadline and its acceptance are private. The chain shows which step was taken and when (an offer made, a deadline moved later, an acceptance, an acceptance of an offer whose deadline was moved) and, for an acceptance, the last block it may land in.",
    sentTitle: "Offers you sent",
    receivedTitle: "Offers you received",
    acceptedTitle: "Jobs you accepted",
    noneSent: "No job offers sent yet.",
    noneReceived: "No job offers found. Check for them, or ask the business for one in your conversation.",
    receivedBusinessTitle: "Offers to your business",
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
