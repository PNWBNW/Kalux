// The export of an accepted offer's terms, for the partner app (docs/architecture/HANDOFF.md, part
// 7). The hand-off record holds only the hash of the terms; the words are in this account's vault
// and in the sealed conversation, which a partner app cannot and must not read. The export carries
// the words in a small file sealed with crypto's handoff_export.ts, under the hand-off value of the
// record and a code drawn for this export alone.
//
// Who can export: a side whose account holds a hand-off record for the job. The business always
// does (`JobAccepted`). The acceptor does when the onward account is this account (`Accepted`);
// when it named another account, the words reach that side in the partner app, from the business.
// Nothing is exported for an offer that names no partner app (partner 0).
//
// Each export reads this account's records through Shield first (Shield asks before it shows
// them, as for any read; nothing is signed), takes the hand-off value from the record itself, and seals
// only words that read strictly (core's decodeTerms), carry the record's kind at offset 1 and hash
// to the record's terms (core's termsHash): the checks 6 and 7 the partner app will make, made
// here first so a file that would be refused is never made. The words come from the job kept in
// the vault, or, for an acceptor whose job was kept from its ticket alone, from the other side's
// `offer` messages in the conversation.
//
// Two JobAccepted records with one offer id are the same offer accepted twice (part 11). Then
// nothing is sealed until the caller names which hand-off to export (`accepted_twice` lists them),
// so the page can say so before it exports; the export it then makes says so too (`twice`).
//
// Nothing here writes to the vault. The file and the code are returned and kept nowhere: the page
// shows the code once and forgets both when it closes. Exporting again draws a new code, salt and
// nonce (crypto's sealHandoffExport).

import { decodeAcceptedRecord, decodeJobAcceptedRecord, decodeReviewTicketRecord } from "@kalux/chain";
import { type LocalId, type Message, NO_PARTNER, decodeTerms, offerTerms, termsHash } from "@kalux/core";
import { fromBase64Url, handoffExportText, sealHandoffExport } from "@kalux/crypto";
import { loadBook } from "../messages/service";
import { type OffersDeps, loadStore, offersOpen } from "./service";

/** The job to export: the business's offer by its local reference, or the acceptor's job by its job id. */
export type ExportTarget = { readonly side: "business"; readonly ref: LocalId } | { readonly side: "acceptor"; readonly job: string };

/** One hand-off record of the job: its value (decimal text) and, on the business's side, the account the acceptor named for it. */
export type HeldHandoff = { readonly handoff: string; readonly onward: string | null };

/** Why nothing was exported. */
export type ExportRefusal =
  /** The reviews program is not in this network's table. */
  | "not_live"
  /** What this account keeps did not read. */
  | "damaged"
  /** Shield did not show the records. */
  | "records_unreadable"
  /** No such offer or job is kept here. */
  | "no_job"
  /** The business's offer is not accepted: no JobAccepted read yet. */
  | "not_accepted"
  /** The offer names no partner app (partner 0): there is no hand-off to take anywhere. */
  | "no_partner"
  /** The acceptor named another account for the hand-off: that account holds it, not this one. */
  | "other_onward"
  /** This account holds no hand-off record for the job (or none with the value named). */
  | "no_record"
  /** No words kept here read strictly, carry the record's kind and hash to its terms. */
  | "no_words";

/** An export made: the file, its text form and the code, to show once and keep nowhere. */
export type MadeExport = {
  readonly ok: true;
  readonly file: Uint8Array;
  readonly text: string;
  /** Canonical: crypto's showHandoffCode groups it for the page. */
  readonly code: string;
  /** The partner id the record names. */
  readonly partner: number;
  /** The account holds two or more hand-off records for this offer: it was accepted twice. */
  readonly twice: boolean;
};

export type ExportDone =
  | MadeExport
  /** Two or more hand-off records with one offer id: nothing is sealed until one is named. */
  | { readonly ok: false; readonly reason: "accepted_twice"; readonly choices: readonly HeldHandoff[] }
  | { readonly ok: false; readonly reason: ExportRefusal };

export type ExportDeps = Pick<OffersDeps, "session" | "port" | "me" | "chain">;

/** A hand-off record as both sides use it here: the value, the terms hash, the kind and the partner. */
type Held = HeldHandoff & { readonly terms: bigint; readonly kind: number; readonly partner: number };

/** Words that read strictly, carry `kind` at offset 1 and hash to `terms`: checks 6 and 7 of part 7. */
function wordsFit(bytes: Uint8Array | null, held: Pick<Held, "terms" | "kind">): bytes is Uint8Array {
  if (bytes === null || bytes[1] !== held.kind) return false;
  const read = decodeTerms(bytes);
  return read.ok && read.value.kind === held.kind && termsHash(bytes) === held.terms;
}

/** Seals the words for one hand-off record. */
async function seal(held: Held, words: Uint8Array, twice: boolean): Promise<MadeExport> {
  const { file, code } = await sealHandoffExport(BigInt(held.handoff), new Uint8Array(words));
  return { ok: true, file, text: handoffExportText(file), code, partner: held.partner, twice };
}

/** One record among those held: the one named, or the only one; otherwise the list to choose from. */
function pick(held: readonly Held[], chosen: string | undefined): Held | ExportDone {
  if (held.length === 0) return { ok: false, reason: "no_record" };
  if (chosen === undefined) return held.length === 1 ? (held[0] as Held) : { ok: false, reason: "accepted_twice", choices: held.map(({ handoff, onward }) => ({ handoff, onward })) };
  return held.find((h) => h.handoff === chosen) ?? { ok: false, reason: "no_record" };
}

