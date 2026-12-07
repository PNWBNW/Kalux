// Every word of the board, an opened opportunity with Respond, and "Your responses". Plain and
// direct, no dashes for pauses, nothing from fishing. What is not live says so (rule K-04): the
// opportunities and letters programs are written and tested and not deployed, so the board reads
// nothing and no response is sent until they are. Responses received have their words in
// ./received_copy.ts.

import { MAX_NOTE_BYTES, PRODUCT_NAME } from "@kalux/core";
import type { OutboxProblem } from "../../messages/outbox";
import type { RespondRefusal } from "../../opportunities/respond";

const n = (x: number) => x.toLocaleString("en-US");

export const RESPOND = {
  title: (page: string) => `${page} | ${PRODUCT_NAME}`,
  sampleNote: "Sample businesses and sample opportunities, to show how the board and responding will look when the programs are live. Nothing here was sent.",

  board: {
    heading: "Open opportunities",
    lead: "Opportunities other businesses posted, newest first.",
    which: "Show",
    all: "Every field of work",
    field: (label: string) => `${label}, and those open to any field`,
    anyOnly: "Only those open to any field",
    reading: "Reading opportunities from the network",
    failed: "The opportunities could not be read from the network just now.",
    readAgain: "Read again",
    more: "Show older ones",
    readCount: (read: number, total: number) => `${n(read)} of ${n(total)} read from the network.`,
    empty: { title: "No open opportunities here", line: "None read so far is open. Older ones may be further down, or choose another field." },
    notLive: {
      title: "The board opens when the opportunities program is live",
      line: "The program is written and tested, and not deployed yet. Nothing has been posted, so there is nothing to read.",
    },
    ended: (count: number) => (count === 1 ? "1 closed or ended opportunity left out." : `${n(count)} closed or ended opportunities left out.`),
    hiddenByName: (count: number) =>
      count === 1
        ? "1 hidden: the account that posted it no longer holds its business name, or the name could not be checked."
        : `${n(count)} hidden: the accounts that posted them no longer hold their business names, or the names could not be checked.`,
    shownByName: (count: number) => (count === 1 ? "1 shown with a mark: its business name is not held by the account that posted it, or could not be checked." : `${n(count)} shown with a mark: their business names are not held by the accounts that posted them, or could not be checked.`),
    showHidden: "Show them, marked",
    hideHidden: "Hide them again",
    keptBack: (count: number) => (count === 1 ? "1 left out: posted under a name this app keeps back." : `${n(count)} left out: posted under names this app keeps back.`),
    hideList: "Opportunities this app hides are left out and not counted. The list, and why each one is on it, is published in this app's source code.",
    gap: "One opportunity here could not be read.",
  },

  one: {
    heading: "Opportunity",
    back: "Back to opportunities",
    unread: { title: "This opportunity's text could not be read", line: "Its words or facts are not ones this app writes, so it is not shown." },
    about: "About it",
  },

  respond: {
    heading: "Respond",
    lead: "Write to the business that posted it. A response is sealed to the opportunity's response key, so only the account that keeps that key can open what you write.",
    noteLabel: "Your note",
    noteHint: `Up to ${n(MAX_NOTE_BYTES)} bytes. Say what you offer or need, and how to reach you.`,
    noteCount: (bytes: number) => `${n(bytes)} of ${n(MAX_NOTE_BYTES)} bytes`,
    noteOver: (bytes: number) => `Too long by ${n(bytes)} bytes. Shorten it to send.`,
    previewTitle: "What will be sent",
    previewTo: "To",
    previewAccount: "Account that posted it",
    previewOpportunity: "Opportunity",
    previewName: "Your business name",
    previewNote: "Note",
    previewNoNote: "No note",
    oneHello: "It goes as one signed record of the letters program: one approval in Shield, with a private fee.",
    send: "Send the response",
    sending: "Sending",
    once: "You can respond to an opportunity once from this account. A second response is refused before Shield is asked.",
    closed: {
      title: "Respond opens when the programs are live",
      text: "The opportunities and letters programs are written and tested, and not deployed yet. You can write a response and see what would be sent. Nothing is sent from this page until then.",
    },
    noWallet: {
      title: "Connect Shield to respond",
      text: "A response is sent from the Shield account linked to this business, and only Shield can send it.",
      action: "Go to your profile",
    },
    otherWallet: {
      title: "Shield is connected to another account",
      text: "This business responds only from the Shield account linked to it. Switch accounts in Shield, then connect again from your profile.",
      action: "Go to your profile",
    },
    notBusiness: { title: "Only a business responds to opportunities", line: "Worker and customer accounts can read the board." },
    noName: { title: "This business has no registered name yet", line: "A response carries the business's registered name. Finish setup to respond." },
    own: "This is your own opportunity, so there is nothing to respond to here.",
    notOpen: "This opportunity is not open, so this app sends no response to it.",
    responded: "You responded to this opportunity.",
    onItsWay: "Your response to this opportunity is kept in this account and not on chain yet.",
    yours: "Your responses",
    done: { title: "Your response is on chain", text: "The chain has it, in a record only the business's account receives, with a copy to yours. The business reads it when it next checks for responses, and it starts a conversation in Messages." },
    kept: "Your response is kept under Your responses, and not sent. Try again or give it up there.",
  },

  fee: {
    heading: "The fee is private",
    text: "A response is sent with a private fee, paid from a private credits record in Shield. A public fee would name your account in the same transaction, so this app never sends one for a response, and never falls back to one.",
    unknown: "This app cannot see whether your Shield account has a private credits record before Shield is asked. If it has none, Shield refuses and nothing is sent.",
    none: "Shield cannot pay this fee privately, so nothing was sent. Move some credits into a private record in Shield, then try again.",
  },

  before: {
    heading: "Before you send",
    tag: "Public",
    items: [
      "The opportunity, its business name and the account that posted it are public, for good.",
      "Your response is signed in Shield, and the letters program writes your account into the record as its sender. The business keeps a record that proves your account sent it, so it cannot be denied later.",
      "What you write is sealed with P-256 and ML-KEM-768 together, so recording it now and breaking P-256 later is not enough to read it.",
      "Anyone can see that a transaction called the letters program, which function it called, and the fee amount. The fee is paid from a private record, so it does not name your account.",
      "Shield's proving service sees which account sends it, and that it goes to the business's account under the lookup id every response to that business uses, so it can tell you wrote to that business. It sees only the sealed bytes, never what you wrote.",
    ],
  },

  limits: {
    heading: "What this app does not stop",
    items: [
      "Responding once is this app's own rule, kept in your account. The chain takes any letter, so another device without this account, another app or a second account could respond again.",
      "Closing an opportunity is the poster's step. This app sends nothing to a closed or ended one, but the chain would deliver a letter to one.",
      "A business name is free and unchecked. It shows the account registered as a business, not that a business stands behind it. One owner can hold many accounts.",
    ],
  },

  sent: {
    heading: "Your responses",
    lead: "Responses this business sent to other businesses' opportunities, and any still on their way.",
    pendingHeading: "On their way",
    pendingText: "Responses kept in this account that the chain does not have yet.",
    sentHeading: "Sent",
    empty: { title: "You have not responded to an opportunity.", line: "Open one on the board and respond, and it shows here." },
    notBusiness: { title: "Only a business responds to opportunities", line: "Worker and customer accounts do not send responses." },
    to: (business: string) => `To ${business}`,
    note: "Your note",
    noNote: "No note",
    answers: "Each one is a conversation with the business in Messages, where its answers come.",
    readAt: (when: string) => `Sent ${when}`,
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
    givenUp: "Given up",
    givenUpLine: "Shield may have sent it, so it stays in this account, and this app sends no second response to this opportunity.",
    problem: {
      declined: "You declined it in Shield.",
      not_allowed: "Shield was not given the letters program when you connected. Connect again to allow it.",
      refused: "This app stopped it before Shield was asked.",
      rejected: "The chain rejected it.",
      wallet_failed: "Shield could not send it. If it could not pay the fee privately, move credits into a private record and try again.",
      uncertain: "Shield did not say whether it was sent. It may still reach the chain. Try again looks for your own copy of it in Shield's records first, and sends nothing if it is there. If it is not there yet, Try again sends the same sealed response: if the first one lands too, the business gets it twice and you pay a second fee.",
    } satisfies Record<OutboxProblem, string>,
    discardNote: "Giving it up deletes it from this account, so you may respond to this opportunity again.",
    discardMaybe: "Shield may have sent it, so giving it up keeps it in this account, and this app sends no second response to this opportunity.",
    retried: (title: string) => `${title}: on chain.`,
    discarded: (title: string) => `${title}: given up.`,
    discardedKept: (title: string) => `${title}: given up. It stays in this account, since it may be on chain.`,
  },

  refusal: {
    not_a_business: "Only a business responds to opportunities.",
    no_name: "This business has no registered name yet.",
    own_opportunity: "This is your own opportunity.",
    closed: "This opportunity is closed. This app sends no response to it.",
    expired: "This opportunity has ended. This app sends no response to it.",
    removed: "This opportunity was removed, or this app's hide list names it. This app sends no response to it.",
    name_not_held: "The business name on this opportunity is no longer held by the account that posted it, so nothing is sent.",
    name_unchecked: "The business name on this opportunity could not be checked. Nothing was sent. Try again in a moment.",
    response_key_not_supported: "This opportunity's response key is of a kind this app cannot seal to yet. Nothing was sent.",
    too_long: `Your note is over ${n(MAX_NOTE_BYTES)} bytes. Shorten it to send.`,
    bad_note: "Something in the response does not check. Nothing was sent.",
    no_private_fee: "Shield cannot pay this fee privately, so nothing was sent. Move some credits into a private record in Shield, then try again. This app never pays a public fee for a response.",
    not_live: "The opportunities and letters programs are not live yet, so nothing was sent.",
    no_opportunity: "There is no such opportunity on the network. Nothing was sent.",
    opportunity_unchecked: "The opportunity could not be read on the network just now, so nothing was sent. Try again in a moment.",
    already_responded: "You responded to this opportunity already, or a response to it is on its way. Nothing was sent.",
    bad_response_key: "This opportunity's response key does not check. Nothing was sent.",
    full: "This account holds as many responses as it can keep. Nothing was sent.",
    damaged: "What this account keeps for responses did not read. Nothing was changed.",
    in_progress: "Another tab or window is working on this response. Nothing was done here; try again in a moment.",
    no_entry: "There is nothing waiting to send for this response.",
    given_up: "You gave this response up, so it is not sent again.",
    not_ready: "This page is still opening. Try again in a moment.",
    closed_page: "Nothing is sent while the programs are not live or Shield is not connected to this business.",
    unexpected: "Something went wrong on this page. If Shield was already asked, the response may still reach the chain: it shows under Your responses once the page reads it again.",
    sample: "This is a sample. Nothing was sent.",
  } satisfies Record<RespondRefusal | "not_ready" | "closed_page" | "unexpected" | "sample", string>,
} as const;

/** A refusal in words, or the general one for a reason this page has no words for. */
export function respondRefusalText(reason: string): string {
  const words = (RESPOND.refusal as Record<string, string>)[reason];
  return words ?? RESPOND.refusal.unexpected;
}
