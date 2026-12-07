// Every word of the opportunity pages: what opportunities are, posting one, editing it, closing it,
// and a business's own list. Plain and direct, no dashes for pauses, nothing from fishing. What is
// not live says so (rule K-04): the opportunities program is written and tested and not deployed,
// so nothing is posted until it is, and no page says an opportunity was made before the chain has
// it. Browsing other businesses' opportunities and responding to them are the next part.

import { OPPORTUNITY_BODY_BYTES as BODY_BYTES } from "@kalux/chain";
import { MAX_RESPONSE_KEYS, OPPORTUNITY_TEXT_LIMITS, PRODUCT_NAME } from "@kalux/core";
import { LEASE_MS } from "../../locks/hold";
import type { OutboxProblem } from "../../messages/outbox";
import { type OpportunityRefusal, RESEND_WAIT_MS, SETTLED_BLOCKS } from "../../opportunities/service";
import type { SendAction } from "../../opportunities/sending";
import { OPPORTUNITIES_PATHS } from "./paths";

export { OPPORTUNITIES_PATHS };

const n = (x: number) => x.toLocaleString("en-US");
const WAIT_MINUTES = Math.round(RESEND_WAIT_MS / 60_000);
const LEASE_SECONDS = Math.round(LEASE_MS / 1000);

