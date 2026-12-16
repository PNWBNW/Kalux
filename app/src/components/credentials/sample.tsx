"use client";

// SAMPLE-FIXTURE-CREDENTIALS. A fixture for screenshots only: a worker's conversation with a
// business (one credential arrived, one ask waiting), a business's conversation with a worker (one
// request to answer, one vouched and not yet sent), the vouching page and its review, and
// "Credentials you vouched" with a credential in each state, with no vault, no explorer and no
// Shield behind them. No route of the app imports this file (a test checks it), so the real build
// leaves it out; a screenshot run adds pages of its own that do, builds, and removes them. Every
// page it fills carries the Sample label, and none of its buttons does anything.

import {
  type Conversation,
  type CredentialFacts,
  type LocalId,
  type MessageId,
  type Name,
  type StoredMessage,
  type VouchedEntry,
  isMessageId,
  makeMessage,
  parseLocalId,
  parseName,
  receive,
  receiveHello,
  recordHelloSent,
  recordSent,
  setKeys,
  startWithHello,
} from "@kalux/core";
import { HYBRID_OFFER_BYTES, toBase64Url } from "@kalux/crypto";
import type { UseWriteStage } from "@kalux/wallet";
import { type ReactNode, useEffect, useState } from "react";
import type { Arrival, Room, Store, VouchedRow } from "../../credentials/service";
import { EMPTY_SENDS } from "../../credentials/sends";
import { EMPTY_BOOK, putConversation } from "../../messages/book";
import { EMPTY_OUTBOX } from "../../messages/outbox";
import { AppShell } from "../app/AppShell";
import { type AccountContext, AccountContextProvider } from "../app/session";
import { ThreadView } from "../messages/MessagesPages";
import { type MessagesModel, MessagesModelProvider } from "../messages/model";
import { ThreadCredentials, VouchView, VouchedView } from "./CredentialsPages";
import { type CredentialsModel, CredentialsModelProvider } from "./model";

const ADDRESS_THEM = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const KEY = "A2vGy0xMYDkTBdwmZQ0P-Z2GZW27GR6pJFybHcd1ufx_";
/** 32 bytes, base64url: the lock a sample request carries. Made up; nothing opens with it. */
const LOCK = "c2FtcGxlLWxvY2stbm90LWEtcmVhbC1vbmUtLS0tLS0";
/** A sample ask's offer: zero bytes of the right length, never sealed to. */
const OFFER = toBase64Url(new Uint8Array(HYBRID_OFFER_BYTES));
const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);

function must<T>(r: { ok: true; value: T } | { ok: false; reason: unknown }): T {
  if (!r.ok) throw new Error(`sample: ${String(r.reason)}`);
  return r.value;
}

const hex = (n: number, width = 32) => n.toString(16).padStart(width, "0");
const lid = (n: number): LocalId => must(parseLocalId(hex(n + 1)));
const mid = (n: number): MessageId => {
  const v = hex(0x2000 + n);
  if (!isMessageId(v)) throw new Error("sample: id");
  return v;
};
const nm = (s: string): Name => must(parseName(s));

function connected(id: number, me: string, meKind: "person" | "business", them: string, themKind: "person" | "business"): Conversation {
  let c = must(startWithHello(lid(id), { name: nm(them), address: ADDRESS_THEM }));
  const mine = must(makeMessage(mid(id * 100 + 1), "hello", { name: nm(me), accountKind: meKind, publicKey: KEY, line: "Hello" }));
  const theirs = must(makeMessage(mid(id * 100 + 2), "hello", { name: nm(them), accountKind: themKind, publicKey: KEY, line: "" }));
  c = must(recordHelloSent(c, mine as never, T0));
  c = receiveHello(c, theirs as never, ADDRESS_THEM, T0 + 60_000).conversation;
  return must(setKeys(c, { mySide: "low", pairKeyRef: lid(id) }));
}

const request = (n: number, kind: "employment" | "contract" | "licence" | "skill", note: string) => must(makeMessage(mid(n), "vouch_request", { kind, lock: LOCK, note, offer: OFFER }));

const ROOFER: CredentialFacts = {
  kind: "employment",
  expires: "",
  fields: { role: "Roofer", from: "2023-04", to: "2025-10", place: "Walla Walla", hours: "full-time", summary: "Tear-offs and new roofs on houses. Careful on ladders, and on time every day." },
};
const SLATE: CredentialFacts = { kind: "skill", expires: "2028-06", fields: { skill: "Slate roofing", level: "proficient", summary: "" } };
const SITE: CredentialFacts = { kind: "contract", expires: "", fields: { work: "Gutter replacement on a warehouse", from: "2025-06", to: "2025-07", place: "", summary: "" } };

