// Every word of the posting pages: posting a job, editing it, closing it, and what "Your postings"
// adds for them. Plain and direct, no dashes for pauses, nothing from fishing. What is not live
// says so (rule K-04): the jobs program is not deployed, so nothing is posted until it is, and no
// page says a posting was made before the chain has it.

import { BODY_BYTES } from "@kalux/chain";
import { POSTING_TEXT_LIMITS, PRODUCT_NAME } from "@kalux/core";
import type { OutboxProblem } from "../../messages/outbox";
import { type PostRefusal, RESEND_WAIT_MS } from "../../post/service";
import type { SendAction, SendStatus } from "../../post/sending";
import { POST_ENDS } from "./ends_copy";
import { DAY_WORDS } from "../when/days_copy";

const n = (x: number) => x.toLocaleString("en-US");
const WAIT_MINUTES = Math.round(RESEND_WAIT_MS / 60_000);

export const POST = {
  title: (page: string) => `${page} | ${PRODUCT_NAME}`,
  sample: "Sample",
  sampleNote: "A sample business and sample postings, to show how these pages will look when posting is live. Nothing here was sent.",
  beingBuilt: "Being built",

  closed: {
    title: "Posting opens when the jobs program is live",
    text: "The jobs program is written and tested, and not deployed yet. You can fill in the form and see what would be posted. Nothing is sent from these pages until then.",
  },
  noWallet: {
    title: "Connect Shield to post",
    text: "A posting is sent from the Shield account linked to this business, and only Shield can send it.",
    action: "Go to your profile",
  },
  otherWallet: {
    title: "Shield is connected to another account",
    text: "This business posts only from the Shield account linked to it. Switch accounts in Shield, then connect again from your profile.",
    action: "Go to your profile",
  },
  notBusiness: { title: "Only a business posts jobs", line: "Worker and customer accounts read the board and apply. They do not post." },
  noName: { title: "This business has no registered name yet", line: "A posting carries the business's registered name. Finish setup to post." },
  damaged: "What this account keeps for postings did not read. Nothing was changed.",

  standing: {
    reading: "Checking this business on the network",
    count: (open: number, onTheirWay: number, cap: number) =>
      `${n(open)} of ${n(cap)} open postings${onTheirWay > 0 ? `, and ${n(onTheirWay)} on ${onTheirWay === 1 ? "its" : "their"} way` : ""}. Expired postings count until you close them.`,
    failed: "The network could not be read just now, so the cap and the business name were not checked. Nothing is sent until they are.",
    readAgain: "Check again",
  },

  form: {
    heading: "Post a job",
    lead: "Write the job as you want people to read it. Everything on this form is public once it is posted.",
    title: "Job title",
    titleHint: `Up to ${n(POSTING_TEXT_LIMITS.title)} bytes. Say what the job is, such as "Roofer, cedar shake and metal".`,
    location: "Location",
    locationHint: "The town or area. Needed unless the work is remote.",
    description: "Description",
    descriptionHint: `Up to ${n(POSTING_TEXT_LIMITS.description)} bytes. What the work is, the hours, what you need from someone, how to start.`,
    descriptionCount: (bytes: number) => `${n(bytes)} of ${n(POSTING_TEXT_LIMITS.description)} bytes`,
    fieldOfWork: "Field of work",
    jobKind: "Kind of work",
    placeType: "Where the work is done",
    choose: "Choose one",
    payType: "Pay",
    payTypeHint: "Leave it as not shown, or say how pay is given and the range.",
    payMin: "Lowest pay, in dollars",
    payMinHint: "Leave it empty to show only the highest.",
    payMax: "Highest pay, in dollars",
    days: "Days it stays open",
    daysHint: `From 1 to 30, counted from the block the posting is written in. You can close it sooner. ${DAY_WORDS.dayHere}`,
    daysOption: (d: number) => (d === 1 ? "1 day" : `${d} days`),
    fit: (bytes: number) => `Packed, the posting's text takes ${n(bytes)} of the ${n(BODY_BYTES)} bytes a posting can hold.`,
    tooLong: `Packed, the posting's text is over the ${n(BODY_BYTES)} bytes a posting can hold. Shorten the description.`,
    measuring: "Measuring the packed text",
    fixFirst: "Fix the fields marked above to send.",
  },

  preview: {
    heading: "How it reads on the board",
    text: "The card as the board shows it, then the description as the posting's page shows it.",
    about: "About the job",
    empty: "Fill in the title, the field and kind of work and where it is done to see the card.",
    placeholderTitle: "Your job title",
  },

  publicNote: {
    heading: "What is public",
    tag: "Public",
    items: [
      "Everything on this form: the title, the location, the description, the field and kind of work, where it is done and the pay.",
      "Your business name, and the Shield account that posted it, together on the same posting.",
      "When it was posted, when it was last changed, when it closes, and whether it is open, closed or removed.",
      "The posting's hiring key: the public half only. People use it to seal their applications to you.",
      "Each change you make. The chain keeps every version: an edit shows the new words, and the old ones stay in its history.",
    ],
    privateHeading: "What stays in this account",
    privateItems: [
      "The private halves of the posting's hiring key: a P-256 key and an ML-KEM-768 seed, kept encrypted in this account on this device. Applications open only with them.",
      "The applications you receive, and who sent them.",
    ],
    prover: "Shield's proving service sees the whole posting, since all of it is public, and which account sends it.",
  },

  key: {
    made: "A new hiring key is made for this posting when you send it, and kept in this account before Shield is asked.",
    same: "Your hiring key stays the same, so applications sent before and after this change open with it.",
    noKey: {
      title: "This device does not hold this posting's hiring key",
      text: "Editing sends the posting's hiring key again, and only the device that posted it holds the private halves. Edit from that device. You can still close the posting from here.",
    },
  },

  send: {
    post: "Post the job",
    edit: "Save the changes",
    close: "Close this posting for good",
    sending: "Sending",
    oneApproval: "It goes as one call to the jobs program: one approval in Shield, with one fee paid in public credits.",
  },

  stage: {
    waiting: "Waiting to send",
    checking: "Checking before Shield is asked",
    asking: "Waiting for your approval in Shield",
    following: "Sent, waiting for the chain",
    stillOpen: "Shield has not answered. Its prompt may still be open.",
    unfinished: "Not finished here. It may still be sending from another tab or window, or this page stopped before Shield answered.",
    onChain: "On chain",
    failed: "Not sent",
    unknown: "Not known",
    retry: "Try again",
    discard: "Give up",
    problem: {
      declined: "You declined it in Shield.",
      not_allowed: "Shield was not given the jobs program when you connected. Connect again to allow it.",
      refused: "This app stopped it before Shield was asked.",
      rejected: "The chain rejected it.",
      wallet_failed: "Shield could not send it.",
      uncertain: `Shield did not say whether it was sent. It may still reach the chain. Try again looks for it on chain first, and sends nothing while it may still be on its way. After ${WAIT_MINUTES} minutes Try again can send it again, and if the first one still reaches the chain, that pays a second fee.`,
    } satisfies Record<OutboxProblem, string>,
    status: { waiting: "Waiting to send", asking: "Sending", failed: "Not sent", given_up: POST_ENDS.givenUp.tag } satisfies Record<SendStatus, string>,
    action: { post: "New posting", update: "Change", close: "Close" } satisfies Record<SendAction, string>,
    discardPost: "Giving it up deletes its hiring key from this account. If Shield may have sent it, the key is kept until the chain shows the posting never landed, since it may still reach the chain and receive applications.",
    retried: (title: string) => `${title}: on chain.`,
    discarded: (title: string) => `${title}: given up.`,
    discardedKept: (title: string) => `${title}: given up. Its hiring key and its line stay in this account, since it may be on chain.`,
  },

  done: {
    post: { title: "Your job is on the board", text: "The chain has it. Anyone can read it now." },
    edit: { title: "Your changes are on the board", text: "The chain has the new version." },
    close: { title: "The posting is closed", text: "The board shows it as closed. Applications you received stay in this account." },
    open: "Open the posting",
    yours: "Back to your postings",
  },

  refusal: {
    not_live: "The jobs program is not live yet, so nothing was sent.",
    not_a_business: "Only a business posts jobs.",
    no_name: "This business has no registered name yet.",
    name_not_held: "The network says this account does not hold the business name, so the program would refuse it. Nothing was sent.",
    person_name: "The network says this name is a person's, not a business's. Only a business name can post. Nothing was sent.",
    name_unchecked: "The business name could not be checked on the network just now. Nothing was sent. Try again in a moment.",
    fee_not_zero: "The jobs program is not taking new postings now: its posting fee setting is not 0, and this app pays no fee. Nothing was sent.",
    over_cap: "This business has as many open postings as the program allows. Close one to post another. Nothing was sent.",
    chain_unreadable: "The network could not be read just now. Nothing was sent. Try again in a moment.",
    full: "This account holds as many postings as it can keep. Nothing was sent.",
    bad_posting: "Something in the posting does not check. Nothing was sent.",
    location_required: "A location is needed unless the work is remote.",
    body_too_long: "Packed, the posting is too long. Shorten the description.",
    bad_days: "Choose from 1 to 30 days.",
    pending: "A change to this posting is already on its way. Finish it or give it up first.",
    in_progress: "Another tab or window is working on this posting (sending, giving up, checking or clearing it). Nothing was done here; try again in a moment.",
    no_posting: "There is no such posting from this business on the network.",
    not_yours: "That posting is not this business's.",
    not_open: "This posting is not open any more, so it cannot be changed or closed.",
    expired: "This posting has expired. It cannot be changed, only closed.",
    removed: "This posting was removed by the jobs program's administrator. It cannot be changed or closed.",
    no_key: "This device does not hold this posting's hiring key. Edit it from the device that posted it.",
    damaged: "What this account keeps for postings did not read. Nothing was changed.",
    no_entry: "There is nothing waiting to send for this posting.",
    still_pending: `Shield may still be sending the last try, and the chain does not have it yet. Nothing was sent again. Try again looks for it first; after ${WAIT_MINUTES} minutes it can send it again.`,
    not_ready: "This page is still opening. Try again in a moment.",
    closed: "Nothing is sent while the jobs program is not live or Shield is not connected to this business.",
    unexpected: "Something went wrong on this page. If Shield was already asked, the change may still reach the chain: it shows under On their way in Your postings once the page reads it again.",
    sample: "This is a sample. Nothing was sent.",
    ...POST_ENDS.refusal,
  } satisfies Record<PostRefusal | "not_ready" | "closed" | "unexpected" | "sample", string>,

  edit: {
    heading: "Edit the posting",
    lead: "Change the words, the facts or how long it stays open. The business name cannot change.",
    loading: "Reading the posting from the network",
    badLink: { title: "This link does not name a posting", line: "Open the posting from your postings to edit it." },
    note: "The change is public, like the posting. The new days are counted from the block the change is written in.",
  },

  close: {
    heading: "Close the posting",
    lead: "Closing ends the posting on the board.",
    warningTitle: "Closing is public and permanent",
    warning: [
      "Anyone can see that you closed it, and when.",
      "The jobs program has no way to open a closed posting again. To hire for it again, post a new job.",
      "This app sends no more applications to it. Another app could still send one, and you could still read it.",
    ],
    keeps: "Applications you already received stay in this account, and you can still read and answer them from the posting's page.",
    confirm: "I understand that closing cannot be undone",
    confirmHint: "Tick this to close it.",
    expired: "It has expired already, and still counts toward your open postings until you close it.",
  },

  yours: {
    post: "Post a job",
    applications: "Applications received",
    edit: "Edit",
    close: "Close",
    actionsFor: (title: string) => `Actions for ${title}`,
    pendingHeading: "On their way",
    pendingText: "Changes kept in this account that the chain does not have yet.",
    pendingNone: "Nothing waiting to send.",
    pendingTitle: (title: string, action: SendAction) => (action === "close" ? `Closing: ${title}` : action === "update" ? `Changing: ${title}` : title),
    empty: { title: "You have not posted a job.", line: "Post one and it shows here, with how long it stays open." },
  },

  side: { post: "Post a job", yours: "Your postings" },
} as const;

/** A refusal or a send's problem in words. */
export function postRefusalText(reason: string): string {
  const words = (POST.refusal as Record<string, string>)[reason];
  return words ?? POST.refusal.unexpected;
}

export const DAYS = Array.from({ length: 30 }, (_, i) => i + 1);

export type { PostRefusal };
