// Every word of "Responses received": the responses other businesses sent to this business's
// opportunities, each one's marks, and what was set aside and why. Plain and direct, no dashes for
// pauses, nothing from fishing. What is not live says so (rule K-04): the letters, names and
// opportunities programs are written and tested and not deployed, so nothing is read and no
// response has been sent until they are. A response is shown with what the chain said of its
// sender's name when it was read, never as more than that.

import type { SetAsideReason } from "../../opportunities/received";

const n = (x: number) => x.toLocaleString("en-US");
const plural = (k: number, one: string, many: string) => (k === 1 ? `1 ${one}` : `${n(k)} ${many}`);

export const RECEIVED = {
  heading: "Responses received",
  lead: "Responses other businesses sent to the opportunities this business posted, newest first. Each one is a conversation in Messages, where you can write back.",
  sampleNote: "Sample responses from sample businesses, to show how this page will look when the programs are live. Nothing here was sent or received.",
  /** The line every responses page carries. */
  free: "A business name is free and unchecked. It shows the account registered as a business, not that a business stands behind it. One owner can hold many accounts.",
  homeLink: "Responses received",
  forOpportunity: (title: string) => `To: ${title}`,
  unknownTitle: "An opportunity this device has no title for",
  which: "Show responses to",
  everyOpportunity: "Every opportunity",
  back: "Back to opportunities",

  check: "Check for responses",
  checking: "Checking for responses",
  failed: "Responses could not be read just now. Nothing was changed.",
  damaged: "The responses kept in this account could not be read.",
  report: {
    none: "No new responses.",
    added: (k: number) => (k === 1 ? "1 new response." : `${n(k)} new responses.`),
    setAside: (k: number) => (k === 1 ? "1 set aside." : `${n(k)} set aside.`),
    deferred: (k: number) => (k === 1 ? "1 left for the next check." : `${n(k)} left for the next check.`),
    noKeys: "This device keeps no response key for your opportunities, so it cannot open responses to them. A device with a saved copy of this account can.",
  },

  notLive: {
    title: "Responses open when the programs are live",
    line: "The letters, names and opportunities programs are written and tested, and not deployed yet. Nothing has been posted, so no response has been sent.",
  },
  noWallet: {
    title: "Connect Shield to check for responses",
    text: "Responses arrive as records of the letters program that only the Shield account linked to this business can read. What is kept here already shows without it.",
    action: "Go to your profile",
  },
  otherWallet: {
    title: "Shield is connected to another account",
    text: "Responses are read only from the Shield account linked to this business. Switch accounts in Shield, then connect again from your profile.",
    action: "Go to your profile",
  },
  noName: { title: "This business has no registered name yet", line: "Responses go to the business that posted the opportunity. Finish setup to post one." },
  notBusiness: { title: "Only a business receives responses", line: "Responses go to the business that posted the opportunity. Worker and customer accounts do not post them." },
  empty: { title: "No responses yet", line: "When a business responds to one of your opportunities, it shows here and in Messages." },
  emptyOne: { title: "No responses to this opportunity yet", line: "When a business responds to it, it shows here and in Messages." },

  row: {
    from: "From",
    account: "Account that sent it",
    received: (date: string) => `Received ${date}`,
    nameAt: (height: number) => `The chain showed this account holding the name at block ${n(height)}.`,
    givenUpAt: (height: number) => `The chain shows this account gave the name up at block ${n(height)}.`,
    note: "Their note",
    noNote: "No note",
    listing: "Their listing",
    unread: (k: number) => plural(k, "unread message", "unread messages"),
    open: "Open the conversation",
    openFor: (who: string) => `Open the conversation with ${who}`,
  },

  marks: {
    label: "Marks",
    repeat: "Second response",
    repeatLine: "This account or name responded to this opportunity before. Both responses are kept.",
    outside: "Outside the field",
    outsideLine: "The business is registered in another field of work than this opportunity names.",
    givenUp: "Name given up",
    givenUpLine: "Sent under a name this account has since given up.",
  },

  setAside: {
    heading: "Set aside",
    lead: "These were left out and are not shown as responses. Only why each one was set aside is kept, with a fingerprint so it is not read again.",
    none: "Nothing has been set aside.",
    reasons: {
      junk: (k: number) => `${plural(k, "record", "records")} could not be opened as a response to you.`,
      other_opportunity: (k: number) => `${plural(k, "response", "responses")} named another opportunity than the one its key belongs to.`,
      duplicate: (k: number) => `${plural(k, "record", "records")} carried a response already received.`,
      bad_sender: (k: number) => `${plural(k, "record", "records")} came from something that is not an Aleo account.`,
      own_name: (k: number) => `${plural(k, "response", "responses")} came from this business's own name or account.`,
      refused_name: (k: number) => `${plural(k, "response", "responses")} carried a name this app keeps back.`,
      person_name: (k: number) => `${plural(k, "response", "responses")} carried a person's name, not a business's.`,
      forged: (k: number) => `${plural(k, "response", "responses")} carried a business name the sending account does not hold, and the chain does not show that account giving it up.`,
    } satisfies Record<SetAsideReason, (k: number) => string>,
  },

  kept: {
    heading: "What is kept, and where",
    items: [
      "Each response is checked once, when it is first read, and what was found is kept in this account, encrypted on this device. It is not checked again, so it reads the same after you lock and open the account, and on a device that opens a saved copy of it.",
      "Responses sealed to a key an edit replaced still open: every key this account made for an opportunity is kept.",
      "Reading responses sends no transaction and signs nothing. Checking each sender asks the public Aleo explorer about the name on the response, and about the sending account when that name was given up, so the explorer's operator sees, from your browser's address, the names and accounts this page looks up.",
      "The chain keeps only the last time a name was given up. If another account later took the name and gave it up too, a real response sent under it earlier is counted as forged on a device that had not read it before.",
    ],
  },
} as const;

export const setAsideText = (reason: SetAsideReason, k: number): string => RECEIVED.setAside.reasons[reason](k);
