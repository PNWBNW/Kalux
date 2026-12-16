"use client";

// SAMPLE-FIXTURE-MESSAGES. A fixture for screenshots only: sample conversations in every state the
// pages show, with no vault, no explorer and no Shield behind them. No route of the app imports
// this file (a test checks it), so the real build leaves it out; a screenshot run adds pages of
// its own that do, builds, and removes them. Every page it fills carries the Sample label, and
// none of its buttons does anything.

import {
  type Conversation,
  type LocalId,
  type Message,
  type Name,
  makeMessage,
  parseLocalId,
  type MessageId,
  isMessageId,
  parseName,
  receive,
  receiveHello,
  recordHelloSent,
  recordSent,
  setKeys,
  startWithHello,
  changeHello,
  parsePostingId,
  recordApplicationSent,
  startApplication,
  startFromApplication,
} from "@kalux/core";
import type { UseWriteStage } from "@kalux/wallet";
import { type ReactNode, Suspense, useEffect, useState } from "react";
import { AppShell } from "../app/AppShell";
import { MessagesList, StartConversation } from "./MessagesPages";
import { Thread } from "./MessagesRoute";
import { type Book, EMPTY_BOOK, putConversation } from "../../messages/book";
import { EMPTY_OUTBOX, type OutboxEntry, withEntry } from "../../messages/outbox";
import type { AccountContext } from "../app/session";
import { AccountContextProvider } from "../app/session";
import { type MessagesModel, MessagesModelProvider } from "./model";

/** A valid P-256 public key, base64url: the sample hellos carry it. No one holds its private half here. */
const KEY = "A2vGy0xMYDkTBdwmZQ0P-Z2GZW27GR6pJFybHcd1ufx_";
const ADDRESS_THEM = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const ME = "sample-you" as Name;
const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);

function must<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }): T {
  if (!r.ok) throw new Error(`sample: ${String(r.reason)}`);
  return r.value;
}

const hex = (n: number, width = 32) => n.toString(16).padStart(width, "0");
const lid = (n: number): LocalId => must(parseLocalId(hex(n + 1)));
const mid = (n: number): MessageId => {
  const v = hex(0x1000 + n);
  if (!isMessageId(v)) throw new Error("sample: id");
  return v;
};
const nm = (s: string): Name => must(parseName(s));

const hello = (n: number, name: Name, kind: "person" | "business", line: string) => must(makeMessage(mid(n), "hello", { name, accountKind: kind, publicKey: KEY, line })) as Message<"hello">;
const text = (n: number, body: string) => must(makeMessage(mid(n), "text", { text: body }));

function connected(id: number, name: string, kind: "person" | "business", startedByMe: boolean): Conversation {
  let c = must(startWithHello(lid(id), { name: nm(name), address: ADDRESS_THEM }));
  const mine = hello(id * 100 + 1, ME, "person", startedByMe ? "Hello, I saw your listing." : "");
  const theirs = hello(id * 100 + 2, nm(name), kind, startedByMe ? "" : "Hi, are you taking new work?");
  if (startedByMe) {
    c = must(recordHelloSent(c, mine, T0));
    c = receiveHello(c, theirs, ADDRESS_THEM, T0 + 60_000).conversation;
  } else {
    c = receiveHello(c, theirs, ADDRESS_THEM, T0).conversation;
    c = must(recordHelloSent(c, mine, T0 + 60_000));
  }
  return must(setKeys(c, { mySide: "low", pairKeyRef: lid(id) }));
}

/** A sample posting id, and the interview the sample's application conversations carry (HANDOFF.md, part 6). */
const POSTING = must(parsePostingId("5a".repeat(31)));
const INTERVIEW = {
  postingId: POSTING,
  when: "Sample: Thursday 14 January, 10:00",
  where: "Sample: 1200 Sample Street, Unit 4, or https://meet.example/sample-room",
  note: "Sample note. Bring your work boots; ask for the site lead at the gate.",
};
const applicationMessage = (n: number) => must(makeMessage(mid(n), "application", { postingId: POSTING, name: nm("sample-ana"), note: "Sample: I can start next week.", disclosure: null }));

/**
 * A conversation an application began, for the interview message: "business" is the side that
 * received it and sent an interview (the form stays, to propose another); "applicant" the side
 * that sent it and received one.
 */
function applicationConversation(side: "business" | "applicant"): Conversation {
  if (side === "business") {
    const applicant = { name: nm("sample-ana"), address: ADDRESS_THEM };
    const c = must(startFromApplication({ id: lid(5), application: applicationMessage(501), openedFor: POSTING, keys: { mySide: "high", pairKeyRef: lid(5) }, them: applicant, at: T0 }));
    return must(recordSent(c, must(makeMessage(mid(502), "interview", INTERVIEW)), 0, T0 + 600_000));
  }
  let c = must(startApplication(lid(6), POSTING, { name: nm("cedar-roofing"), address: ADDRESS_THEM }));
  c = must(recordApplicationSent(c, applicationMessage(601), { mySide: "low", pairKeyRef: lid(6) }, T0));
  return receive(c, 0, must(makeMessage(mid(602), "interview", INTERVIEW)), T0 + 600_000).conversation;
}

