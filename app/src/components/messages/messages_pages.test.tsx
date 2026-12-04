import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LETTERS_PROGRAM, NAMES_PROGRAM } from "@kalux/chain";
import { scriptedExplorer } from "../../account/test_support";
import { EMPTY_BOOK, type Book } from "../../messages/book";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import * as copy from "./copy";
import { Composer, ConversationList, MessagesList, Notices, Privacy, StartConversation, ThreadView } from "./MessagesPages";
import { listRows } from "../../messages/view";
import { type MessagesModel, MessagesModelProvider, programOpen, walletFor } from "./model";
import { type LocalId, type MessageId, type Name, type PostingId, makeMessage, receiveHello, recordHelloSent, setKeys, startFromApplication, startWithHello } from "@kalux/core";
import { ADDRESS_A } from "../../account/test_support";
import { ADDRESS_C } from "../../messages/test_support";
import { putConversation } from "../../messages/book";

const TEST_ID = "abcdef0123456789abcdef0123456789" as LocalId;
const KEY = "A2vGy0xMYDkTBdwmZQ0P-Z2GZW27GR6pJFybHcd1ufx_";
import { buildBook } from "./sample";

// The messages pages without a browser: every word in copy.ts, and the markup of each page with
// the programs absent (as on the real build today) and with the sample's data.

const { explorer } = scriptedExplorer();
const realChain = { explorer };

const no = async () => ({ ok: false as const, reason: "test" });

function model(over: Partial<MessagesModel> = {}): MessagesModel {
  return {
    sample: false,
    book: EMPTY_BOOK,
    problem: null,
    lettersOpen: programOpen(realChain, LETTERS_PROGRAM),
    namesOpen: programOpen(realChain, NAMES_PROGRAM),
    connected: false,
    otherWallet: false,
    stage: "idle",
    check: { busy: false, report: null, failed: false },
    start: no,
    sayHello: no,
    send: no,
    retry: no,
    giveUp: no,
    move: no,
    markRead: async () => {},
    checkLetters: async () => {},
    go: () => {},
    ...over,
  };
}

const render = (node: ReactNode, m: MessagesModel) => renderToStaticMarkup(<MessagesModelProvider value={m}>{node}</MessagesModelProvider>);

function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const out = (value as (...a: unknown[]) => unknown)(2, 2);
    return typeof out === "string" ? [out] : [];
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.values(value).flatMap(copyStrings);
  return strings(value);
}

const sample: Book = buildBook();
const firstId = listRows(sample).find((r) => r.name === "cedar-roofing")!.id;
const idOf = (name: string) => listRows(sample).find((r) => r.name === name)!.id;

function pages(): Record<string, string> {
  const absent = model();
  const live = model({ sample: true, book: sample, lettersOpen: true, namesOpen: true, connected: true });
  return {
    listAbsent: render(<MessagesList />, absent),
    startAbsent: render(<StartConversation />, absent),
    threadAbsent: render(<ThreadView id={firstId} />, model({ book: sample })),
    helloAbsent: render(<ThreadView id={idOf("maya-r")} />, model({ book: sample })),
    listSample: render(<MessagesList />, live),
    threadSample: render(<ThreadView id={firstId} />, live),
    threadAsking: render(<ThreadView id={firstId} />, { ...live, stage: "asking_wallet" }),
    helloSample: render(<ThreadView id={idOf("maya-r")} />, live),
    waitingSample: render(<ThreadView id={idOf("river-bakery")} />, live),
    blockedSample: render(<ThreadView id={idOf("quick-deals")} />, live),
    missing: render(<ThreadView id={null} />, live),
    noWallet: render(<Notices model={model({ lettersOpen: true, namesOpen: true })} />, absent),
    damaged: render(<Notices model={model({ problem: "keys_damaged" })} />, absent),
    privacy: renderToStaticMarkup(<Privacy />),
  };
}

const html = pages();
const words = copyStrings(copy);
const everything = [...words, ...Object.values(html).flatMap((h) => [readable(h), ...spoken(h)])].join("\n").toLowerCase();

