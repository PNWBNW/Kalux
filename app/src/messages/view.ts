// What the pages show, worked out from the book: the list of conversations, and one conversation
// with its messages, the sends still on their way, and what the person may do next. Codes only;
// the words are in the components' copy file.

import type { Conversation, HelloStatus, LocalId, Message, StoredMessage } from "@kalux/core";
import type { Book } from "./book";
import type { OutboxEntry } from "./outbox";
import { type OtherHello, isConfirmed, seenOf } from "./seen";

export type Preview = { readonly mine: boolean; readonly kind: "text" | "hello" | "other"; readonly text: string };

export type ListRow = {
  readonly id: LocalId;
  readonly name: string | null;
  readonly hello: HelloStatus;
  /** For a hello waiting on one side: whose hello is in. Null otherwise, or when the conversation did not read. */
  readonly requestedBy: "me" | "them" | null;
  /** Whether the other side is confirmed (seen.ts). False when the conversation did not read. */
  readonly confirmed: boolean;
  /** Whether the conversation started with an application rather than a hello. */
  readonly application: boolean;
  readonly lastAt: number;
  readonly unread: number;
  readonly preview: Preview | null;
  /** Sends of this conversation not yet on chain. */
  readonly waiting: number;
  /** Whether one of them ended without landing. */
  readonly failed: boolean;
};

export function previewOf(m: StoredMessage): Preview {
  const msg = m.message as Message;
  if (msg.kind === "text" || msg.kind === "note") return { mine: m.mine, kind: "text", text: msg.body.text };
  if (msg.kind === "hello") return { mine: m.mine, kind: "hello", text: msg.body.line };
  return { mine: m.mine, kind: "other", text: "" };
}

const open = (e: OutboxEntry) => e.status !== "given_up";

/** Every conversation, the newest first. A conversation whose collection did not read is listed by its index line, without a preview. */
export function listRows(book: Book): ListRow[] {
  const rows = book.index.entries.map((line): ListRow => {
    const c = book.conversations.get(line.id);
    const last = c?.messages[c.messages.length - 1];
    const mine = book.outbox.entries.filter((e) => e.conversationId === line.id && open(e));
    return {
      id: line.id,
      name: line.them.name,
      hello: line.hello,
      requestedBy: c && c.hello.status === "requested" ? c.hello.by : null,
      confirmed: c ? isConfirmed(c, book.seen) : false,
      application: c?.link === "application",
      lastAt: line.lastAt,
      unread: line.unread,
      preview: last ? previewOf(last) : null,
      waiting: mine.length,
      failed: mine.some((e) => e.status === "failed"),
    };
  });
  return rows.sort((a, b) => b.lastAt - a.lastAt);
}

export type Action = "say_hello" | "answer_hello" | "decline" | "block" | "unblock" | "write";

export type Thread = {
  readonly conversation: Conversation;
  readonly unread: number;
  readonly messages: readonly StoredMessage[];
  /** Sends on their way or failed, oldest first. Given-up entries are not shown. */
  readonly pending: readonly OutboxEntry[];
  readonly actions: readonly Action[];
  /** Whether the other side is confirmed (seen.ts). Until it is, the pages say so and this side cannot write. */
  readonly confirmed: boolean;
  /** Other hellos under the same name, kept beside the one the conversation holds while it is not confirmed. */
  readonly others: readonly OtherHello[];
};

/** What the person may do in a conversation, by where its hello stands and what is on its way. */
export function actionsOf(c: Conversation, pending: readonly OutboxEntry[], confirmed = true, unanswered = 0): Action[] {
  const helloOnItsWay = pending.some((e) => e.kind === "hello");
  const answerAgain = unanswered > 0 && !helloOnItsWay ? (["answer_hello"] as const) : [];
  switch (c.hello.status) {
    case "blocked":
      return ["unblock"];
    case "stranger":
      return helloOnItsWay ? ["block"] : ["say_hello", "block"];
    case "requested":
      if (c.hello.by === "me") return [...answerAgain, "block"];
      return helloOnItsWay ? ["block"] : ["answer_hello", "decline", "block"];
    case "connected":
      if (!c.keys) return ["block"];
      return confirmed ? ["write", "block"] : [...answerAgain, "block"];
  }
}

export function threadOf(book: Book, id: LocalId): Thread | null {
  const c = book.conversations.get(id);
  if (!c) return null;
  const pending = book.outbox.entries.filter((e) => e.conversationId === id && open(e)).sort((a, b) => a.at - b.at);
  const confirmed = isConfirmed(c, book.seen);
  const others = confirmed ? [] : seenOf(book.seen, id).others;
  return {
    conversation: c,
    unread: book.index.entries.find((e) => e.id === id)?.unread ?? 0,
    messages: c.messages,
    pending,
    actions: actionsOf(c, pending, confirmed, others.filter((o) => !o.answered).length),
    confirmed,
    others,
  };
}
