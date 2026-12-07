// Every word of the worker's credentials pages (slice C5): "Your credentials", "Show a credential"
// and "Check a credential". Plain and direct, no dashes for pauses, nothing from fishing. The words
// of a checked credential itself (the heading "<name> says:", the warnings and the notes) are
// core's (`credentialWords`), with the standing, the issuer's account and a kept-back name added by
// the reader (`readerWords`), so every reader in the app reads the same sentences. What is not live
// says so (rule K-04): the credentials program is not deployed, so no credential can be kept, and
// the check cannot read the network, until it is.

import { CREDENTIAL_REFUSAL_TEXT, type PresentRefusal } from "@kalux/core";
import type { HeldStatus } from "../../credentials/held";
import type { ReaderRefusal, ReaderTrouble } from "../../credentials/reader";
import { fragmentHref } from "../address/fragment";

const n = (x: number) => x.toLocaleString("en-US");

export const HELD_PATHS = { mine: "/credentials/", show: "/credentials/show/", check: "/credentials/check/" } as const;

/** The Show page for one kept credential: its reference in this account's vault, after "#" as `id`. */
export const showHref = (ref: string) => fragmentHref(HELD_PATHS.show, { id: ref });

export const HELD = {
  sample: "Sample",
  sampleNote: "Sample credentials, to show how these pages will look when credentials are live. Nothing here was signed, sent or read from the network.",
  beingBuilt: "Being built",
  reading: "Reading",
  retry: "Read again",
  damaged: "What this account keeps for credentials did not read. Nothing was changed.",
  tabs: { label: "Credentials", mine: "Your credentials", check: "Check a credential", vouched: "Credentials you vouched" },

  notLive: {
    title: "Credentials open when the credentials program is live",
    text: "The credentials program is not deployed yet, so no business can vouch for you and nothing can be kept here. This page shows what you keep once it is.",
  },

  // ---- Your credentials -----------------------------------------------------------------------
  mine: {
    heading: "Your credentials",
    lead: "Credentials businesses vouched for you, kept in this account. Each is the business's word about your work. You choose which of its words anyone sees, and whether it names your account.",
    business: {
      title: "Credentials are kept by a person's account",
      text: "A business vouches for people it worked with, in answer to their request. Its list is Credentials you vouched.",
    },
    keptHeading: (count: number) => (count === 1 ? "1 kept" : `${n(count)} kept`),
    empty: "No credentials kept yet",
    emptyLine: "Ask a business you worked with for one, in your conversation with them. When it arrives you keep it there, and it is listed here.",
    from: "From",
    keptAt: (when: string) => `Kept ${when}`,
    show: "Show",
    status: {
      active: "Active",
      replaced: "Replaced",
      withdrawn: "Withdrawn",
      missing: "Not on the network",
      unreadable: "Not read just now",
      not_live: "Being built",
    } as Readonly<Record<HeldStatus["state"], string>>,
    statusLine: (s: HeldStatus): string => {
      if (s.state === "active") return `Vouched at block ${n(s.issuedAt)}. Its issuer has not replaced or withdrawn it.`;
      if (s.state === "replaced") return `Vouched at block ${n(s.issuedAt)}. The business marked it replaced at block ${n(s.changedAt)}. Ask them for the newer one.`;
      if (s.state === "withdrawn") return `Vouched at block ${n(s.issuedAt)}. The business withdrew it at block ${n(s.changedAt)}. Anyone who checks it sees that.`;
      if (s.state === "missing") return "The network does not hold this credential under the business's account. Anyone who checks it is told so.";
      if (s.state === "unreadable") return "The network could not be read just now. Read again.";
      return "The credentials program is not live yet, so its status is not read.";
    },
    nameNow: {
      held: "The business still holds the name it vouched under.",
      not_held: "The business no longer holds the name it vouched under. The credential stays what it was: vouched while it held the name.",
      unchecked: "Whether the business still holds its name was not read just now.",
    },
    asksHeading: (count: number) => (count === 1 ? "1 ask waiting" : `${n(count)} asks waiting`),
    asksLine: "Asked in a conversation, and not answered yet.",
    askedAt: (when: string) => `Asked ${when}`,
    arrivedHeading: "Arrived in your conversations",
    arrivedLine: "Credentials sent to you and not kept. Keep one in its conversation. One you leave there is set aside: nothing is kept and nothing is sent, and the business's list keeps the part that opens it.",
    arrivedState: {
      ready: "Ready to keep",
      waiting: "Waiting for the business's transaction",
      unreadable: "Not read just now",
    } as Readonly<Record<string, string>>,
    setAside: "Set aside",
    fromAccount: "From account",
    openConversation: "Open the conversation",
    privacyHeading: "What is private",
    privacy: [
      "What you keep here stays in this account's vault, on this device, and in a saved account file. It is never on the network in the clear.",
      "The network holds only that a business vouched for someone, with its status. Nothing there names you or says what the words are.",
      "Nobody sees a credential's words until you show them, and then only the words you choose.",
    ],
    checkLink: "Check a credential someone gave you",
  },

  // ---- Show -----------------------------------------------------------------------------------
  show: {
    heading: "Show a credential",
    lead: "Choose which of its words a reader sees. Its kind, and the expiry the business wrote, always go. The reader checks them against the network.",
    back: "Back to your credentials",
    none: {
      title: "This credential is not kept in this account",
      line: "Open Your credentials and choose one to show.",
    },
    legend: "What to show",
    hint: "Each field you choose goes as the business wrote it. The ones you leave out stay hidden, and the reader cannot tell what they say.",
    all: "All",
    noneChosen: "None",
    empty: "Left empty",
    alwaysHeading: "Always shown",
    always: (kind: string, expires: string) => `Kind: ${kind}. ${expires}`,
    noExpiry: "Does not expire.",
    expires: (month: string) => `Expires ${month}, as the business wrote it.`,
    bind: "Name my account in it",
    bindHint:
      "On: the reader sees your account and can tell the credential was vouched for that account. Off: it names nobody, and the reader cannot tell whose it is. A copy or a file can be passed on, so it is off unless you turn it on.",
    readerHeading: "What a reader sees",
    readerCount: (count: number) => (count === 1 ? "1 field chosen" : `${n(count)} fields chosen`),
    nothing: "Choose at least one field. Its kind alone says nothing about the work.",
    checking: "Checking it as a reader would",
    giveHeading: "Give it",
    give: "Copy the text, or save it as a file, and give it to whoever should read it. Nothing is sent from here.",
    copy: "Copy",
    save: "Save as a file",
    copied: "Copied.",
    copyFailed: "This browser did not copy it. The text is selected below: copy it from there.",
    fileName: "credential.json",
    textLabel: "The text to give",
    size: (chars: number) => `${n(chars)} characters`,
    learnsHeading: "What a reader learns",
    learns: [
      "The words you chose, that the business wrote them, and when it vouched.",
      "Whether the business has since replaced or withdrawn it, and whether it still holds its name.",
      "With your account named: that account. Without it: nothing about whose it is.",
      "Not the words you left out.",
      "Two readers given the same credential can tell it is the same one, whichever words each was shown.",
    ],
    applyNote: "To attach a credential to a job application, pick it on the job's Apply panel: it goes bound to your account.",
    sendTag: "Being built",
    sendNote: "Sending one in a conversation is being built; until then, copy it or save it as a file.",
    refusals: {
      nothing_chosen: "Choose at least one field.",
      bad_choice: "That choice is not one of its fields. Choose again.",
      no_credential: "This credential is not kept in this account.",
      damaged: "What this account keeps for credentials did not read. Nothing was changed.",
    } as Readonly<Record<PresentRefusal | "no_credential" | "damaged", string>>,
  },

  // ---- Check ----------------------------------------------------------------------------------
  check: {
    heading: "Check a credential",
    lead: "Paste a credential someone gave you, or open its file. This page checks every word against what the business committed to, and reads the network for whether that business vouched for it and what has happened since.",
    pasteLabel: "The credential",
    pasteHint: "The text they gave you. It is checked in this browser and never sent or kept.",
    file: "Or open a file",
    check: "Check",
    clear: "Clear",
    nothing: "Paste a credential, or open its file, first.",
    fileTooBig: "That file is larger than any credential.",
    fileUnreadable: "That file could not be read.",
    checking: "Checking",
    refusedTitle: "Not taken",
    refusedAll: "Nothing in it is shown: one part that does not check refuses all of it.",
    refused: {
      ...CREDENTIAL_REFUSAL_TEXT,
      bad_address: "An account it names is not an Aleo address.",
    } as Readonly<Record<ReaderRefusal, string>>,
    unknownTitle: {
      not_live: "Being built",
      unreadable: "The network could not be read",
    } as Readonly<Record<ReaderTrouble, string>>,
    unknown: {
      not_live: "Its words fit together, and the credentials program is not live yet, so this page cannot say whether any business vouched for it. Nothing of it is shown until it can.",
      unreadable: "Its words fit together, and the network could not be read just now, so nothing of it is shown. Check again in a minute.",
    } as Readonly<Record<ReaderTrouble, string>>,
    okTitle: "Checked",
    okText: "Every word shown is one the business committed to, and the network holds this credential under that business's account and name.",
    revokedTitle: {
      replaced: "Replaced by the business",
      withdrawn: "Withdrawn by the business",
    } as Readonly<Record<"replaced" | "withdrawn", string>>,
    revokedText: {
      replaced: "Every word shown is still one the business committed to, and the network holds it under that business's account and name. The business has since marked it replaced: ask for the newer one.",
      withdrawn: "Every word shown is still one the business committed to, and the network holds it under that business's account and name. The business has since withdrawn it.",
    } as Readonly<Record<"replaced" | "withdrawn", string>>,
    expiredTitle: "Past its expiry",
    expiredText: "Every word shown is one the business committed to, and the network holds it under that business's account and name. The expiry the business wrote has passed.",
    says: "says:",
    setApartTitle: "Set apart",
    setApartText: "Read it with care: it is not tied to the account that gave it to you.",
    warningsHeading: "Before you read it",
    notesHeading: "What the network says",
    limitsHeading: "What this does not prove",
    limits: [
      "That the words are true. They are the business's word, no more.",
      "Who gave it to you, when it names no account, or when it names one and was pasted here.",
      "What the words left out say.",
    ],
  },
};

/** When something was kept or asked, as a reader of the list reads it: the day, in this browser's language. */
export function dayOf(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  } catch {
    return "";
  }
}