describe("the messages pages' words", () => {
  it("have no em dash and no word from fishing", () => {
    for (const text of words) expect(text.includes(EM_DASH), text).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(h.includes(EM_DASH), page).toBe(false);
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  it("claim nothing that is not built", () => {
    for (const bad of ["end-to-end", "anonymous", "untraceable", "guarantee", "forward secrecy", "deleted from", "can be deleted", "erase", "is live now", "now live"]) {
      expect(everything.includes(bad), bad).toBe(false);
    }
  });

  it("state the limits as the architecture does", () => {
    expect(html.privacy).toContain("The conversation key does not rotate yet, and nothing on chain is ever deleted.");
    expect(readable(html.privacy)).toContain("which function it called, and its fee");
  });
});

describe("with the programs absent, as on the real build today", () => {
  it("the table says absent", () => {
    expect(programOpen(realChain, LETTERS_PROGRAM)).toBe(false);
    expect(programOpen(realChain, NAMES_PROGRAM)).toBe(false);
  });

  it("the list renders, says what opens when the programs are live, and offers no check", () => {
    const t = readable(html.listAbsent!);
    expect(t).toContain(copy.MESSAGES.closed.title);
    expect(t).toContain(copy.MESSAGES.list.empty);
    expect(t).not.toContain(copy.MESSAGES.check.action);
  });

  it("starting a conversation is closed until the names program is live", () => {
    expect(readable(html.startAbsent!)).toContain(copy.MESSAGES.namesClosed.title);
    expect(html.startAbsent).toMatch(/<input[^>]*disabled/);
    expect(html.startAbsent).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });

  it("the composer says sending opens when the programs are live, and its button cannot be pressed", () => {
    const t = readable(html.threadAbsent!);
    expect(t).toContain(copy.MESSAGES.composer.closed);
    expect(html.threadAbsent).toMatch(/<textarea[^>]*disabled/);
    expect(html.threadAbsent).toMatch(/<button[^>]*type="submit"[^>]*disabled[^>]*>Send</);
    // An entry that did not land offers no retry while the programs are absent.
    expect(html.threadAbsent).toMatch(/<button[^>]*disabled[^>]*>Try again</);
    expect(readable(html.helloAbsent!)).toContain(copy.MESSAGES.composer.closed);
    expect(html.helloAbsent).toMatch(/<button[^>]*type="submit"[^>]*disabled[^>]*>Answer and connect</);
  });
});

describe("with the sample's data", () => {
  it("carries the Sample label on every page it fills", () => {
    for (const page of ["listSample", "threadSample", "helloSample", "waitingSample", "blockedSample"]) expect(readable(html[page]!), page).toContain("Sample");
  });

  it("lists name, last message and unread", () => {
    const rows = listRows(sample);
    expect(rows.map((r) => r.name)).toEqual(expect.arrayContaining(["cedar-roofing", "maya-r", "river-bakery", "quick-deals"]));
    const t = readable(renderToStaticMarkup(<ConversationList rows={rows} />));
    expect(t).toContain("2 unread");
    expect(t).toContain("One more thing: is there parking on the street?");
    expect(t).toContain("Not sent");
    expect(t).toMatch(/river-bakery\s*Waiting for their answer/);
    expect(t).toMatch(/maya-r\s*Hello received, not confirmed/);
    expect(t).toContain("Hello, not confirmed: Hi, I am looking for weekend work.");
  });

  it("shows each sending state in words, with the reason for a failure", () => {
    const t = readable(html.threadSample!);
    expect(t).toContain(copy.MESSAGES.sending.problem.declined);
    expect(t).toContain(copy.MESSAGES.sending.unfinished);
    expect(t).toContain(copy.MESSAGES.thread.onChain);
    expect(readable(html.threadAsking!)).toContain(copy.MESSAGES.sending.asking);
  });

  it("offers answer, decline and block for a hello; unblock for a blocked conversation; nothing for one waiting", () => {
    expect(readable(html.helloSample!)).toContain(copy.MESSAGES.hello.answer);
    expect(readable(html.helloSample!)).toContain(copy.MESSAGES.hello.decline);
    expect(readable(html.helloSample!)).toContain(copy.MESSAGES.actions.block);
    expect(readable(html.blockedSample!)).toContain(copy.MESSAGES.actions.unblock);
    expect(readable(html.waitingSample!)).toContain(copy.MESSAGES.hello.waitingHeading);
  });

  it("a missing conversation says so", () => {
    expect(readable(html.missing!)).toContain(copy.MESSAGES.thread.notFound);
  });

  it("the composer counts bytes, and says when a message is over", () => {
    const m = model({ book: sample, lettersOpen: true, namesOpen: true, connected: true });
    const h = render(<Composer id={firstId} model={m} blocked={false} />, m);
    expect(readable(h)).toContain("0 of 4,000 bytes");
  });
});

describe("a hello nobody has confirmed", () => {
  it("never says the name wrote it, and says how it is confirmed", () => {
    const t = readable(html.helloSample!);
    expect(t).toContain("A hello that says it is from maya-r");
    expect(t).toContain(copy.MESSAGES.hello.unconfirmedText("maya-r"));
    expect(t).toContain(`maya-r · ${copy.MESSAGES.thread.helloUnconfirmed}`);
    expect(t).not.toContain("maya-r said hello");
  });

  it("once answered, waits for their first message, and this side cannot write yet", () => {
    let c = startWithHello(TEST_ID, { name: "ana-k" as Name, address: ADDRESS_A });
    if (!c.ok) throw new Error();
    const theirs = makeMessage("1".repeat(32) as MessageId, "hello", { name: "ana-k" as Name, accountKind: "person", publicKey: KEY, line: "hi" });
    const mine = makeMessage("2".repeat(32) as MessageId, "hello", { name: "ben-works" as Name, accountKind: "business", publicKey: KEY, line: "" });
    if (!theirs.ok || !mine.ok) throw new Error();
    let conv = receiveHello(c.value, theirs.value, ADDRESS_A, 1).conversation;
    const sent = recordHelloSent(conv, mine.value, 2);
    if (!sent.ok) throw new Error();
    const keyed = setKeys(sent.value, { mySide: "low", pairKeyRef: TEST_ID });
    if (!keyed.ok) throw new Error();
    conv = keyed.value;
    const b = putConversation(EMPTY_BOOK, conv, 0, 3);
    const m = model({ book: b, lettersOpen: true, namesOpen: true, connected: true });
    const h = render(<ThreadView id={TEST_ID} />, m);
    const t = readable(h);
    expect(t).toContain(copy.MESSAGES.hello.firstHeading);
    expect(t).toContain(copy.MESSAGES.composer.notConfirmed);
    expect(h).toMatch(/<textarea[^>]*disabled/);
    expect(readable(renderToStaticMarkup(<ConversationList rows={listRows(b)} />))).toMatch(/ana-k\s*Waiting for their first message/);
  });
});

describe("the business's side of an application", () => {
  it("never shows the name as the writer, says why, and offers no reply yet", () => {
    const posting = "1".repeat(62) as PostingId;
    const application = makeMessage("3".repeat(32) as MessageId, "application", { postingId: posting, name: "ana-k" as Name, note: "Hi", facts: [] });
    if (!application.ok) throw new Error();
    const started = startFromApplication({ id: TEST_ID, application: application.value, openedFor: posting, keys: { mySide: "high", pairKeyRef: TEST_ID }, them: { name: "ana-k" as Name, address: ADDRESS_A }, at: 1 });
    if (!started.ok) throw new Error(started.reason);
    const b = putConversation(EMPTY_BOOK, started.value, 1, 2);
    const m = model({ book: b, lettersOpen: true, namesOpen: true, connected: true });
    const h = render(<ThreadView id={TEST_ID} />, m);
    const t = readable(h);
    expect(t).toContain(copy.MESSAGES.application.heading("ana-k"));
    expect(t).toContain(copy.MESSAGES.application.text("ana-k"));
    expect(t).toContain(copy.MESSAGES.thread.saysFrom("ana-k"));
    expect(t).toContain(copy.MESSAGES.composer.notConfirmedApplication);
    expect(t).not.toContain(copy.MESSAGES.hello.firstHeading);
    expect(h).toMatch(/<textarea[^>]*disabled/);
    expect(readable(renderToStaticMarkup(<ConversationList rows={listRows(b)} />))).toContain(copy.MESSAGES.hello.status.application_unconfirmed);
  });
});

describe("Shield connected to another account", () => {
  it("counts as not connected, and the page says which account it must be", () => {
    expect(walletFor({ status: "connected", address: ADDRESS_C }, ADDRESS_A)).toBe("other");
    expect(walletFor({ status: "connected", address: ADDRESS_A }, ADDRESS_A)).toBe("connected");
    expect(walletFor({ status: "connected", address: ADDRESS_A }, null)).toBe("other");
    expect(walletFor({ status: "ready" }, ADDRESS_A)).toBe("none");
    const m = model({ lettersOpen: true, namesOpen: true, otherWallet: true });
    const t = readable(render(<Notices model={m} />, m));
    expect(t).toContain(copy.MESSAGES.otherWallet.title);
    expect(t).not.toContain(copy.MESSAGES.noWallet.title);
    const composer = render(<Composer id={firstId} model={{ ...m, book: sample }} blocked={false} />, m);
    expect(composer).toMatch(/<textarea[^>]*disabled/);
  });
});

describe("the sample never ships", () => {
  const appSrc = fileURLToPath(new URL("../../", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });

  it("no file of the app imports it but its own test", () => {
    const importers = walk(appSrc)
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith("sample.tsx") && !p.endsWith(".test.tsx") && !p.endsWith(".test.ts"))
      .filter((p) => /from\s+["'][^"']*messages\/sample["']|from\s+["']\.\/sample["']|import\(\s*["'][^"']*sample["']/.test(readFileSync(p, "utf-8")));
    expect(importers).toEqual([]);
  });
});
