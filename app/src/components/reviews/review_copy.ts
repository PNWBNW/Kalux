// Every word the review pages show: "Reviews" (a customer writes, revises and withdraws a review of
// a job it accepted; a business replies to reviews of it) and the reviews on a business's profile.
// Plain and direct, no dashes for pauses, nothing from fishing. What is not live says so (rule
// K-04): the reviews program is not deployed, so no review or reply is sent until it is. Nothing
// here names who wrote a review, and no line claims more than the program does: a review shows
// that its writer accepted a job offer from the business, nothing more.

import { REVIEW_TAGS, type ReviewTag } from "@kalux/core";
import type { OutboxProblem } from "../../messages/outbox";
import { ACCEPT_WINDOW_BLOCKS } from "../../reviews/service";
import type { ReviewRefusal } from "../../reviews/writing";
import type { Until } from "../when/days";
import { blocksTime, cap, withPace } from "../when/days_copy";

/** The last stretch before the time to review ends in which this app no longer sends a review (service.ts beforeBound), at the measured pace: "about 45 minutes (1,200 blocks)". */
const LAST_STRETCH = blocksTime(ACCEPT_WINDOW_BLOCKS);

export const REVIEWS_PATHS = { home: "/reviews/" } as const;

/** The label every review carries, exactly as written. */
export const REVIEW_LABEL = "From an account that accepted a job offer from this business";

/** What a review cannot show: the limits line, as the profile and the writing page show it. */
export const REVIEW_LIMITS =
  "A business can still review itself through accounts it controls. An accepted job offer shows that the business offered that account a job, not that any work was done or who is behind the account.";

/** The moved-name mark: the name's earlier holder keeps its reviews. */
export const MOVED_MARK = "This name was held by another account before; its reviews stay with that account.";

/** The timing and proving-service notice for the person writing (rule K-04). */
export const WRITER_NOTICE = [
  "Your review shows the block it was written in. Someone who knows when you hired this business may work out it was you.",
  "Shield's proving service sees your account while it proves.",
] as const;

/** The same notice as a reader of a profile sees it. */
export const READER_NOTICE =
  "Each review shows the block it was written in, so someone who knows when a customer hired this business may work out who wrote it. Shield's proving service sees the writer's account while it proves.";