/** The worker's conversation: two asks sent, one answered with a credential. */
function workerConversation(): Conversation {
  let c = connected(1, "sample-you", "person", "cedar-roofing", "business");
  c = must(recordSent(c, request(11, "employment", "My two years on your crew, 2023 to 2025."), 0, T0 + 120_000));
  c = must(recordSent(c, request(12, "skill", "Slate work, if you can speak to it."), 1, T0 + 180_000));
  // The credential message as it arrived, shown by its kind only: its words are on the panel.
  const arrived = { message: { v: 1, id: mid(13), kind: "credential", body: {} }, mine: false, counter: 0, at: T0 + 900_000 } as unknown as StoredMessage;
  return { ...c, messages: [...c.messages, arrived] };
}

/** The business's conversation: two requests from a worker, one vouched for and not sent yet. */
function businessConversation(): Conversation {
  let c = connected(2, "sample-business", "business", "maya-r", "person");
  c = receive(c, 0, request(21, "employment", "Weekend crew lead, spring and summer 2025."), T0 + 200_000).conversation;
  c = receive(c, 1, request(22, "contract", ""), T0 + 260_000).conversation;
  return c;
}

const entry = (n: number, conversation: LocalId, req: MessageId, stage: VouchedEntry["stage"], seed: boolean): VouchedEntry =>
  ({
    ref: lid(100 + n),
    conversationId: conversation,
    request: req,
    issuer: ADDRESS_THEM,
    issuerName: "sample-business",
    subject: ADDRESS_THEM,
    lock: LOCK,
    holder: LOCK,
    root: LOCK,
    id: String(1000 + n),
    facts: [],
    seed: seed ? LOCK : null,
    stage,
    createdAt: T0 + n * 60_000,
  }) as unknown as VouchedEntry;

const BUSINESS_CONV = lid(2);

function vouchedRows(): VouchedRow[] {
  const at = { issuedAt: 9_120_400, changedAt: 9_120_400, nameHeld: "held" as const };
  return [
    { entry: entry(6, BUSINESS_CONV, mid(22), "issued", true), facts: SITE, theirName: "maya-r", chain: { state: "active", ...at }, send: null, delivery: "none" },
    { entry: entry(5, lid(7), mid(51), "saved", true), facts: ROOFER, theirName: "joe-p", chain: { state: "not_on_chain" }, send: { ref: lid(105), action: "issue", why: null, status: "failed", problem: "declined", at: T0 }, delivery: "none" },
    { entry: entry(4, lid(8), mid(61), "kept", false), facts: { ...ROOFER, fields: { ...ROOFER.fields, role: "Crew lead" } }, theirName: "ana-k", chain: { state: "active", ...at }, send: null, delivery: "landed" },
    { entry: entry(3, lid(9), mid(71), "kept", false), facts: SLATE, theirName: "lee-w", chain: { state: "replaced", issuedAt: 9_001_200, changedAt: 9_110_000, nameHeld: "held" }, send: null, delivery: "landed" },
    { entry: entry(2, lid(10), mid(81), "delivered", true), facts: SITE, theirName: "sam-o", chain: { state: "withdrawn", issuedAt: 8_900_000, changedAt: 9_050_000, nameHeld: "held" }, send: null, delivery: "landed" },
  ];
}

export type SampleQuery = { readonly as: "person" | "business"; readonly absent: boolean; readonly stage: UseWriteStage; readonly empty?: boolean };

