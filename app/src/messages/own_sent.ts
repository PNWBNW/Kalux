// Recording a message this side sent, by its kind. A `credential` carries the seed of the
// credential it opens; core's `recordCredentialSent` keeps a note under the same message id in
// its place, so the seed never reaches the conversation's collection or its pages. Every other
// kind is recorded as it is, with core's `recordSent`. Both the outbox (a send that landed) and
// the reading of this side's own slots (a copy sent from another device) record through here.

import { type Conversation, type Message, type Result, type SendRefusal, recordCredentialSent, recordSent } from "@kalux/core";

/** Records a sent message in its conversation: a `credential` as a note, anything else as itself. */
export function recordOwnSent(conversation: Conversation, message: unknown, counter: number, at: number): Result<Conversation, SendRefusal | "not_a_credential"> {
  const kind = typeof message === "object" && message !== null ? (message as Partial<Message>).kind : undefined;
  return kind === "credential" ? recordCredentialSent(conversation, message, counter, at) : recordSent(conversation, message, counter, at);
}
