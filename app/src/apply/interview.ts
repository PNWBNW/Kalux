// The interview message (docs/architecture/HANDOFF.md, part 6): the business answers an
// application with a time, a place and a note, sent sealed in the conversation the application
// began. It is core's `interview` message as it is: { postingId, when, where, note }, `when` and
// `where` one line of at most 200 bytes each, `note` at most 2,000. One approval when the sealed
// message fits one letter, as a short one does; a long note may go as pages, one approval each,
// and the form says so before it is sent (`interviewGoes`).
//
// The app hosts nothing: no call, no calendar entry, no reminder, no reply button beyond the
// conversation. `where` is text, shown to the other side as text to copy, never as a link, whatever
// it holds. An interview outside a job posting is left for later (part 12): only a conversation that
// began with an application, on the business's side, while the application is sent, seen or already
// at an interview (core's application flow), offers it.

import {
  type Conversation,
  type LocalId,
  MAX_INTERVIEW_LINE_BYTES,
  MAX_NOTE_BYTES,
  type MessageBody,
  applicationStep,
  cleanBlock,
  cleanLine,
  textProblems,
} from "@kalux/core";
import { ENVELOPE_OVERHEAD, utf8 } from "@kalux/crypto";
import { LETTER_BYTES } from "@kalux/chain";
import type { SendStage } from "../messages/letters";
import { type Delivery, type Deps, loadBook, sendMessage } from "../messages/service";

/** What the form gives: the three texts as typed. */
export type InterviewInput = { readonly when: string; readonly where: string; readonly note: string };

export type InterviewField = "when" | "where" | "note";
/** Why a field is refused: empty when it is needed, more than one line, a character that cannot be kept, or too long. */
export type InterviewProblem = { readonly field: InterviewField; readonly code: "required" | "one_line" | "bad_characters" | "too_long" };

const RULES = {
  when: { maxBytes: MAX_INTERVIEW_LINE_BYTES, required: true, multiline: false },
  where: { maxBytes: MAX_INTERVIEW_LINE_BYTES, required: true, multiline: false },
  note: { maxBytes: MAX_NOTE_BYTES, required: false, multiline: true },
} as const;

/** The three texts in the form they are kept and sent in: each line trimmed, the note's line breaks as "\n". */
export function cleanInterview(input: InterviewInput): InterviewInput {
  return { when: cleanLine(input.when), where: cleanLine(input.where), note: cleanBlock(input.note) };
}

/** What is wrong with each field, by core's text rule for the interview message. Empty when it can be sent. */
export function interviewProblems(input: InterviewInput): InterviewProblem[] {
  const clean = cleanInterview(input);
  return (Object.keys(RULES) as InterviewField[]).flatMap((field) =>
    textProblems(field, field, clean[field], RULES[field]).map((p) => ({ field, code: p.code as InterviewProblem["code"] })),
  );
}

/**
 * Whether this side may propose an interview in this conversation now: it began with an
 * application this account received (the business's side), the two are connected, and core's
 * application flow takes an interview from where the application stands (sent, seen, interview).
 */
export function interviewOpen(c: Conversation): boolean {
  const app = c.application;
  if (!app || app.role !== "business" || c.hello.status !== "connected" || !c.keys) return false;
  return applicationStep(app.state, { action: "interview", by: "business" }).ok;
}

/** A message id as written in a message: 32 hex characters. */
const SAMPLE_ID = "0".repeat(32);

/**
 * "letter" when the sealed message surely fits one letter (one approval), "maybe_page" when it may
 * go as pages: the largest it can seal to (not deflated) against the letter's 992 bytes, as the
 * composer counts a text message.
 */
export function interviewGoes(postingId: string, input: InterviewInput): "letter" | "maybe_page" {
  const body = { postingId, ...cleanInterview(input) };
  const largest = ENVELOPE_OVERHEAD + 1 + utf8(JSON.stringify({ v: 1, id: SAMPLE_ID, kind: "interview", body })).length;
  return largest <= LETTER_BYTES ? "letter" : "maybe_page";
}

export type InterviewRefusal = "no_conversation" | "not_open" | "bad_input" | "damaged";

/**
 * Sends the interview message in a conversation that began with an application: one sealed
 * message through the messages flow (kept in the outbox first, then handed to Shield). Refused
 * before anything is sealed when the conversation is not kept here (`no_conversation`), does not offer one now (`not_open`) or a field
 * breaks core's rule (`bad_input`); core's own check runs again as the message is made.
 */
export async function sendInterview(deps: Deps, id: LocalId, input: InterviewInput, onStage?: (stage: SendStage) => void): Promise<Delivery | { readonly ok: false; readonly reason: InterviewRefusal }> {
  const book = await loadBook(deps.session);
  if (!book.ok) return { ok: false, reason: "damaged" };
  const conversation = book.book.conversations.get(id);
  if (!conversation) return { ok: false, reason: "no_conversation" };
  if (!interviewOpen(conversation) || !conversation.application) return { ok: false, reason: "not_open" };
  if (interviewProblems(input).length > 0) return { ok: false, reason: "bad_input" };
  const body: MessageBody["interview"] = { postingId: conversation.application.postingId, ...cleanInterview(input) };
  return sendMessage(deps, id, "interview", body, undefined, onStage);
}
