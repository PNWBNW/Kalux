// A line this app writes into a conversation for its own person ("You sent a job offer"), kept
// with the conversation and never sent: core's `note` message, added with `addNote`. Other folders
// write one through `keepAppNote`, inside the vault transaction that records what the line is
// about, so the line and the change are kept together or not at all.

import { type LocalId, addNote, makeMessage, messageIdFrom } from "@kalux/core";
import type { VaultTransaction } from "@kalux/vault";
import { putConversation, readBook, writeBook } from "./book";

/**
 * Adds `text` as a note at the end of the conversation `conversationId`. `random16` is 16 random
 * bytes for the note's id, drawn by the caller outside the transaction (a transaction may run more
 * than once). False, and nothing written, when the book does not read, the conversation is not
 * there, or the note does not fit (a full conversation is not paged out for a note).
 */
export async function keepAppNote(tx: Pick<VaultTransaction, "read" | "write" | "list">, conversationId: LocalId, text: string, random16: Uint8Array, at: number): Promise<boolean> {
  const read = await readBook(tx);
  if (!read.ok) return false;
  const book = read.book;
  const c = book.conversations.get(conversationId);
  if (!c) return false;
  const id = messageIdFrom(random16);
  if (!id.ok) return false;
  const message = makeMessage(id.value, "note", { text });
  if (!message.ok) return false;
  const added = addNote(c, message.value, at);
  if (!added.ok) return false;
  writeBook(tx, book, putConversation(book, added.value, 0, at));
  return true;
}
