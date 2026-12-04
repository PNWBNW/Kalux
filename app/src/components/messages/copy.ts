// Every word the messages pages show. Plain and direct, no dashes for pauses, nothing from
// fishing. What is not live says so (rule K-04): the letters program is not deployed, so nothing
// is sent until it is.

import { MAX_HELLO_LINE_BYTES, MAX_TEXT_BYTES, type HelloStatus } from "@kalux/core";
import type { OutboxProblem } from "../../messages/outbox";
import type { StartRefusal } from "../../messages/service";
import { fragmentHref } from "../address/fragment";

const n = (x: number) => x.toLocaleString("en-US");

export const MESSAGES_PATHS = { list: "/messages/", start: "/messages/new/", thread: "/messages/thread/" } as const;

/** The key of a conversation page's address. */
export const THREAD_KEYS = ["id"] as const;

/** A conversation's page, by its local id, after "#". */
export const threadHref = (id: string) => fragmentHref(MESSAGES_PATHS.thread, { id });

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
  otherWallet: {
    title: "Shield is connected to another account",
    text: "Letters for this account are sent and read only through the Shield account linked to it. Nothing is sent or read until Shield is connected to that account. Switch accounts in Shield, then connect again from your profile.",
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
      requested_them: "Hello received",
      connected: "Connected",
      blocked: "Blocked",
    } satisfies Record<Exclude<HelloStatus, "requested"> | "requested_me" | "requested_them", string>,
    sayHeading: "Say hello",
    sayText: (name: string) =>
      `A hello tells ${name} your name and gives them the first half of a key made for this conversation alone: a P-256 key and an ML-KEM-768 key, so the conversation stays sealed even if P-256 is broken later. Shield asks you to sign it, and the record ${name} receives names your account as its sender. Once they answer, you can write to each other.`,
    lineLabel: "A line to go with it (optional)",
    lineHint: `Up to ${n(MAX_HELLO_LINE_BYTES)} bytes. It travels with your hello, before the conversation's key exists, so only Aleo's lock covers it.`,
    send: "Send hello",
    sending: "Sending hello",
    waitingHeading: "Your hello is on chain",
    waitingText: (name: string) => `Messages open when ${name} answers.`,
    theirsHeading: (name: string) => `A hello from ${name}`,
    theirsText: (name: string) =>
      `The account that holds ${name} signed it: the record names that account as its sender, and a hello whose sender does not hold the name it carries is dropped. Answering finishes the conversation's key, and Shield asks you to sign the answer.`,
    theirLine: "Its line:",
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
    page: "A message this long may go as pages. They read it as usual, but a page leaves no copy for its sender: your other devices will not see it, and a message sent from another device afterwards may not arrive. Each page is its own approval in Shield, with its own fee.",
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
      "Each message is a private record. The account it goes to can read it, you can read your own copy, and so can anyone who holds either account's view key. It is also sealed with a key only the two of you hold. A hello has only the record's lock, because there is no shared key yet.",
      "The conversation key is hybrid: P-256 and ML-KEM-768 together. Reading a conversation takes breaking both, so recording it now and breaking P-256 with a quantum computer later is not enough.",
      "Your hello and your answer are signed in Shield, and the letters program writes your account into the record as its sender. That is how the other side knows a hello is from the name's owner. The cost: they keep a record that proves which account sent it, so a hello cannot be denied later. Messages after the hello do not name their sender.",
      "The conversation key does not rotate yet, and nothing on chain is ever deleted.",
      "Anyone can see that a transaction called the letters program, which function it called, and its fee. This app asks Shield for a private fee, which does not name your account; if Shield pays the fee itself, the fee names Shield's account.",
      "Shield's proving service sees what it proves: your account, the recipient's address, the sealed message, and a hello in plain (both names, your line and the public halves of the key). It never sees the conversation's key.",
      "The explorer sees, from your browser's address, the names this page looks up, including the name on each hello you receive.",
      "Anyone can send a record to any account. A hello whose sender does not hold the name it carries, and a letter that is not part of one of your conversations, are dropped without an approval or a fee, but a flood of records can slow this page.",
    ],
  },

  errors: {
    generic: "That did not work. Nothing was changed.",
  },
} as const;