/** A tag's words, from core's list. */
export const tagLabel = (t: ReviewTag): string => REVIEW_TAGS.entries.find((e) => e.key === t)?.label ?? t;

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n.toLocaleString("en-US")} ${many}`);

export const REVIEWS = {
  nav: "Reviews",
  sample: "Sample",
  beingBuilt: "Being built",
  sampleNote: "Sample reviews, to show how these pages will look when reviews are live. Nothing here was written or sent.",
  notLive: "Reviews open when the reviews program is live. Nothing is written or sent until then.",
  notLiveSend: "Writing reviews opens when the reviews program is live. Nothing was sent.",
  wallet: {
    none: "Connect Shield to the account linked to this one to write or reply to reviews. Nothing was sent.",
    other: "Shield is connected to another account than this one's. Nothing is sent or read.",
  },
  stars: {
    of: (n: number) => (n === 1 ? "1 of 5 stars" : `${n} of 5 stars`),
    option: (n: number) => (n === 1 ? "1 star" : `${n} stars`),
  },
  page: {
    title: "Reviews",
    lead: "Review a business you accepted a job offer from, and reply to reviews of your business. Reviews are public, and none names who wrote it.",
    jobsTitle: "Jobs you can review",
    noJobs: "No accepted job offers yet. A review needs a job offer you accepted from the business before work started.",
    offers: "Job offers",
    reviewJob: "Review this job",
    aboutTitle: "Reviews of your business",
    noneAbout: "No reviews of this account yet.",
    unnamed: "An account with no name",
    open: "Open the conversation",
    check: "Check for changes on chain",
    checkLine: "Looks for reviews and replies you sent that have reached the chain since.",
    checked: (landed: number, cleared: number) =>
      landed === 0 && cleared === 0 ? "Nothing new on chain." : [landed > 0 ? `${plural(landed, "change", "changes")} reached the chain.` : "", cleared > 0 ? `${plural(cleared, "given up send", "given up sends")} can no longer land and ${cleared === 1 ? "was" : "were"} forgotten.` : ""].filter(Boolean).join(" "),
  },
  window: {
    /** At the chain's measured pace, or in days of 28,800 blocks with the pace measured on testnet; until ACCEPT_WINDOW_BLOCKS before the window closes (service.ts beforeBound). */
    left: (until: Until) => withPace(until, `${cap(until.words)} left to review this job`),
    closing: `Too late to review this job here: this app stops sending reviews ${LAST_STRETCH} before the time to review ends.`,
    closed: "The time to review this job has ended.",
  },
  form: {
    tellFirst: "Tell the business first",
    tellFirstLine: "Optional. If something went wrong, you can say so in your conversation before you post.",
    starsLegend: "Stars",
    tagsLegend: "Tags (optional)",
    wordsLabel: "Your words (optional)",
    wordsHint: "Do not name people. Leave out street addresses, email addresses and phone numbers: a review with one is refused before anything is sent.",
    whatTitle: "What is public",
    what: [
      "Public while the review is shown: the stars, the tags, your words, the business account it is about, the job's id and the block it was written in.",
      "Not public: your account. It is never an input of on-chain code and never kept with the review.",
      ...WRITER_NOTICE,
      "The fee is paid privately. If Shield cannot pay it privately, nothing is sent.",
      "You can revise it once, and withdraw it. Withdrawing clears it and hides the reply; the chain keeps that a review of this job was withdrawn.",
      "Withdrawing clears the review from what the reviews program shows now, but the chain's history keeps the words for good. So does a revision: the words it replaced stay in the chain's history.",
      `You can post a review until ${LAST_STRETCH} before the time to review this job ends. After that this app does not send one.`,
    ],
    button: "Post the review",
    sending: "Posting",
  },
  yours: {
    title: "Your review",
    states: {
      posted: "Posted",
      revised: "Revised",
      withdrawn: "Withdrawn",
      asking: "Waiting for Shield",
      failed: "Not sent",
      uncertain: "May have been sent",
      given_up: "Given up",
    },
    change: { write: "The review", revise: "The revision", withdraw: "The withdrawal" },
    revisedLine: "You revised this review. It cannot be revised again.",
    withdrawnLine: "You withdrew this review. This job cannot be reviewed again.",
    givenUpLine: "Given up. Nothing more is sent; if the last try reaches the chain, this page shows it.",
    retry: "Try again",
    giveUp: "Give up",
  },
  revise: {
    button: "Revise the review",
    line: "You can revise it once. The revision replaces the stars, tags and words, and shows the block it was made in.",
    submit: "Post the revision",
    cancel: "Keep it as it is",
  },
  withdraw: {
    button: "Withdraw the review",
    confirm:
      "Withdrawing clears the stars, tags and words from what the reviews program shows now and hides the business's reply. The chain's history still keeps them. It cannot be undone, and this job cannot be reviewed again.",
    yes: "Yes, withdraw it",
    cancel: "Keep it",
  },
  reply: {
    label: "Your reply",
    hint: "Leave out street addresses, email addresses and phone numbers: a reply with one is refused before anything is sent.",
    whatTitle: "What is public",
    what: [
      "Public: your reply's words and the block it was added in, under the review.",
      "One reply to each version of a review. If the customer revises it, you can reply again.",
      "Do not name or describe the customer: the review does not say who wrote it, and your reply must not either.",
      "If the review is withdrawn or removed, your reply is hidden with it. The chain's history still keeps your words.",
      "The fee is paid privately. If Shield cannot pay it privately, nothing is sent.",
    ],
    button: "Post the reply",
    sending: "Posting",
    fromBusiness: "Reply from the business",
    toEarlier: "Reply from the business, to the earlier version",
    yours: "Your reply",
    unread: "The reply to this review did not read, so it is left out.",
    states: { asking: "Waiting for Shield", failed: "Not sent", uncertain: "May have been sent", given_up: "Given up", posted: "Posted" },
  },
  review: {
    written: (words: string) => `Written ${words}`,
    writtenAt: (block: number) => `Written in block ${block.toLocaleString("en-US")}`,
    replied: (words: string) => `Replied ${words}`,
    repliedAt: (block: number) => `Replied in block ${block.toLocaleString("en-US")}`,
    revised: "Revised",
    gap: "This review did not read, so it is left out.",
    noWords: "A rating alone, with no words.",
  },
  profile: {
    title: "Reviews",
    loading: "Reading reviews",
    notLive: "Reviews show here when the reviews program is live.",
    person: "A person's account is never reviewed.",
    failed: "Reviews could not be read just now.",
    retry: "Try again",
    none: "No reviews shown.",
    count: (n: number) => plural(n, "review shown", "reviews shown"),
    average: (avg: number) => `Average ${avg.toFixed(1)} of 5 stars`,
    soFar: "Of the reviews read so far. Show more to read the rest.",
    averageRule: "The average is of the shown reviews only. Withdrawn and removed reviews, and any that did not read, are left out.",
    leftOut: (n: number) => (n === 1 ? "1 withdrawn or removed review is left out." : `${n.toLocaleString("en-US")} withdrawn or removed reviews are left out.`),
    gaps: (n: number) => (n === 1 ? "1 review did not read and is left out." : `${n.toLocaleString("en-US")} reviews did not read and are left out.`),
    more: "Show more reviews",
  },
  outcome: {
    posted: "The review is on chain.",
    revised: "The revision is on chain.",
    withdrawn: "The review is withdrawn.",
    replied: "The reply is on chain.",
    forgotten: "It was surely never sent, or can no longer reach the chain, so it is forgotten.",
    givenUp: "Given up. Nothing more is sent.",
    declined: "You declined it in Shield. Nothing was sent.",
    not_allowed: "Shield did not allow this call. Nothing was sent.",
    refused: "The wallet refused it before sending. Nothing was sent.",
    rejected: "The chain refused it. Nothing changed.",
    wallet_failed: "Shield could not send it. Nothing was sent.",
    uncertain: "Shield did not say whether it was sent. It may still reach the chain. Try again looks for it first, and sends the same words, never different ones.",
  } satisfies Record<OutboxProblem | "posted" | "revised" | "withdrawn" | "replied" | "forgotten" | "givenUp", string>,
  refusal: {
    not_live: "The reviews program is not live yet. Nothing was sent.",
    chain_unreadable: "The chain could not be read just now. Nothing was sent. Try again in a moment.",
    records_unreadable: "Your records could not be read in Shield. Nothing was sent. Approve the request in Shield, then try again.",
    damaged: "What this account keeps for reviews did not read. Nothing was sent.",
    bad_words: "Check the form: something in it cannot be sent. Nothing was sent.",
    personal_detail: "The words hold what reads as a street address, an email address or a phone number. Nothing was sent.",
    too_long: "The words are too long to fit once packed. Shorten them. Nothing was sent.",
    no_job: "That job is not one you accepted in this account. Nothing was sent.",
    no_record: "The record this needs is not in your records in Shield. It may be spent already. Nothing was sent.",
    no_review: "There is no review of this job. Nothing was sent.",
    already_reviewed: "This job has a review already. Nothing more was sent.",
    already_revised: "This review was revised already. It cannot be revised again. Nothing was sent.",
    already_withdrawn: "This review was withdrawn already. Nothing was sent.",
    removed: "This review was removed. Nothing more can be done with it. Nothing was sent.",
    person_account: "The account this job was with is a person's on chain, which is never reviewed. Nothing was sent.",
    not_a_business: "The account this job was with is not a business on chain. Nothing was sent.",
    past_window: "The time to review this job has ended, or is too close to the end to send. Nothing was sent.",
    not_yours: "This review is not about your account. Nothing was sent.",
    not_shown: "This review is withdrawn or removed, so it cannot be answered. Nothing was sent.",
    already_replied: "You replied to this version of the review already. Nothing more was sent.",
    bad_input: "That could not be sent. Nothing was sent.",
    full: "This account keeps as many reviews as it can. Nothing was sent.",
    in_progress: "This is being sent from another tab. Nothing more was sent.",
    no_entry: "There is nothing to send again.",
    still_pending: "The last try may still reach the chain. Wait a few minutes, then try again.",
    given_up: "This was given up. It is not sent again.",
    too_many_tries: "This was tried too many times. Give it up.",
  } satisfies Record<ReviewRefusal, string>,
} as const;