/** The credentials model on fixed data. Every action answers "sample" and changes nothing. */
export function sampleModel(q: SampleQuery): CredentialsModel {
  const no = async () => ({ ok: false as const, reason: "sample" });
  const worker = workerConversation();
  const business = businessConversation();
  const store: Store = {
    vouched: { v: 1, entries: q.as === "business" ? [entry(6, BUSINESS_CONV, mid(22), "issued", true)] : [] },
    held: {
      v: 1,
      entries:
        q.as === "person"
          ? [{ state: "asked", ref: lid(201), conversationId: worker.id, request: mid(12), kind: "skill", issuer: ADDRESS_THEM, subject: ADDRESS_THEM, secret: LOCK, askedAt: T0 }]
          : [],
    },
    sends: EMPTY_SENDS,
  } as unknown as Store;
  const arrival: Arrival = { messageId: mid(13), request: mid(11), state: "ready", issuerName: "cedar-roofing", facts: ROOFER, id: 1001n, told: false };
  const room: Room = { ok: true, request: { id: mid(21), kind: "employment", note: "Weekend crew lead, spring and summer 2025.", lock: new Uint8Array(32), offer: new Uint8Array(HYBRID_OFFER_BYTES) }, them: { name: "maya-r", address: ADDRESS_THEM }, prefill: null };
  return {
    sample: true,
    open: !q.absent,
    connected: !q.absent,
    otherWallet: false,
    kind: q.as,
    stage: q.stage,
    store,
    problem: null,
    reload: async () => {},
    askRoom: async () => (q.absent ? "not_live" : null),
    ask: no,
    forgetAsk: no,
    arrivals: async () => ({ ok: true, arrivals: [arrival] }),
    keep: no,
    tellKept: no,
    settle: async () => {},
    room: async () => (q.absent ? { ok: false, reason: "not_live" } : room),
    vouch: no,
    rows: async () => ({ ok: true, rows: q.empty ? [] : vouchedRows() }),
    sendIssue: async () => ({ kind: "refused", reason: "damaged" }),
    giveUp: no,
    deliver: no,
    revoke: async () => ({ kind: "refused", reason: "damaged" }),
    clear: no,
    go: () => {},
  };
}

/** The sample conversations, for the thread view and the tests. */
export const sampleConversations = { worker: workerConversation, business: businessConversation };
/** The sample rows of "Credentials you vouched". */
export const sampleRows = vouchedRows;
/** The sample request's room, as the vouching page reads it. */
export const sampleRoom = async (q: SampleQuery): Promise<Room> => sampleModel(q).room(BUSINESS_CONV, mid(21), null);
export const SAMPLE_REQUEST = mid(21);
export const SAMPLE_BUSINESS_CONVERSATION = BUSINESS_CONV;
export const SAMPLE_FACTS = ROOFER;

function sampleAccount(door: "worker" | "business"): AccountContext {
  const nothing = async () => {};
  return {
    status: "in",
    step: "done",
    facts: { door, setup: null, profile: null, namesOpen: true },
    session: null,
    state: null,
    problem: null,
    rememberedUntil: null,
    door,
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

function messagesModel(c: Conversation, absent: boolean): MessagesModel {
  const no = async () => ({ ok: false as const, reason: "sample" });
  return {
    sample: true,
    book: { ...putConversation(EMPTY_BOOK, c, 0, T0), outbox: EMPTY_OUTBOX },
    problem: null,
    lettersOpen: !absent,
    namesOpen: !absent,
    connected: !absent,
    otherWallet: false,
    stage: "idle",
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
}

export type SampleView = "thread" | "vouch" | "review" | "vouched";

/** One credentials page on the sample, as a screenshot run's own pages use them. "?as=business", "?programs=absent". */
export function SampleCredentialsRoute({ view }: { view: SampleView }) {
  const [q, setQ] = useState<SampleQuery | null>(null);
  const [rows, setRows] = useState<VouchedRow[] | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const as = query.get("as") === "business" || view !== "thread" ? "business" : "person";
    const next: SampleQuery = { as, absent: query.get("programs") === "absent", stage: "idle", empty: query.get("empty") === "1" };
    setQ(next);
    void sampleModel(next)
      .rows()
      .then((r) => setRows(r.ok ? r.rows : []));
    void sampleRoom(next).then(setRoom);
  }, [view]);
  if (q === null) return null;
  const model = sampleModel(q);
  const conversation = q.as === "business" ? businessConversation() : workerConversation();
  let page: ReactNode;
  if (view === "thread") {
    page = (
      <MessagesModelProvider value={messagesModel(conversation, q.absent)}>
        <ThreadView id={conversation.id} credentials={(c) => <ThreadCredentials conversation={c} />} />
      </MessagesModelProvider>
    );
  } else if (view === "vouched") {
    page = <VouchedView rows={rows} failure={null} model={model} />;
  } else {
    page = (
      <VouchView
        target={{ id: BUSINESS_CONV, request: mid(21), replaces: null }}
        room={room}
        model={model}
        start={view === "review" ? "review" : "form"}
        values={view === "review" ? { expires: "", fields: { role: "Weekend crew lead", from: "2025-03", to: "2025-09", place: "Walla Walla", hours: "part-time", summary: "Ran a crew of four on weekend jobs. Kept sites clean and safe." } } : undefined}
      />
    );
  }
  return (
    <AccountContextProvider value={sampleAccount(q.as === "business" ? "business" : "worker")}>
      <CredentialsModelProvider value={model}>
        <AppShell place="inside">{page}</AppShell>
      </CredentialsModelProvider>
    </AccountContextProvider>
  );
}
