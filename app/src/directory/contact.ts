// "Contact" on a listing: starts a conversation with the business through the messages slice's own
// `startConversation` (app/src/messages/service.ts), which looks the name up in the names program
// and keeps the conversation in this account's vault. Nothing is sent here: the conversation opens
// on its hello step, and the person says hello there, through the same flow as any conversation.

import type { Deps, StartRefusal } from "../messages/service";
import { startConversation } from "../messages/service";

export type ContactOutcome =
  | { readonly ok: true; readonly id: string; readonly existing: boolean }
  | { readonly ok: false; readonly reason: StartRefusal | "logged_out" | "unexpected" };

/** Starts (or finds) the conversation with the business that holds `name`. Never rejects. */
export async function contactBusiness(deps: Deps | null, name: string): Promise<ContactOutcome> {
  if (deps === null) return { ok: false, reason: "logged_out" };
  try {
    const out = await startConversation(deps, name);
    if (out.ok) return { ok: true, id: out.id, existing: out.existing };
    const known: readonly string[] = ["bad_name", "own_name", "reserved", "not_found", "unreadable", "full"];
    return { ok: false, reason: known.includes(out.reason) ? (out.reason as StartRefusal) : "unexpected" };
  } catch {
    return { ok: false, reason: "unexpected" };
  }
}