export const OPPORTUNITIES = {
  nav: "Opportunities",
  title: (page: string) => `${page} | ${PRODUCT_NAME}`,
  sample: "Sample",
  sampleNote: "A sample business and sample opportunities, to show how these pages will look when the opportunities program is live. Nothing here was sent.",
  beingBuilt: "Being built",

  home: {
    heading: "Opportunities",
    lead: "Businesses post work to subcontract, supplies, partnerships and referrals, offered or sought, for other businesses to find.",
    business: "Post an opportunity for other businesses to read, and keep track of the ones you posted.",
    notBusiness: { title: "Only a business posts opportunities", line: "Worker and customer accounts do not post them." },
    next: { title: "Browsing and responding are being built", line: "Reading other businesses' opportunities and sending a sealed response to one come in the next part. Until then these pages are for posting your own." },
    post: "Post an opportunity",
    yours: "Your opportunities",
  },

  closed: {
    title: "Posting opens when the opportunities program is live",
    text: "The opportunities program is written and tested, and not deployed yet. You can fill in the form and see what would be posted. Nothing is sent from these pages until then.",
  },
  noWallet: {
    title: "Connect Shield to post",
    text: "An opportunity is sent from the Shield account linked to this business, and only Shield can send it.",
    action: "Go to your profile",
  },
  otherWallet: {
    title: "Shield is connected to another account",
    text: "This business posts only from the Shield account linked to it. Switch accounts in Shield, then connect again from your profile.",
    action: "Go to your profile",
  },
  noName: { title: "This business has no registered name yet", line: "An opportunity carries the business's registered name. Finish setup to post." },
  damaged: "What this account keeps for opportunities did not read. Nothing was changed.",

  standing: {
    reading: "Checking this business on the network",
    count: (open: number, onTheirWay: number, cap: number) =>
      `${n(open)} of ${n(cap)} open opportunities${onTheirWay > 0 ? `, and ${n(onTheirWay)} on ${onTheirWay === 1 ? "its" : "their"} way` : ""}. Expired ones count until you close them.`,
    failed: "The network could not be read just now, so the cap, the fee setting and the business name were not checked. Nothing is sent until they are.",
    readAgain: "Check again",
  },

  form: {
    heading: "Post an opportunity",
    lead: "Write it as you want other businesses to read it. Everything on this form is public once it is posted.",
    title: "Title",
    titleHint: `Up to ${n(OPPORTUNITY_TEXT_LIMITS.title)} bytes. Say what it is, such as "Tear-offs to subcontract, three houses".`,
    area: "Area",
    areaHint: "The town or region, if it matters. You can leave it empty.",
    description: "Description",
    descriptionHint: `Up to ${n(OPPORTUNITY_TEXT_LIMITS.description)} bytes. What is offered or needed, how much, by when, and what you ask of the other business.`,
    descriptionCount: (bytes: number) => `${n(bytes)} of ${n(OPPORTUNITY_TEXT_LIMITS.description)} bytes`,
    fieldOfWork: "Field of work",
    fieldHint: "The field of the businesses it is for, or any field.",
    anyField: "Any field",
    fieldFixed: "The field of work stays as it was posted. To change it, close this one and post a new one.",
    kind: "Kind",
    direction: "Offered or sought",
    place: "Where the work is done",
    choose: "Choose one",
    valueType: "Value",
    valueTypeHint: "Leave it as not shown, or say what the value is for and the range.",
    valueMin: "Lowest value, in dollars",
    valueMinHint: "Leave it empty to show only the highest.",
    valueMax: "Highest value, in dollars",
    days: "Days it stays open",
    daysHint: "From 1 to 30, counted from the block the opportunity is written in. You can close it sooner.",
    daysOption: (d: number) => (d === 1 ? "1 day" : `${d} days`),
    fit: (bytes: number) => `Packed, the text takes ${n(bytes)} of the ${n(BODY_BYTES)} bytes an opportunity can hold.`,
    tooLong: `Packed, the text is over the ${n(BODY_BYTES)} bytes an opportunity can hold. Shorten the description.`,
    measuring: "Measuring the packed text",
    fixFirst: "Fix the fields marked above to send.",
  },

  preview: {
    heading: "How it reads",
    text: "The card as other businesses will see it, then the description.",
    about: "About it",
    empty: "Fill in the title, the kind, offered or sought, and where the work is done to see the card.",
    placeholderTitle: "Your title",
  },

  card: {
    posted: (when: string) => `Posted ${when}`,
    closes: (when: string) => `closes ${when}`,
    noValue: "Value not shown",
    placeJoin: ", ",
    nameNotHeld: "The business no longer holds this name",
    nameUnchecked: "The name could not be checked",
    status: { open: "Open", closed: "Closed", expired: "Expired", removed: "Removed" },
    value: (amount: string, per: string) => `${amount} ${per}`,
    upTo: (amount: string, per: string) => `Up to ${amount} ${per}`,
    range: (low: string, high: string, per: string) => `${low} to ${high} ${per}`,
  },

  publicNote: {
    heading: "What is public",
    tag: "Public",
    items: [
      "Everything on this form: the title, the area, the description, the field of work, the kind, whether it is offered or sought, where the work is done and the value.",
      "Your business name, and the Shield account that posted it, together on the same opportunity.",
      "When it was posted, when it was last changed, when it closes, and whether it is open, closed or removed.",
      "The opportunity's response key: the public half only. Businesses will use it to seal their responses to you.",
      "Each change you make. The chain keeps every version: an edit shows the new words, and the old ones stay in its history.",
    ],
    privateHeading: "What stays in this account",
    privateItems: [
      "The private halves of the opportunity's response keys: a P-256 key and an ML-KEM-768 seed for each, kept encrypted in this account on this device. Responses open only with them.",
      "The responses you receive, and who sent them, once responding is built.",
    ],
    prover: "Shield's proving service sees the whole opportunity, since all of it is public, and which account sends it.",
  },

  key: {
    made: "A new response key is made for this opportunity when you send it, and kept in this account before Shield is asked.",
    same: "The response key stays the same, so responses sealed before and after this change open with it.",
    newKey: "Make a new response key",
    newKeyHint: `The new key is sent with this change and kept in this account before Shield is asked. Every earlier key stays kept, so responses sealed to them still open. This account keeps up to ${n(MAX_RESPONSE_KEYS)} keys for one opportunity.`,
    kept: (count: number) => `${n(count)} of ${n(MAX_RESPONSE_KEYS)} response keys kept for this opportunity.`,
    full: `This opportunity has the ${n(MAX_RESPONSE_KEYS)} response keys this account keeps for one, so no new key can be made. You can still change it under its current key.`,
    noKey: {
      title: "This device does not hold this opportunity's response key",
      text: "You can change it here with a new response key, made and kept on this device. Responses sealed to the old key open only where that key is kept. You can also close the opportunity from here.",
      locked: "A new response key is needed to change it from this device, so this box stays ticked.",
    },
  },

  send: {
    kept: "This opportunity is kept under On their way above, and not posted. Try again or give it up there. Pressing Post again would make a second one, so the button is gone; open this page again to post a different one.",
    post: "Post the opportunity",
    edit: "Save the changes",
    close: "Close this opportunity for good",
    sending: "Sending",
    oneApproval: "It goes as one call to the opportunities program: one approval in Shield, with one fee paid in public credits. The program itself charges nothing while its fee setting is 0.",
  },

  stage: {
    waiting: "Waiting to send",
    checking: "Checking before Shield is asked",
    asking: "Waiting for your approval in Shield",
    following: "Sent, waiting for the chain",
    stillOpen: "Shield has not answered. Its prompt may still be open.",
    unfinished: "Not finished here. It may still be sending from another tab or window, or this page stopped before Shield answered.",
    failed: "Not sent",
    unknown: "Not known",
    retry: "Try again",
    discard: "Give up",
    problem: {
      declined: "You declined it in Shield.",
      not_allowed: "Shield was not given the opportunities program when you connected. Connect again to allow it.",
      refused: "This app stopped it before Shield was asked.",
      rejected: "The chain rejected it.",
      wallet_failed: "Shield could not send it.",
      uncertain: `Shield did not say whether it was sent. It may still reach the chain. Try again looks for it on chain first, and sends nothing while it may still be on its way. After ${WAIT_MINUTES} minutes Try again can send it again, and if the first one still reaches the chain, that pays a second fee.`,
    } satisfies Record<OutboxProblem, string>,
    action: { post: "New opportunity", update: "Change", close: "Close" } satisfies Record<SendAction, string>,
    discardPost: "Giving it up deletes its response key from this account. If Shield may have sent it, the key is kept until the chain shows it never landed, since it may still reach the chain.",
    discardChange: "Giving it up leaves the opportunity as the chain has it. A new response key made for this change stays kept.",
    discardChangeMaybe: (from: number) =>
      `Shield may have sent this change, so it may still reach the chain until the network is past the last block it can land in. It can be given up only from block ${n(from)}, once it is shown never to have landed. A new response key made for this change stays kept.`,
    notGivenUp: (title: string, from: number) => `${title}: it may still reach the chain, so it was not given up. It can be given up from block ${n(from)}. Nothing was changed.`,
    retried: (title: string) => `${title}: on chain.`,
    discarded: (title: string) => `${title}: given up.`,
    discardedKept: (title: string) => `${title}: given up. Its response key and its line stay in this account, since it may be on chain.`,
  },

  givenUp: {
    tag: "Given up",
    line: (landBy: number) =>
      `Shield may have sent it, so its response key and its line stay in this account. It cannot reach the chain after block ${n(landBy)}. It can be cleared from block ${n(landBy + SETTLED_BLOCKS + 1)}.`,
    unbounded: "Shield may have sent it, so its response key and its line stay in this account. No last block was kept for it, so this app cannot show that it never landed, and it cannot be cleared.",
    how: "Once the network reaches that block and the opportunity is not there, it never landed and never will, and you can clear it. If it lands, it becomes one of your opportunities.",
    clear: "Check and clear",
    checking: "Checking the network",
    cleared: (title: string) => `${title}: cleared. It never reached the chain, and its response key is deleted from this account.`,
    landed: (title: string) => `${title}: it reached the chain after all. It is one of your opportunities now, and its response key stays.`,
    notYet: (title: string, after: number) => `${title}: it may still land. It can be cleared from block ${n(after)}. Nothing was deleted.`,
  },

  oneTab: `This browser cannot hold a lock across tabs, so this account keeps a short note of which tab is sending a change. If that tab closes while sending, other tabs wait up to ${LEASE_SECONDS} seconds before they can try it again.`,

  done: {
    post: { title: "Your opportunity is posted", text: "The chain has it. Anyone can read it now." },
    edit: { title: "Your changes are posted", text: "The chain has the new version." },
    close: { title: "The opportunity is closed", text: "It shows as closed. Its response keys stay in this account." },
    yours: "Back to your opportunities",
  },

  refusal: {
    not_live: "The opportunities program is not live yet, so nothing was sent.",
    not_a_business: "Only a business posts opportunities.",
    no_name: "This business has no registered name yet.",
    name_not_held: "The network says this account does not hold the business name, so the program would refuse it. Nothing was sent.",
    person_name: "The network says this name is a person's, not a business's. Only a business name can post. Nothing was sent.",
    name_unchecked: "The business name could not be checked on the network just now. Nothing was sent. Try again in a moment.",
    fee_not_zero: "The opportunities program is not taking new opportunities now: its fee setting is not 0, and this app pays no fee to it. Nothing was sent.",
    over_cap: "This business has as many open opportunities as the program allows. Close one to post another. Nothing was sent.",
    chain_unreadable: "The network could not be read just now. Nothing was sent. Try again in a moment.",
    full: "This account holds as many opportunities as it can keep. Nothing was sent.",
    bad_opportunity: "Something in the opportunity does not check. Nothing was sent.",
    body_too_long: "Packed, the text is too long. Shorten the description.",
    bad_days: "Choose from 1 to 30 days.",
    pending: "A change to this opportunity is already on its way. Finish it or give it up first.",
    in_progress: "Another tab or window is working on this opportunity. Nothing was done here; try again in a moment.",
    no_opportunity: "There is no such opportunity from this business on the network.",
    not_yours: "That opportunity is not this business's.",
    not_open: "This opportunity is not open any more, so it cannot be changed or closed.",
    expired: "This opportunity has expired. It cannot be changed, only closed.",
    removed: "This opportunity was removed by the program's administrator. It cannot be changed or closed.",
    no_key: "This device does not hold the response key the opportunity carries now. Change it here with a new response key, or from the device that holds that key.",
    too_many_keys: `This opportunity already has the ${n(MAX_RESPONSE_KEYS)} response keys this account keeps for one. Change it without a new key. Nothing was sent.`,
    damaged: "What this account keeps for opportunities did not read. Nothing was changed.",
    no_entry: "There is nothing waiting to send for this opportunity.",
    still_pending: `Shield may still be sending the last try, and the chain does not have it yet. Nothing was sent again. Try again looks for it first; after ${WAIT_MINUTES} minutes it can send it again.`,
    given_up: "You gave this post up, so it is not sent again. Clear it once the network shows it never landed.",
    may_still_land: "It may still reach the chain, or the network may not show it yet. It stays as it is, and nothing was deleted.",
    unbounded: "No last block was kept for it, so this app cannot show that it never landed. It stays as it is, with its response keys.",
    not_given_up: "Only a post you gave up can be cleared.",
    too_many_tries: "This post has been tried as many times as this app keeps track of, so it is not sent again. Give it up, and clear it once the network shows it never landed. Nothing was sent.",
    not_ready: "This page is still opening. Try again in a moment.",
    closed: "Nothing is sent while the opportunities program is not live or Shield is not connected to this business.",
    unexpected: "Something went wrong on this page. If Shield was already asked, the change may still reach the chain: it shows under On their way once the page reads it again.",
    sample: "This is a sample. Nothing was sent.",
  } satisfies Record<OpportunityRefusal | "not_ready" | "closed" | "unexpected" | "sample", string>,

  edit: {
    heading: "Edit the opportunity",
    lead: "Change the words, the facts or how long it stays open. The business name and the field of work cannot change.",
    loading: "Reading the opportunity from the network",
    badLink: { title: "This link does not name an opportunity", line: "Open it from your opportunities to edit it." },
    note: "The change is public, like the opportunity. The new days are counted from the block the change is written in.",
  },

  close: {
    heading: "Close the opportunity",
    lead: "Closing ends the opportunity for every business that reads it.",
    warningTitle: "Closing is public and permanent",
    warning: [
      "Anyone can see that you closed it, and when.",
      "The opportunities program has no way to open a closed opportunity again. To offer or seek it again, post a new one.",
    ],
    keeps: "Its response keys stay in this account, so responses sealed to it can still be opened once responding is built.",
    confirm: "I understand that closing cannot be undone",
    confirmHint: "Tick this to close it.",
    expired: "It has expired already, and still counts toward your open opportunities until you close it.",
  },

  yours: {
    heading: "Your opportunities",
    lead: "Every opportunity this business posted, open or not, read from the network.",
    post: "Post an opportunity",
    edit: "Edit",
    close: "Close",
    actionsFor: (title: string) => `Actions for ${title}`,
    pendingHeading: "On their way",
    pendingText: "Changes kept in this account that the chain does not have yet.",
    pendingNone: "Nothing waiting to send.",
    empty: { title: "You have not posted an opportunity.", line: "Post one and it shows here, with how long it stays open." },
    notLive: { title: "Your opportunities show here once the opportunities program is live", line: "The program is written and tested, and not deployed yet. Nothing has been posted." },
    reading: "Reading your opportunities from the network",
    failed: "Your opportunities could not be read from the network just now.",
    readAgain: "Read again",
    more: "Show older ones",
    total: (count: number) => (count === 1 ? "1 opportunity posted" : `${n(count)} opportunities posted`),
    gap: "One opportunity here could not be read.",
    unread: "Its text could not be read.",
  },
} as const;

/** A refusal or a send's problem in words. */
export function refusalText(reason: string): string {
  const words = (OPPORTUNITIES.refusal as Record<string, string>)[reason];
  return words ?? OPPORTUNITIES.refusal.unexpected;
}

export const DAYS = Array.from({ length: 30 }, (_, i) => i + 1);
