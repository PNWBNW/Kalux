// Every word the requests pages show: writing a request, posting it on the board or sending it
// privately, "Your requests" with their answers, a business's board of its field and answering.
// Plain and direct, no dashes for pauses, nothing from fishing. What is not live says so (rule
// K-04): the requests program is not deployed, so nothing is posted or answered until it is.

import { REQUEST_TEXT_LIMITS } from "@kalux/core";
import type { OutboxProblem } from "../../messages/outbox";
import { MAX_ANSWER_TEXT_BYTES } from "../../requests/answer_seal";
import { MAX_PRIVATE_TO } from "../../requests/kept";
import type { PrivateTo } from "../../requests/kept";
import { REQUEST_MAX_DAYS } from "@kalux/chain";
import { fragmentHref } from "../address/fragment";
import { DAY_WORDS } from "../when/days_copy";

const n = (x: number) => x.toLocaleString("en-US");

export const REQUESTS_PATHS = { home: "/requests/", new: "/requests/new/", one: "/requests/request/" } as const;

/** The key of a request page's address. */
export const REQUEST_KEYS = ["id"] as const;

/** A request's own page, by its id in decimal, after "#". */
export const requestHref = (id: string) => fragmentHref(REQUESTS_PATHS.one, { id });

export const REQUESTS = {
  nav: "Requests",
  side: { business: "Requests in your field", customer: "Ask businesses for work" },
  title: (page: string) => `${page} | Requests`,
  sample: "Sample",
  beingBuilt: "Being built",
  sampleNote: "Sample requests and answers, to show how these pages will look when requests are live. Nothing here was posted or sent.",
  retry: "Try again",
  reading: "Reading",

  notLive: {
    title: "Requests open when the requests program is live",
    line: "The requests program is not deployed yet. You can write a request and see exactly what would be public. Nothing is posted, sent or answered from these pages until then.",
  },
  noWallet: {
    title: "Connect Shield to post or answer",
    text: "Requests are posted, closed and answered only from the Shield account linked to this one.",
    action: "Go to your profile",
  },
  otherWallet: {
    title: "Shield is connected to another account",
    text: "Nothing is sent from this account through another Shield account. Switch accounts in Shield, then connect again from your profile.",
    action: "Go to your profile",
  },
  damaged: "What this account keeps for requests did not read. Nothing was changed.",
  refusedGeneric: "That did not work. Nothing was sent.",

  fee: {
    heading: "The fee is private",
    text: "Posting and closing a request are sent with a private fee, paid from a private credits record in Shield. A public fee would name your account beside the request, so this app never sends one for a request, and never falls back to one.",
    unknown:
      "This app cannot see whether your Shield account has a private credits record before Shield is asked. If it has none, Shield refuses and nothing is posted.",
    none: "Shield cannot pay this fee privately, so nothing was sent. Move some credits into a private record in Shield, then try again.",
  },

  worker: {
    title: "Requests are for customers and businesses",
    line: "A customer's account posts requests and a business's account answers them. This account is a worker's.",
  },

  // ---- A customer -------------------------------------------------------------------------------
  mine: {
    heading: "Your requests",
    text: "Ask for work you need done. Post it on the board for the businesses in one field of work, or send it privately to businesses you pick.",
    write: "Write a request",
    empty: "No requests yet",
    emptyLine: "Write one to see exactly what would be public before anything is sent.",
    board: "On the board",
    private: "Sent privately",
    posted: (date: string) => `Posted ${date}`,
    written: (date: string) => `Written ${date}`,
    expires: (blocks: string) => `Takes answers until block ${blocks}`,
    field: "Field of work",
    area: "Area",
    status: {
      waiting: "Not posted yet",
      asking: "Posting",
      failed: "Not posted",
      open: "Open",
      expired: "Ended",
      closed: "Closed",
      removed: "Removed",
      absent: "Not on the chain",
      unread: "Posted, not read just now",
    },
    absentLine: "The chain does not hold this request. It may still be on its way.",
    closeTitle: "Close this request",
    closeText: "Closing stops new answers. Answers already given stay readable here. It is one approval in Shield, with a private fee.",
    close: "Close request",
    closing: "Closing",
    closedLine: "Closed. It is no longer on the board and takes no answers.",
    retryPost: "Try posting again",
    retryPostNote: "Sends the same request again, with the same id. Never a second one.",
    giveUp: "Forget this request",
    giveUpNote: "Only a request Shield surely did not send can be forgotten here. One that may have reached the chain is kept, since only this account can close it and open its answers.",
    answers: (count: number) => (count === 0 ? "No answers yet" : count === 1 ? "1 answer" : `${n(count)} answers`),
    moreAnswers: (shown: number, total: number) => `Showing ${n(shown)} of ${n(total)} answers, newest first.`,
    olderAnswers: "Show older answers",
    readingAnswers: "Reading",
    answerFrom: (name: string) => `From ${name}`,
    answerAccount: "Account",
    nameChecked: "The name in the answer is the name the answering account held when it answered.",
    unopened: "This answer did not open with this request's key and the answering account's name. It may be a copy of another business's answer. It is listed so nothing is hidden.",
    wrongName: "This answer gives a name other than the one the answering account held, so its words are not shown. It is listed so nothing is hidden.",
    answerGap: "This answer could not be read from the chain just now. It is listed at its place so nothing is hidden.",
    answeredAt: (block: string) => `Answered at block ${block}`,
    continueTitle: "Continue privately",
    continueText:
      "Saying hello starts a conversation with this business in messages. The hello is signed from your Shield account, so the business learns which account posted this request. Nothing more is said in public.",
    continue: "Say hello in messages",
    continuing: "Starting",
    privateTo: (count: number) => (count === 1 ? "Sent to 1 business" : `Sent to ${n(count)} businesses`),
    toState: {
      start: "Not sent yet.",
      hello: "Hello sent. The request follows once they answer it.",
      sent: "Request sent, sealed in your conversation.",
      failed: "Not sent.",
      refused: "Could not be sent.",
    } satisfies Record<PrivateTo["state"], string>,
    forward: "Send to those who answered",
    forwarding: "Sending",
    forwarded: (count: number) => (count === 0 ? "No business has answered your hello yet." : count === 1 ? "Sent to 1 business." : `Sent to ${n(count)} businesses.`),
    thread: "Open the conversation",
  },

  write: {
    heading: "Write a request",
    text: "Say what you need. Every word you type here is public if you post it on the board, so leave out your name, your street and anything else that points to you. Details go in a conversation after a business answers.",
    title: "What you need",
    titleHint: `A short line, up to ${n(REQUEST_TEXT_LIMITS.title)} characters.`,
    field: "Field of work",
    fieldHint: "Only businesses in this field can answer.",
    fieldPick: "Pick a field of work",
    area: "Area",
    areaHint: "A town or a neighbourhood, never a street address.",
    description: "Description",
    descriptionHint: `Up to ${n(REQUEST_TEXT_LIMITS.description)} characters.`,
    days: "How long it takes answers",
    daysHint: `1 to ${n(REQUEST_MAX_DAYS)} days. It ends on its own after that. ${DAY_WORDS.dayHere}`,
    dayCount: (d: number) => (d === 1 ? "1 day" : `${n(d)} days`),
    how: "How to send it",
    onBoard: "On the board",
    onBoardLine: "Public words, your account not named. Businesses in the field you pick can answer.",
    privately: "Privately to businesses you pick",
    privatelyLine: "Nothing on the board. Each business sees which account sent it.",
    check: "Check what will be public",
    checkPrivate: "Check what will be sent",
    tooLong: "This request is too long to post. Shorten the description.",
  },

  preview: {
    heading: "What will be public",
    publicTag: "Public",
    text: "Anyone who reads the chain can read all of this, for as long as the chain exists. Closing the request later does not erase it.",
    title: "What you need",
    field: "Field of work",
    area: "Area",
    description: "Description",
    days: "Takes answers for",
    key: "Answer key",
    keyLine: "A public key made for this request alone. Answers are sealed to it.",
    notPublic: "Not public",
    notPublicItems: [
      "Your account and your name. They are not inputs of the request, and nothing on chain stores them.",
      "The request's secret, which only this account holds. Its hash is the request's id, and only the secret can close it.",
      "The answer key's private halves, kept in this account before Shield is asked.",
    ],
    shield:
      "Shield's proving service builds the proof, so it sees the inputs, the secret among them, and which account sends it: it can tell this account posted this request.",
    post: "Post request",
    posting: "Posting",
    edit: "Change it",
    posted: "Your request is on the board.",
    postedLine: "Businesses in its field of work can read it and answer. Answers open here, in your browser.",
    open: "Open your requests",
  },

  privately: {
    heading: "Send it privately",
    text: "Pick up to ten businesses. Each gets its own copy in its own conversation, and sees only its own.",
    names: "Business names",
    namesHint: `Up to ${n(MAX_PRIVATE_TO)}, one per line, as each is registered.`,
    fromListings: "Or pick from the directory",
    fromListingsLine: "Businesses listed in this field of work and taking clients.",
    load: "Show businesses in this field",
    loading: "Reading the directory",
    noneListed: "No business in this field is listed and taking clients yet.",
    listingsNotLive: "The directory opens when the listings program is live.",
    pick: (name: string) => `Send to ${name}`,
    how: "How it goes",
    howItems: [
      "First a hello to each business, signed in Shield from your account. The business sees which account it came from. The hello says only that a private request follows, never what it is.",
      "Once a business answers the hello, this app sends the request's words in that conversation, sealed so only that business can read them.",
      "Nothing goes on the board, and the requests program is not used.",
      "Each business is its own approval in Shield, with its own fee.",
    ],
    send: "Send privately",
    sending: "Sending",
    sent: "Your private request is on its way.",
    sentLine: "Each business's hello is listed under Your requests. The words follow when they answer.",
    lettersClosed: "Sending privately opens when the letters program is live. Nothing is sent until then.",
  },

  // ---- A business -------------------------------------------------------------------------------
  board: {
    heading: (field: string) => `Requests in ${field}`,
    text: "Open requests from customers in your field of work, newest first. Nothing on the board names the customer.",
    noField: {
      title: "This business has no field of work on chain",
      line: "Requests are listed by field of work. Your name's field is read from the names program.",
    },
    fieldUnread: "Your field of work could not be read just now.",
    empty: "No open requests in your field yet",
    emptyLine: "New ones are listed here as customers post them.",
    hidden: (count: number) => (count === 1 ? "1 closed or ended request on this page is hidden." : `${n(count)} closed or ended requests on this page are hidden.`),
    more: "Show older requests",
    gap: "This request could not be read",
    gapLine: (i: number) => `It is entry ${n(i + 1)} on the board. The rest of the page is shown.`,
    open: "Open request",
    answered: "You answered",
    answering: "Answer not finished",
    label: "Requests",
    ends: (blocks: string) => `Takes answers until block ${blocks}`,
  },

  one: {
    back: "Back to requests",
    missing: "No request with this id is on the chain.",
    unreadable: "This request could not be read just now.",
    badId: "This link does not hold a request id.",
    unreadableWords: "This request's words do not read. Nothing can be answered here.",
    outsideField: "This request is for another field of work than your business's. Only businesses in its field can answer it.",
    closed: "This request is closed. It takes no answers.",
    expired: "This request has ended. It takes no answers.",
    yours: "This is your own request. Its answers are under Your requests.",
  },

  answer: {
    heading: "Answer this request",
    text: "Say what you offer and how the customer can reach you. You can answer once.",
    label: "Your answer",
    hint: `Up to ${n(MAX_ANSWER_TEXT_BYTES)} bytes.`,
    count: (bytes: number) => `${n(bytes)} of ${n(MAX_ANSWER_TEXT_BYTES)} bytes`,
    sealed:
      "Your answer is sealed in your browser to this request's own key, P-256 and ML-KEM-768 together, so only the account that posted it can open it. Not even this account can read it again once it is sent.",
    public:
      "Which business answered is public. The requests program stores your account and your name's key with every answer, and when you answered. Anyone can see that you answered this request.",
    shield: "Shield's proving service sees which account sends it and the sealed bytes, never your words.",
    send: "Send answer",
    sending: "Sending",
    sent: "Your answer is on chain.",
    sentLine: "The customer opens it in their browser. If they want to talk, they say hello to your name in messages.",
    retry: "Try sending again",
    retryNote: "Sends the same sealed answer again. Never a second one.",
    giveUp: "Give up",
    giveUpNote: "Only an answer Shield surely did not send can be given up here.",
    once: "You answered this request. Each business answers a request once.",
    notBusiness: "Only a business's account answers requests.",
  },

  stage: {
    checking: "Checking before Shield is asked",
    asking_wallet: "Shield is asking you to approve",
    following: "Sent, waiting for the chain",
    wallet_still_open: "Shield has not answered. Its prompt may still be open.",
    problem: {
      declined: "You declined it in Shield.",
      not_allowed: "Shield was not given the requests program when you connected. Connect again to allow it.",
      refused: "This app stopped it before Shield was asked.",
      rejected: "The chain rejected it.",
      wallet_failed: "Shield could not send it. If it could not pay the fee privately, move credits into a private record and try again.",
      uncertain: "Shield did not say whether it was sent. It may still land. Try again sends the same one, never a second.",
    } satisfies Record<OutboxProblem, string>,
  },

  refusal: {
    no_private_fee: "Shield cannot pay this fee privately, so nothing was sent. This app never pays a public fee for a request.",
    not_live: "The requests program is not live yet. Nothing was sent.",
    fee_set: "The requests program is not taking new requests right now. Nothing was sent.",
    unreadable: "The chain could not be read just now. Nothing was sent. Try again in a moment.",
    full: "This account holds as many requests as it can keep.",
    too_long: "This is too long to send. Shorten it.",
    bad_request: "Some of the request needs changing before it can be sent.",
    not_a_customer: "Only a customer's account posts requests.",
    requests_damaged: "What this account keeps for requests did not read. Nothing was changed.",
    damaged: "What this account keeps for this request did not read. Nothing was sent.",
    no_entry: "This request is not kept in this account.",
    may_have_landed: "It may have reached the chain, so it is kept.",
    not_posted: "This request is not on the chain yet.",
    closed: "This request is closed. Nothing was sent.",
    removed: "This request was removed from the board. Nothing was sent.",
    expired: "This request has ended. Nothing was sent.",
    no_request: "No request with this id is on the chain.",
    not_business: "Only a business's account answers requests.",
    no_name: "This account has no registered name yet. Finish setup first.",
    not_held: "This account does not hold its name on chain. Nothing was sent.",
    outside_field: "This request is for another field of work than your business's. Only businesses in its field can answer, so nothing was sent.",
    already_answered: "You answered this request already. Nothing was sent.",
    bad_answer_key: "This request's answer key does not read, so nothing can be sealed to it.",
    empty: "Write an answer first.",
    bad_characters: "The answer has characters that cannot be sent. Remove them and try again.",
    no_businesses: "Name at least one business.",
    too_many: `Send to at most ${n(MAX_PRIVATE_TO)} businesses at once.`,
    bad_name: "One of the names is not a registered name. Check its spelling.",
    not_ready: "Your account is still opening. Try again in a moment.",
    closed_programs: "This opens when the programs are live. Nothing was sent.",
    unexpected: "Something went wrong. Nothing more was done.",
    in_progress: "This is being sent, closed or given up from another tab or window. Nothing more was done here.",
  } as Record<string, string>,

  toProblem: {
    not_found: "No account holds this name.",
    not_a_business: "This name is not a business's.",
    blocked: "You blocked this business in messages.",
    unreadable: "The name could not be read just now.",
    no_conversation: "The conversation is not in this account.",
  } as Record<string, string>,

  limits: {
    heading: "What this app does not stop",
    items: [
      "A request's words are public. Anyone who reads the chain can read them, not only businesses in its field. Only the field's businesses can answer.",
      "Sorting by field of work does not keep anyone out. A business name in any field is free, and a business can move its name to another field.",
      "Which business answered which request is public, and when.",
      "Shield's proving service sees the inputs of every request you post and close, so it can tell which account posted which request.",
      "Answering once is checked on this device and by the program. A business with a second name and account could answer again.",
      "An answer opens only for the name the answering account held. A copy of another business's answer, or one that gives another name, does not open, and is listed as such.",
      "Two tabs posting at the same moment are not stopped: each keeps its own request.",
    ],
  },
} as const;
