// Every word the application pages show: the Apply panel on a posting, "Your applications" and
// the applications a business received. Plain and direct, no dashes for pauses, nothing from
// fishing. What is not live says so (rule K-04): the letters program is not deployed, so nothing
// is sent until it is. The interview message (`interview`, slice H9) says what
// docs/architecture/HANDOFF.md, part 6, builds: a time, a place and a note, sent sealed in the
// conversation an application began; the place shown as text to copy, never as a link.

import { APPLICATION_STATE_LABELS, type ApplicationState, MAX_APPLICATION_CREDENTIALS, MAX_INTERVIEW_LINE_BYTES, MAX_NOTE_BYTES, PRODUCT_NAME } from "@kalux/core";
import type { OutboxProblem } from "../../messages/outbox";
import type { ApplyingStatus } from "../../apply/applying";
import type { InterviewRefusal } from "../../apply/interview";
import type { DraftRefusal } from "../../apply/service";
import { HIRING_KEY } from "../jobs/currency_copy";

const n = (x: number) => x.toLocaleString("en-US");

export const APPLY = {
  sample: "Sample",
  beingBuilt: "Being built",
  sampleNote: "Sample applications, to show how these pages will look when applying is live. Nothing here was sent.",

  panel: {
    open: "Apply",
    close: "Close",
    title: "Apply to this job",
    to: (business: string) =>
      `Your application goes to ${business}, as a private record to the account that posted the job. Shield asks you to sign it, and the record names your account as its sender.`,

    visitorTitle: "Log in to apply",
    visitorText: "Applying needs a person's account on this app, with a registered name and a linked Shield account. Log in and you come back to this posting.",
    logIn: "Log in and come back",
    create: "Create an account",

    businessTitle: "Only a person's account can apply",
    businessText: "This account is a business. Applications come from people, under their registered name.",

    closedTitle: "Applying opens when the letters program is live",
    closedText: "An application travels as a letter of the letters program, which is not deployed yet. You can see below what would be sent. Nothing is sent from this page until then.",
    noWallet: {
      title: "Connect Shield to apply",
      text: "An application is sent from the Shield account linked to this one, and only Shield can send it.",
      action: "Go to your profile",
    },
    otherWallet: {
      title: "Shield is connected to another account",
      text: "Applications from this account are sent only from the Shield account linked to it. Switch accounts in Shield, then connect again from your profile.",
      action: "Go to your profile",
    },
    damaged: "What this account keeps for applications did not read. Nothing was changed.",

    noteLabel: "A short note (optional)",
    noteHint: `Up to ${n(MAX_NOTE_BYTES)} bytes. Say why you want the job, or when you can start.`,
    noteCount: (bytes: number) => `${n(bytes)} of ${n(MAX_NOTE_BYTES)} bytes`,
    noteOver: (bytes: number) => `Too long by ${n(bytes)} bytes. Shorten it to send.`,


    previewTitle: "What will be sent",
    previewTo: "To",
    previewAccount: "Account that posted it",
    previewPosting: "Posting",
    previewId: "Posting id",
    previewName: "Your name",
    previewNote: "Note",
    previewNoNote: "No note",
    oneLetter: "It goes as one signed record: one approval in Shield, with one fee.",
    whoReads:
      "The business opens it in its browser with a key made for this posting: P-256 and ML-KEM-768 together, so recording it now and breaking P-256 later is not enough to read it. Anyone can see that a transaction called the letters program, which function it called, and its fee.",
    prover:
      "Shield's proving service sees which account sends it, and that it goes to this posting's account under this posting's application id, so it can tell you applied to this job. It sees only the sealed text, never what you wrote.",

    send: "Send application",
    sending: "Sending",
    once: "You can apply to a posting once from this account. A second application is refused before Shield is asked.",

    refusal: {
      not_a_worker: "Only a person's account can apply.",
      no_name: "This account has no registered name yet. Finish setup to apply.",
      own_posting: "This is your own posting.",
      closed: "This posting is closed. This app sends no applications to it.",
      expired: "This posting has ended. This app sends no applications to it.",
      removed: "This posting was removed. This app sends no applications to it.",
      name_not_held: "The business name on this posting is no longer held by the account that posted it, so nothing is sent.",
      name_unchecked: "The business name on this posting could not be checked. Try again in a moment.",
      hiring_key_not_supported: HIRING_KEY.refusal,
      too_long: "This application is too long to send as one signed record. Shorten the note, or leave off some resume facts or credentials.",
      too_many_credentials: `An application carries at most ${MAX_APPLICATION_CREDENTIALS.toLocaleString("en-US")} credentials. Leave one off.`,
      bad_note: "The note has characters that cannot be sent. Remove them and try again.",
    } satisfies Record<DraftRefusal, string>,
    refusedOther: {
      already_applied: "You have applied to this posting already. Nothing was sent.",
      full: "This account holds as many applications as it can keep.",
      bad_hiring_key: "This posting's key does not read, so nothing can be sent to it.",
      closed: "Applying is not open yet. Nothing was sent.",
      not_ready: "Your account is still opening. Try again in a moment.",
      posting_unchecked: "The posting could not be read again just before sending, so nothing was sent. Try again in a moment.",
      in_progress: "This application is being sent, or given up, from another tab or window. Nothing more was done here.",
    } as Record<string, string>,
    refusedGeneric: "That did not work. Nothing was sent.",

    applied: {
      title: "You applied to this posting",
      text: "It is on chain. The business reads it when it next checks its applications, and can answer you in the conversation your application starts in messages.",
      state: "Where it stands",
      thread: "Open the conversation",
      all: "All your applications",
    },
    pendingTitle: "Your application to this posting",
  },

  stage: {
    waiting: "Waiting to send",
    checking: "Checking before Shield is asked",
    asking: "Shield is asking you to approve",
    following: "Sent, waiting for the chain",
    stillOpen: "Shield has not answered. Its prompt may still be open.",
    unfinished: "Not finished here. It may still be sending from another tab or window, or this page stopped before Shield answered.",
    onChain: "On chain",
    failed: "Not sent",
    givenUp: "Given up",
    retry: "Try again",
    giveUp: "Give up",
    givenUpText: "It may have reached the business, so this app will not send another application to this posting.",
    problem: {
      declined: "You declined it in Shield.",
      not_allowed: "Shield was not given the letters program when you connected. Connect again to allow it.",
      refused: "This app stopped it before Shield was asked.",
      rejected: "The chain rejected it.",
      wallet_failed: "Shield could not send it.",
      uncertain: "Shield did not say whether it was sent. It may still land. Try again sends the same application, never a second one.",
    } satisfies Record<OutboxProblem, string>,
    status: {
      waiting: "Waiting to send",
      asking: "Sending",
      failed: "Not sent",
      given_up: "Given up",
    } satisfies Record<ApplyingStatus, string>,
  },

  mine: {
    heading: "Your applications",
    text: "Every job you applied to from this account, with where it stands.",
    empty: "No applications yet",
    emptyLine: "Open a posting on the job board and choose Apply.",
    board: "Open the job board",
    label: "Your applications",
    job: (title: string | null) => title ?? "A posting",
    at: (business: string | null) => (business ? `At ${business}` : "Business not known"),
    state: (state: ApplicationState | null) => (state ? APPLICATION_STATE_LABELS[state] : "Not known"),
    posting: "Open the posting",
    thread: "Open the conversation",
    notPerson: {
      title: "Applications are sent from a person's account",
      line: "This account is a business. The applications sent to your postings are on each posting's page.",
    },
    closed: "Applying opens when the letters program is live. Nothing has been sent from this account.",
  },

  received: {
    heading: "Applications received",
    text: "Each one is opened here, in your browser, with this posting's key. One is taken only when the account that signed it holds the name it carries, and that account is a person's.",
    check: "Check for applications",
    checking: "Checking",
    none: "No applications yet.",
    found: (count: number) => (count === 1 ? "1 new application." : `${n(count)} new applications.`),
    failed: "Shield could not read this account's letters. Try again.",
    closed: "Applications arrive when the letters program is live. Nothing has been received.",
    noWallet: "Connect Shield on your profile page to read applications.",
    notKept: {
      title: "This posting's key is not in this account",
      line: "Applications to a posting open only with the key made when it was posted. Open the account on the device that posted it, or one with a saved copy of it.",
    },
    noKey: "This posting's key is not in this account, so its applications cannot be opened here.",
    dropped: (count: number) =>
      count === 1
        ? "1 record was set aside: a second copy, one that did not open, one under a name this app does not take, or one signed by an account that does not hold its name."
        : `${n(count)} records were set aside: second copies, ones that did not open, ones under names this app does not take, or ones signed by an account that does not hold their name.`,
    repeats: (count: number) => (count === 1 ? "1 of them is under a name already on this list. It is marked." : `${n(count)} of them are under names already on this list. They are marked.`),
    claimed: "An application from",
    second: "A second application under this name",
    from: "From",
    note: "Note",
    noNote: "No note",
    state: "Where it stands",
    unread: (count: number) => (count === 1 ? "1 unread" : `${n(count)} unread`),
    open: "Open the conversation",
    limits: {
      heading: "What this app does not stop",
      items: [
        "An application is signed in the applicant's Shield, and the letters program writes their account into the record as its sender. This app takes one only when that account holds the name in it. The cost to them: you keep a record that proves which account sent it.",
        "Your reply goes to the account that holds the name.",
        "A second application under a name already on this list is kept and marked, beside the first. Both come from the account that holds the name, perhaps from another app or device.",
        "The chain delivers letters to closed and ended postings too. This list shows them.",
        "Anyone can work out a posting's application id from the posting. Shield's proving service, and anyone who can read this account's letters, can count the letters that came under it.",
        "Each account can apply once from this app. Someone with a second account, or another app, can apply again.",
      ],
    },
  },

  /** The interview message (HANDOFF.md, part 6): the business's form in a conversation an application began, and the message as either side sees it. */
  interview: {
    title: "Propose an interview",
    lead: `${PRODUCT_NAME} hosts no interview: it sends your time and place to the other side, sealed.`,
    nothing: "No call, no calendar entry and no reminder. They answer in this conversation.",
    when: "When",
    whenHint: "The day and time, written out. One line.",
    where: "Where",
    whereHint: "An address, a phone number or the address of a video call. The other side sees it as text to copy, never as a link. One line.",
    note: "Note",
    noteHint: "Optional. What to bring, or who to ask for.",
    count: (used: number, most: number) => `${n(used)} of ${n(most)} bytes`,
    oneApproval: "One approval in Shield.",
    pages: "With a note this long it may go as several messages, one approval each. Shorten the note to send it as one.",
    send: "Send the interview",
    sending: "Sending",
    sent: "Sent. It is in the conversation below.",
    fix: "Some fields need a change. Nothing was sent.",
    problems: {
      required: "This is needed.",
      one_line: "One line only.",
      bad_characters: "This holds a control, direction or invisible character. Remove it and try again.",
      tooLongLine: `At most ${n(MAX_INTERVIEW_LINE_BYTES)} bytes.`,
      tooLongNote: `At most ${n(MAX_NOTE_BYTES)} bytes.`,
    },
    refusal: {
      no_conversation: "This conversation is not kept on this device. Nothing was sent.",
      not_open: "An interview can be proposed only by the business, in a conversation an application began, while that application is open. Nothing was sent.",
      bad_input: "Some fields need a change. Nothing was sent.",
      damaged: "What this account keeps for messages did not read. Nothing was sent.",
      closed: "Sending opens when the letters program is live and Shield is connected to this account. Nothing was sent.",
    } satisfies Record<InterviewRefusal | "closed", string>,
    /** The message as either side sees it in the conversation. */
    shown: {
      title: "Interview proposed",
      when: "When",
      where: "Where",
      note: "Note",
      copy: "Copy the place",
      copied: "Copied.",
      copyFailed: "Could not copy. Select the text and copy it yourself.",
      asText: "Shown as text, never as a link. Check where it leads before you open it anywhere.",
    },
    pending: (when: string) => `Interview proposed: ${when}`,
  },

  limits: {
    heading: "What this app does not stop",
    items: [
      "Applying once is this app's own rule, kept in your account. The chain takes any letter, so a second account could apply again.",
      "Your application is signed in Shield, and the letters program writes your account into the record as its sender, so the business knows it comes from the account that holds your name. The cost: the business keeps a record that proves your account sent it, so it cannot be denied later.",
      "Anyone can see that a transaction called the letters program, and its fee.",
      "Shield's proving service sees which account sent an application and that it went to a posting's account under that posting's application id, so it can tell which jobs you applied to. It never sees what you wrote.",
      "Your own copy of an application carries the posting's application id, so anyone who can read your letters can tell which postings you applied to.",
      "Closing a posting is the business's step on the job board. This app sends nothing to a closed posting, but the chain would deliver a letter to one.",
    ],
  },
} as const;
