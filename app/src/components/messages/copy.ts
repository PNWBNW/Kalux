// Every word the messages pages show. Plain and direct, no dashes for pauses, nothing from
// fishing. What is not live says so (rule K-04): the letters program is not deployed, so nothing
// is sent until it is.

import { MAX_HELLO_LINE_BYTES, MAX_TEXT_BYTES, type HelloStatus } from "@kalux/core";
import type { OutboxProblem } from "../../messages/outbox";
import type { StartRefusal } from "../../messages/service";

const n = (x: number) => x.toLocaleString("en-US");

export const MESSAGES_PATHS = { list: "/messages/", start: "/messages/new/", thread: "/messages/thread/" } as const;

export const threadHref = (id: string) => `${MESSAGES_PATHS.thread}?id=${id}`;

export const MESSAGES = {
  link: "Messages",
  title: "Messages",
  sample: "Sample",
  sampleNote: "Sample conversations, to show how this page looks once messages are live. Nothing here was sent.",

  closed: {
    title: "Messages open when the letters program is live",
    text: "It is not deployed yet, so nothing can be sent or read on chain. Conversations already kept in this account stay here.",
  },
  namesClosed: {
    title: "Starting a conversation opens when the names program is live",
    text: "A conversation starts from a registered name, and no name can be looked up until the names program is deployed.",
  },
  noWallet: {
    title: "Connect Shield to send and read letters",
    text: "Messages travel as private records, and only Shield can send them or read them for this account.",
    action: "Go to your profile",
  },
  damaged: {
    title: "Your conversations could not be read",
    text: "Part of what this account keeps for messages did not read. Nothing was changed. Try again, or open the account on a device that has a saved copy.",
  },

  list: {
    heading: "Messages",
    text: "Private conversations with people and businesses, started from their registered name.",
    start: "New conversation",
    label: "Your conversations",
    empty: "No conversations yet",
    emptyLine: "Start one with the registered name of the person or business you want to write to.",
    unread: (count: number) => (count === 1 ? "1 unread" : `${n(count)} unread`),
    you: "You:",
    hello: "Hello",
    noMessages: "No messages yet",
    waiting: (count: number) => (count === 1 ? "1 on its way" : `${n(count)} on their way`),
    failed: "Not sent",
    unnamed: "Name not known",
  },

  check: {
    action: "Check for new letters",
    busy: "Checking",
    none: "Nothing new.",
    found: (count: number) => (count === 1 ? "1 new message." : `${n(count)} new messages.`),
    hellos: (count: number) => (count === 1 ? "1 new hello." : `${n(count)} new hellos.`),
    waiting: (count: number) => (count === 1 ? "1 message is still missing a page." : `${n(count)} messages are still missing a page.`),
    failed: "Shield could not read this account's letters. Try again.",
  },

  hello: {
    status: {
      stranger: "Not started",
      requested_me: "Waiting for their answer",
      requested_them: "Wants to talk",
      connected: "Connected",
      blocked: "Blocked",
    } satisfies Record<Exclude<HelloStatus, "requested"> | "requested_me" | "requested_them", string>,
    sayHeading: "Say hello",
    sayText: (name: string) => `A hello tells ${name} your name and gives them a key made for this conversation alone. Once they answer, you can write to each other.`,
    lineLabel: "A line to go with it (optional)",
    lineHint: `Up to ${n(MAX_HELLO_LINE_BYTES)} bytes. It travels with your hello, before the conversation's key exists, so only Aleo's lock covers it.`,
    send: "Send hello",
    sending: "Sending hello",
    waitingHeading: "Your hello is on chain",
    waitingText: (name: string) => `Messages open when ${name} answers.`,
    theirsHeading: (name: string) => `${name} said hello`,
    theirLine: "Their line:",
    answer: "Answer and connect",
    decline: "Decline",
    declined: "Declined. Nothing was sent.",
    blockedHeading: (name: string) => `You blocked ${name}`,
    blockedText: "While blocked, nothing from them is kept and you cannot write to them. Blocking is kept in your account only; they are not told.",
  },

  actions: {
    block: "Block",
    unblock: "Unblock",
  },

  thread: {
    back: "All conversations",
    notFound: "This conversation is not in this account",
    notFoundLine: "It may have been opened on another device after this one last saved.",
    messages: "Messages",
    mine: "You",
    onChain: "On chain",
    helloMessage: "Hello",
    empty: "No messages yet.",
    unknownKind: "A message this page cannot show yet.",
    crossed: "Crossed with one of yours",
  },

  composer: {
    label: "Message",
    count: (bytes: number) => `${n(bytes)} of ${n(MAX_TEXT_BYTES)} bytes`,
    over: (bytes: number) => `Too long by ${n(bytes)} bytes. Shorten it to send.`,
    page: "A message this long may go as a page. They read it as usual, but your other devices will not see it, because a page leaves no copy for its sender.",
    send: "Send",
    sending: "Sending",
    closed: "Sending opens when the letters program is live. Nothing is sent until then.",
    notConnected: "Connect Shield on your profile page to send.",
    blocked: "Unblock to write.",
  },

  sending: {
    waiting: "Waiting to send",
    checking: "Checking before Shield is asked",
    asking: "Shield is asking you to approve",
    following: "Sent, waiting for the chain",
    stillOpen: "Shield has not answered. Its prompt may still be open.",
    unfinished: "Not finished. This page stopped before Shield answered.",
    onChain: "On chain",
    failed: "Not sent",
    givenUp: "Given up",
    retry: "Try again",
    giveUp: "Give up",
    problem: {
      declined: "You declined it in Shield.",
      not_allowed: "Shield was not given the letters program when you connected. Connect again to allow it.",
      refused: "This app stopped it before Shield was asked.",
      rejected: "The chain rejected it.",
      wallet_failed: "Shield could not send it.",
      uncertain: "Shield did not say whether it was sent. It may still land. Try again sends the same letter, never a second copy.",
    } satisfies Record<OutboxProblem, string>,
  },

  start: {
    heading: "New conversation",
    text: "Write to a person or a business by the name they registered. The name is looked up on the names program, and your hello goes to the account that holds it.",
    label: "Their registered name",
    hint: "Letters a to z, digits and hyphens.",
    action: "Start",
    busy: "Looking up the name",
    refusal: {
      bad_name: "That is not a name. Use the letters a to z, the digits 0 to 9 and hyphens.",
      own_name: "That is your own name.",
      reserved: "That name is reserved and is not anyone's account.",
      not_found: "Nobody holds that name.",
      unreadable: "The names program could not be read. Try again in a moment.",
      full: "This account holds as many conversations as it can keep.",
    } satisfies Record<StartRefusal, string>,
    other: "That did not work. Nothing was sent.",
  },

  privacy: {
    heading: "What is private here",
    items: [
      "Each message is a private record that only the other account can read, sealed again with a key only the two of you hold.",
      "The conversation key does not rotate yet, and nothing on chain is ever deleted.",
      "Anyone can see that a transaction called the letters program, which function it called, and its fee. This app asks Shield for a private fee, which does not name your account; if Shield pays the fee itself, the fee names Shield's account.",
      "Shield's proving service sees what it proves: the recipient's address and the sealed message, never the conversation's key.",
      "Anyone can send a record to any account. A letter that is not a hello and not part of one of your conversations is dropped, at no cost to you.",
    ],
  },

  errors: {
    generic: "That did not work. Nothing was changed.",
    busy: "Another send is still waiting for Shield.",
  },
} as const;