export type SampleExtra = "none" | "business" | "applicant";

export function buildBook(extra: SampleExtra = "none"): Book {
  let book = EMPTY_BOOK;
  let outbox = EMPTY_OUTBOX;

  // A business, connected, a few messages each way, two unread, one send that did not land.
  let a = connected(1, "cedar-roofing", "business", true);
  a = must(recordSent(a, text(11, "Could you look at a leak over the back porch this week?"), 0, T0 + 120_000));
  a = receive(a, 0, text(12, "Yes. Thursday morning works. Is there attic access?"), T0 + 600_000).conversation;
  a = must(recordSent(a, text(13, "There is a hatch in the hall closet."), 1, T0 + 900_000));
  a = receive(a, 1, text(14, "Good. I will bring a ladder and send a quote after."), T0 + 1_200_000).conversation;
  a = receive(a, 2, text(15, "One more thing: is there parking on the street?"), T0 + 1_260_000).conversation;
  book = putConversation(book, a, 0, T0);
  book = { ...book, index: { v: 1, entries: book.index.entries.map((e) => (e.id === a.id ? { ...e, unread: 2 } : e)) } };
  const failed: OutboxEntry = {
    id: mid(16),
    conversationId: a.id,
    kind: "message",
    counter: 2,
    message: text(16, "Yes, right out front."),
    to: ADDRESS_THEM,
    lookupId: "AQ",
    sealed: "AQ",
    done: 0,
    status: "failed",
    problem: "declined",
    at: T0 + 1_300_000,
  };
  const unsure: OutboxEntry = { ...failed, id: mid(17), counter: 3, message: text(17, "Thursday at nine, then."), status: "asking", problem: null, at: T0 + 1_400_000 };
  outbox = withEntry(withEntry(outbox, failed), unsure);

  // A person who said hello and waits for an answer.
  let b = must(startWithHello(lid(2), { name: nm("maya-r"), address: ADDRESS_THEM }));
  b = receiveHello(b, hello(201, nm("maya-r"), "person", "Hi, I am looking for weekend work. Do you need help?"), ADDRESS_THEM, T0 + 2_000_000).conversation;
  book = putConversation(book, b, 1, T0);

  // A hello this account sent, waiting for their answer.
  let c = must(startWithHello(lid(3), { name: nm("river-bakery"), address: ADDRESS_THEM }));
  c = must(recordHelloSent(c, hello(301, ME, "person", "Do you still bake to order?"), T0 + 300_000));
  book = putConversation(book, c, 0, T0);

  // A conversation this account blocked.
  let d = connected(4, "quick-deals", "business", false);
  d = must(changeHello(d, "block"));
  book = putConversation(book, d, 0, T0);

  if (extra !== "none") book = putConversation(book, applicationConversation(extra), 0, T0);

  return { ...book, outbox };
}

function sampleAccount(): AccountContext {
  const nothing = async () => {};
  return {
    status: "in",
    step: "done",
    facts: { door: "worker", setup: null, profile: null, namesOpen: true },
    session: null,
    state: null,
    problem: null,
    rememberedUntil: null,
    door: "worker",
    secret: null,
    hasRecoveryKey: true,
    namesOpen: true,
    pickDoor: () => {},
    open: nothing,
    reload: nothing,
    forgetSecret: () => {},
    logOut: nothing,
  } as unknown as AccountContext;
}

const STAGES: readonly UseWriteStage[] = ["idle", "checking", "asking_wallet", "following", "wallet_still_open"];

export function SampleMessages({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<UseWriteStage>("idle");
  const [extra, setExtra] = useState<SampleExtra>("none");
  const [absent, setAbsent] = useState(false);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const found = STAGES.find((s) => s === query.get("stage"));
    if (found) setStage(found);
    // "?application=business" or "?application=applicant": a conversation an application began, with an interview in it.
    const side = query.get("application");
    if (side === "business" || side === "applicant") setExtra(side);
    // "?programs=absent": the programs as they are on the real build today.
    setAbsent(query.get("programs") === "absent");
  }, []);
  const no = async () => ({ ok: false as const, reason: "sample" });
  const model: MessagesModel = {
    sample: true,
    book: buildBook(extra),
    problem: null,
    lettersOpen: !absent,
    namesOpen: !absent,
    connected: !absent,
    otherWallet: false,
    stage,
    check: { busy: false, report: null, failed: false },
    start: no,
    sayHello: no,
    interview: no,
    send: no,
    retry: no,
    giveUp: no,
    move: no,
    markRead: async () => {},
    checkLetters: async () => {},
    go: () => {},
  };
  return (
    <AccountContextProvider value={sampleAccount()}>
      <MessagesModelProvider value={model}>{children}</MessagesModelProvider>
    </AccountContextProvider>
  );
}

/** The three pages on the sample, as a screenshot run's own pages use them. */
export function SampleRoute({ view }: { view: "list" | "start" | "thread" }) {
  return (
    <SampleMessages>
      <AppShell place="inside">
        {view === "list" ? (
          <MessagesList />
        ) : view === "start" ? (
          <StartConversation />
        ) : (
          <Suspense fallback={null}>
            <Thread />
          </Suspense>
        )}
      </AppShell>
    </SampleMessages>
  );
}
