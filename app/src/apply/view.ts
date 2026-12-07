// What the application pages show, worked out from what the vault keeps: a worker's own
// applications with where each stands, and the applications a business received on one posting,
// with their resume facts checked here and their credentials handed on, with the sender, to the
// reader's check (which reads the chain, so it runs on the page). Codes only; the words are in the
// components' copy file.

import {
  type ApplicantList,
  type ApplicationState,
  type CheckedDisclosure,
  type DisclosureRefusal,
  type LocalId,
  type Message,
  type MyPosting,
  type PostingId,
  checkResumeDisclosure,
} from "@kalux/core";
import { type JsonObject, toHex } from "@kalux/crypto";
import type { Book } from "../messages/book";
import type { OutboxProblem } from "../messages/outbox";
import type { Applying, ApplyingStatus } from "./applying";
import type { MyApplications } from "@kalux/core";

export type MyApplicationRow =
  | {
      /** On chain: the conversation it started, and where the application stands. */
      readonly kind: "sent";
      readonly postingId: PostingId;
      readonly conversationId: LocalId;
      readonly business: string | null;
      readonly poster: string | null;
      readonly title: string | null;
      readonly state: ApplicationState | null;
      /** Whether its conversation is in this account (it always is, unless making it failed). */
      readonly hasConversation: boolean;
      readonly at: number;
    }
  | {
      /** Sealed and kept, not yet seen on chain. */
      readonly kind: "pending";
      readonly postingId: PostingId;
      readonly conversationId: LocalId;
      readonly business: string;
      readonly poster: string;
      readonly title: string | null;
      readonly status: ApplyingStatus;
      readonly problem: OutboxProblem | null;
      readonly done: number;
      readonly at: number;
    };

/** Every application of this account, the newest first: those on their way, then those on chain. */
export function myApplicationRows(book: Book, applications: MyApplications, applying: Applying): MyApplicationRow[] {
  const pending: MyApplicationRow[] = applying.entries.map((e) => ({
    kind: "pending",
    postingId: e.postingId,
    conversationId: e.conversationId,
    business: e.business,
    poster: e.poster,
    title: applying.titles[e.postingId] ?? null,
    status: e.status,
    problem: e.problem,
    done: e.done,
    at: e.at,
  }));
  const sent: MyApplicationRow[] = applications.entries.map((e) => {
    const c = book.conversations.get(e.conversationId);
    return {
      kind: "sent",
      postingId: e.postingId,
      conversationId: e.conversationId,
      business: c?.them.name ?? null,
      poster: c?.them.address ?? null,
      title: applying.titles[e.postingId] ?? null,
      state: c?.application?.state ?? null,
      hasConversation: c !== undefined,
      at: e.appliedAt,
    };
  });
  return [...pending.sort((a, b) => b.at - a.at), ...sent.sort((a, b) => b.at - a.at)];
}

/**
 * The resume facts attached to an application, as the reader's check found them: null when none
 * were attached; otherwise the facts proven to belong to the resume behind the root, or why the
 * whole disclosure was refused. Never that a fact is true.
 */
export type AttachedFacts = { readonly ok: true; readonly value: CheckedDisclosure } | { readonly ok: false; readonly reason: DisclosureRefusal } | null;

export type Received = {
  readonly conversationId: LocalId;
  readonly name: string;
  readonly note: string;
  readonly attached: AttachedFacts;
  /**
   * The credentials attached, as they came (each judged by the reader's check on the page, which
   * reads the chain: `credentials.ts`'s `checkAttached`). Empty when none were attached.
   */
  readonly credentials: readonly JsonObject[];
  /**
   * The account that sent the application: the hello's sender, which receiving checked holds the
   * name, and the conversation's other side. A credential must be bound to it. Null when the
   * conversation is missing.
   */
  readonly sender: string | null;
  /**
   * Whether another application on this posting under this same name carries facts that checked
   * out under the same full root: parts of one resume, sent twice under one name.
   */
  readonly sameName: boolean;
  /**
   * The other names on this posting whose applications carry facts that checked out under the same
   * full root, each once, in the list's order. Facts carry no name, so either one applicant attached
   * facts from another person's resume, or one person holds both names.
   */
  readonly otherNames: readonly string[];
  readonly state: ApplicationState | null;
  /** A second (or later) application under a name already on the list: kept beside the first, marked. */
  readonly second: boolean;
  readonly at: number;
  /** Messages in the conversation the business has not read. */
  readonly unread: number;
};

/** The applications a business received on one posting, the newest first. */
export function receivedOn(book: Book, list: ApplicantList): Received[] {
  const rows: (Omit<Received, "sameName" | "otherNames"> & { root: string | null })[] = [];
  const names = new Set<string>();
  for (const a of list.applicants) {
    const second = names.has(a.name);
    names.add(a.name);
    const c = book.conversations.get(a.conversationId);
    const first = c?.messages.find((m) => !m.mine && m.message.kind === "application");
    const body = first ? (first.message as Message<"application">).body : null;
    // The reader's check, on what arrived: every fact against the root, nothing repeated.
    const attached: AttachedFacts = body && body.disclosure !== null ? checkResumeDisclosure(body.disclosure) : null;
    rows.push({
      conversationId: a.conversationId,
      name: a.name,
      note: body?.note ?? "",
      attached,
      credentials: body?.credentials ?? [],
      sender: c?.them.address ?? null,
      root: attached?.ok ? toHex(attached.value.root) : null,
      state: c?.application?.state ?? null,
      second,
      at: first?.at ?? 0,
      unread: book.index.entries.find((e) => e.id === a.conversationId)?.unread ?? 0,
    });
  }
  const out: Received[] = rows.map(({ root, ...row }) => {
    // Only roots that passed the check, compared on all 64 hex characters.
    const others = root === null ? [] : rows.filter((o) => o.conversationId !== row.conversationId && o.root === root);
    return {
      ...row,
      sameName: others.some((o) => o.name === row.name),
      otherNames: [...new Set(others.filter((o) => o.name !== row.name).map((o) => o.name))],
    };
  });
  return out.sort((a, b) => b.at - a.at);
}

/** This business's posting with that id, as its vault keeps it. */
export const myPosting = (postings: readonly MyPosting[], postingId: PostingId): MyPosting | null => postings.find((p) => p.postingId === postingId) ?? null;
