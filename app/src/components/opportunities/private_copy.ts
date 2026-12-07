// Every word of "Send an opportunity privately": writing it, picking up to ten businesses, how it
// goes, what is public and what is not, and the private opportunities already sent with where each
// business's copy is. Plain and direct, no dashes for pauses, nothing from fishing. What is not live
// says so (rule K-04): the letters and names programs are written and tested and not deployed, so
// nothing is sent from this page until they are, and no copy is shown as sent before the chain has
// it.

import type { PrivateState } from "../../opportunities/private_kept";
import { MAX_PRIVATE_TO, PRIVATE_OPPORTUNITY_HELLO_LINE } from "../../opportunities/private";

const n = (x: number) => x.toLocaleString("en-US");

export const PRIVATE = {
  heading: "Send an opportunity privately",
  lead: `Send an opportunity to up to ${n(MAX_PRIVATE_TO)} businesses you pick, in conversations, instead of posting it on the board. Each business gets its own copy and sees only its own.`,
  homeLink: "Send privately",
  back: "Back to opportunities",
  sampleNote: "A sample business and sample private opportunities, to show how this page will look when the programs are live. Nothing here was sent.",
  notBusiness: { title: "Only a business sends opportunities", line: "Worker and customer accounts do not send them." },
  noName: { title: "This business has no registered name yet", line: "A private opportunity starts with a hello from your business name. Finish setup to send one." },
  damaged: "The private opportunities kept in this account did not read. Nothing was changed.",

  notLive: {
    title: "Sending privately opens when the programs are live",
    text: "The letters and names programs are written and tested, and not deployed yet. You can write the opportunity and see what would be sent. Nothing is sent from this page until then.",
  },
  noWallet: {
    title: "Connect Shield to send",
    text: "Each hello and each message is sent from the Shield account linked to this business, and only Shield can send it.",
    action: "Go to your profile",
  },
  otherWallet: {
    title: "Shield is connected to another account",
    text: "This business sends only from the Shield account linked to it. Switch accounts in Shield, then connect again from your profile.",
    action: "Go to your profile",
  },

  write: {
    heading: "Write it",
    text: "Only the businesses you pick read these words, each in its own conversation. Nothing goes on the board.",
    check: "Check what will be sent",
    fixFirst: "Fix the fields marked above first.",
  },

  preview: {
    heading: "What each business will read",
    text: "Once a business answers your hello, this goes to it as one message, sealed in your conversation with it.",
    hello: "The hello that goes first",
    helloLine: PRIVATE_OPPORTUNITY_HELLO_LINE,
    helloNote:
      "The hello carries this line and your business name, and nothing of the opportunity. If you are already connected with a business, no hello goes and the words go at once. If you already sent it a hello, no new one goes. If a hello of yours to it is waiting in Messages, that one may go instead, with its own line.",
    edit: "Change it",
  },

  pick: {
    heading: "Pick the businesses",
    names: "Business names",
    namesHint: `Up to ${n(MAX_PRIVATE_TO)}, one per line, as each is registered.`,
    count: (k: number) => `${n(k)} of ${n(MAX_PRIVATE_TO)} picked.`,
    tooMany: `Pick ${n(MAX_PRIVATE_TO)} businesses at most.`,
    fromDirectory: "Or pick from the directory",
    fromDirectoryLine: (anyField: boolean) =>
      anyField ? "Businesses listed in the directory and taking clients." : "Businesses listed in this field of work and taking clients.",
    load: "Show businesses from the directory",
    loading: "Reading the directory",
    none: "No business is listed and taking clients there yet.",
    keptBack: (k: number) => (k === 1 ? "1 listed name is left out: this app keeps it back." : `${n(k)} listed names are left out: this app keeps them back.`),
    directoryNotLive: "The directory opens when the listings program is live.",
    add: (name: string) => `Add ${name}`,
    added: (name: string) => `${name} added`,
  },

  how: {
    heading: "How it goes",
    items: [
      "Your opportunity and the businesses you picked are kept in this account first, before Shield is asked for anything.",
      "Each name is looked up on the network. A name nobody holds, a person's account, your own account and a name this app keeps back get nothing.",
      "Each business you are not yet connected with gets a hello, signed in Shield from your account, with a private fee. The business sees which account sent it. The hello says only that a private opportunity follows. A business you already sent a hello gets no new one, and a hello of yours waiting in Messages may go instead, with its own line.",
      "If the name is now held by another account than the one in your conversation with it, nothing goes to it.",
      "Once a business answers the hello, this app sends the opportunity's words in that conversation, sealed so only that business can read them.",
      "Each business is its own conversation, its own approvals in Shield and its own fees.",
    ],
  },

  privacy: {
    heading: "What is public, and what is not",
    publicTag: "Public",
    publicItems: [
      "That a hello was sent, and later that a message was sent: the network shows a call to the letters program each time. The fee is private, so it names no account.",
    ],
    privateTag: "Private",
    privateItems: [
      "The opportunity's words: they are sealed in each conversation, and only the business it went to can open them.",
      "Which businesses you picked, and that the opportunity exists. Nothing goes on the board, and the opportunities program is not used.",
      "Who sent each hello, and to whom: they are inside the records, which only the two accounts can read.",
    ],
    shield:
      "Shield's proving service builds each proof, so it sees which account sends each hello and to which account, and the hello's line in plain. It sees the opportunity's words only sealed.",
    signed: "The hello is signed, so each business holds proof of which account sent it.",
  },

  send: {
    button: "Send privately",
    sending: "Sending",
    notLive: "Sending opens when the letters and names programs are live.",
    noWallet: "Connect Shield to the account linked to this business to send.",
    sent: { title: "Kept and on its way", text: "Each business's copy is listed under Sent privately below. The words go to each business once it answers your hello." },
    noneCan: { title: "Kept, but no business can get it", text: "Nothing was sent. See why for each name under Sent privately below." },
    notYet: { title: "Kept, not sent yet", text: "See why for each name under Sent privately below. Check for answers and send tries again." },
  },

  refusal: {
    not_live: "The letters and names programs are not live yet, so nothing was kept or sent.",
    not_a_business: "Only a business sends opportunities.",
    bad_opportunity: "Something in the opportunity does not check. Nothing was kept or sent.",
    no_businesses: "Pick at least one business. Nothing was kept or sent.",
    too_many: `Pick ${n(MAX_PRIVATE_TO)} businesses at most. Nothing was kept or sent.`,
    bad_name: "One of the names is not a name as names are registered. Nothing was kept or sent.",
    own_name: "One of the names is your own business's. Nothing was kept or sent.",
    full: "This account holds as many private opportunities as it can keep. Nothing was kept or sent.",
    damaged: "The private opportunities kept in this account did not read. Nothing was kept or sent.",
    changed: "This attempt was kept already with other words or names. It is listed under Sent privately below. Nothing more was kept or sent.",
    bad_id: "Something went wrong. Nothing was kept or sent.",
    closed_page: "Sending needs the programs live and Shield connected to the account linked to this business. Nothing was kept or sent.",
    already_sent: "The words already reached this business, so this copy cannot be given up.",
    no_copy: "That copy is not in this account.",
    in_progress: "Another tab or window is sending this. Try again in a moment.",
    unexpected: "Something went wrong. Anything already kept is listed under Sent privately below.",
  } as Record<string, string>,

  sent: {
    heading: "Sent privately",
    text: "Your private opportunities and where each business's copy is. A copy moves on when the business answers your hello.",
    empty: { title: "Nothing sent privately yet", line: "Opportunities you send privately show here, with where each business's copy is." },
    to: (k: number) => (k === 1 ? "To 1 business" : `To ${n(k)} businesses`),
    forward: "Check for answers and send",
    forwarding: "Checking and sending",
    forwarded: (k: number) => (k === 0 ? "No new copy went out." : k === 1 ? "1 copy went out." : `${n(k)} copies went out.`),
    notRead: "New letters could not be read just now, so an answer that arrived may not be seen yet.",
    thread: "Open the conversation",
    threadWith: (name: string) => `Open the conversation with ${name}`,
    giveUp: "Give up",
    giveUpOn: (name: string) => `Give up sending to ${name}`,
    givingUp: "Giving up",
    state: {
      start: "Not sent yet.",
      hello: "Hello sent. The opportunity follows once they answer it.",
      sent: "Opportunity sent, sealed in your conversation.",
      failed: "Not sent. Check for answers and send tries it again.",
      refused: "Not sent to this name.",
      given_up: "Given up. Nothing more goes to this business for this opportunity.",
    } satisfies Record<PrivateState, string>,
    problem: {
      not_held: "No account holds this name.",
      not_a_business: "This name is a person's, not a business's.",
      own_name: "This name belongs to your own account.",
      refused_name: "This app keeps this name back.",
      reserved: "This name is kept back by the names program.",
      blocked: "You blocked this business in messages.",
      unreadable: "The name could not be read just now.",
      no_conversation: "The conversation is not in this account.",
      name_moved: "This name is now held by another account than your conversation with it.",
      bad_name: "This is not a name as names are registered.",
      declined: "You declined it in Shield.",
      not_allowed: "Shield was not given the letters program when you connected. Connect again to allow it.",
      refused: "This app stopped it before Shield was asked.",
      rejected: "The chain rejected it.",
      wallet_failed: "Shield could not send it.",
      uncertain: "Shield did not say whether it was sent. It may still reach the business. Sending again sends the same message, never a second one, and pays a second fee if the first lands.",
      given_up_in_thread: "Given up in the conversation.",
      full: "This account holds as many conversations or messages waiting as it can keep.",
      damaged: "What this account keeps for messages did not read.",
    } as Record<string, string>,
    otherProblem: "It did not go.",
  },

  limits: {
    heading: "What this app does not stop",
    items: [
      "A business you pick can copy the words and pass them on. Sealing stops others from reading them on the way, not the business that reads them.",
      "Each hello is signed, so each business can show which account sent it.",
      "A business name is free and unchecked. It shows the account registered as a business, not that a business stands behind it.",
      "Two tabs sending at the same moment are not stopped from each keeping its own private opportunity. A copy's words are never made into a second message: a send tried again is the same message.",
    ],
  },
} as const;

/** The words for a reason something was not kept, sent or given up. */
export function privateRefusalText(reason: string): string {
  return PRIVATE.refusal[reason] ?? PRIVATE.refusal.unexpected ?? "";
}

/** The words for why one business's copy is where it is. */
export function copyProblemText(problem: string): string {
  return PRIVATE.sent.problem[problem] ?? PRIVATE.sent.otherProblem;
}