const isHeld = (v: Held | ExportDone): v is Held => "handoff" in v;

/**
 * Makes the export of one accepted job's terms, for the partner app its record names. `chosen` is
 * the hand-off value to export when the account holds two or more for the offer (the choices
 * `accepted_twice` gave). Never writes to the vault; nothing is signed.
 */
export async function exportHandoff(deps: ExportDeps, target: ExportTarget, chosen?: string): Promise<ExportDone> {
  if (!offersOpen(deps.chain)) return { ok: false, reason: "not_live" };
  const store = await loadStore(deps.session);
  if (!store) return { ok: false, reason: "damaged" };
  const me = deps.me.address;

  if (target.side === "business") {
    const o = store.jobs.offered.find((x) => x.ref === target.ref);
    if (!o) return { ok: false, reason: "no_job" };
    if (!o.accepted || o.offerId === null) return { ok: false, reason: "not_accepted" };
    if (o.partner === NO_PARTNER) return { ok: false, reason: "no_partner" };
    const read = await deps.port.records();
    if (!read.ok) return { ok: false, reason: "records_unreadable" };
    const held: Held[] = [];
    for (const raw of read.records) {
      const a = decodeJobAcceptedRecord(raw);
      if (!a.ok || a.value.owner !== me || a.value.offerId.toString() !== o.offerId) continue;
      const handoff = a.value.handoff.toString();
      if (!held.some((h) => h.handoff === handoff)) held.push({ handoff, onward: a.value.onward, terms: a.value.terms, kind: a.value.kind, partner: a.value.partner });
    }
    const one = pick(held, chosen);
    if (!isHeld(one)) return one;
    if (one.partner === NO_PARTNER) return { ok: false, reason: "no_partner" };
    const words = fromBase64Url(o.terms);
    if (!wordsFit(words, one)) return { ok: false, reason: "no_words" };
    return seal(one, words, held.length > 1);
  }

  const r = store.jobs.received.find((x) => x.job === target.job);
  if (!r) return { ok: false, reason: "no_job" };
  if (r.partner === NO_PARTNER) return { ok: false, reason: "no_partner" };
  if (r.onward !== null && r.onward !== me) return { ok: false, reason: "other_onward" };
  const read = await deps.port.records();
  if (!read.ok) return { ok: false, reason: "records_unreadable" };
  // The offer id of this job, from its ticket: an Accepted record carries no job id.
  let offerId: bigint | null = null;
  for (const raw of read.records) {
    const t = decodeReviewTicketRecord(raw);
    if (t.ok && t.value.owner === me && t.value.job.toString() === r.job) offerId = t.value.offerId;
  }
  const held: Held[] = [];
  for (const raw of read.records) {
    const a = decodeAcceptedRecord(raw);
    if (!a.ok || a.value.owner !== me || a.value.business !== r.business) continue;
    const handoff = a.value.handoff.toString();
    const ours = r.handoff !== null ? handoff === r.handoff : offerId !== null && a.value.offerId === offerId;
    if (ours && !held.some((h) => h.handoff === handoff)) held.push({ handoff, onward: null, terms: a.value.terms, kind: a.value.kind, partner: a.value.partner });
  }
  const one = pick(held, chosen);
  if (!isHeld(one)) return one;
  if (one.partner === NO_PARTNER) return { ok: false, reason: "no_partner" };
  let words: Uint8Array | null = r.terms === null ? null : fromBase64Url(r.terms);
  if (!wordsFit(words, one)) {
    // A job kept from its ticket alone has no words kept: the other side's `offer` messages in the conversation carry them.
    words = null;
    const book = await loadBook(deps.session);
    if (!book.ok) return { ok: false, reason: "damaged" };
    for (const m of book.book.conversations.get(r.conversationId)?.messages ?? []) {
      if (m.mine || m.message.kind !== "offer") continue;
      const t = offerTerms(m.message as Message<"offer">);
      if (t.ok && wordsFit(t.value.bytes, one)) {
        words = t.value.bytes;
        break;
      }
    }
    if (words === null) return { ok: false, reason: "no_words" };
  }
  return seal(one, words, held.length > 1);
}

/**
 * Whether the page offers an export for one of the business's offers: only once accepted (its
 * JobAccepted read) and when it names a partner app.
 */
export function businessCanExport(o: { readonly accepted: boolean; readonly offerId: string | null; readonly partner: number }): "export" | "no_partner" | "not_accepted" {
  if (!o.accepted || o.offerId === null) return "not_accepted";
  return o.partner === NO_PARTNER ? "no_partner" : "export";
}

/**
 * Whether the page offers an export for a job this account accepted: not when the offer named no
 * partner app, nor when the acceptor named another account (the words then reach that account in
 * the partner app, from the business). A job kept from its ticket alone knows neither, and is
 * offered: the export reads the records and says what it finds.
 */
export function acceptorCanExport(r: { readonly partner: number | null; readonly onward: string | null }, me: string): "export" | "no_partner" | "other_onward" {
  if (r.partner === NO_PARTNER) return "no_partner";
  if (r.onward !== null && r.onward !== me) return "other_onward";
  return "export";
}
