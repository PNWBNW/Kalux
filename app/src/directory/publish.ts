// A business's own listings: publishing one, editing it, withdrawing it. Each goes through the
// wallet's one write path, and each is refused before Shield is asked when the chain already says
// the program would refuse it:
//
//   publish   the listing fee setting is not 0; the account already holds the cap of listed
//             listings; the business name is not held by the signing account, or is not a
//             business's; the words do not pass core's checks or do not fit the program's body
//   update    the listing is not this account's, or not listed; the name is no longer held in
//             the listing's field of work; the words do not pass or do not fit
//   withdraw  the listing is not this account's, or not listed
//
// The program checks all of it again on chain; these checks only spare a fee on a write that would
// fail. Nothing here is kept in the vault: a listing is public, and the chain is its record.

import {
  type ChainContext,
  type ListingKey,
  isListingId,
  publishListingInputs,
  readListing,
  readListingOpenCount,
  readListingSettings,
  readNameInfo,
  readOwnerOf,
  updateListingInputs,
  withdrawListingInputs,
} from "@kalux/chain";
import { FIELDS_OF_WORK, type FieldOfWork, type ListingBody, type ListingField, type Problem, validateListing } from "@kalux/core";
import type { WriteRequest } from "@kalux/wallet";
import { listingsLive } from "./directory";
import { packListingText } from "./listing_text";
import { type WriteDeps, type WriteOutcome, sendOne, signerCheck } from "./writes";

export type ListingDraft = { readonly headline: string; readonly area: string; readonly description: string; readonly takingClients: boolean };

export type PublishRefusal = "fee_not_zero" | "over_cap" | "name_not_held" | "not_business" | "no_name" | "too_long" | "bad_text";
export type ChangeRefusal = "not_found" | "not_yours" | "not_listed" | "name_not_held" | "too_long" | "bad_text";

/** What a business may publish now, read from the chain: its field of work (from its name), how many it has listed and the cap. */
export type PublishRoom =
  | { readonly state: "not_live" }
  | { readonly state: "refused"; readonly reason: PublishRefusal | "unreadable" }
  | { readonly state: "open"; readonly field: FieldOfWork; readonly fieldCode: number; readonly listed: number; readonly cap: number };

/** A fresh listing id: 31 random bytes read little-endian, never 0, so always below 2^248. */
export function newListingId(random: (length: number) => Uint8Array): bigint {
  for (;;) {
    const bytes = random(31);
    let n = 0n;
    for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i] as number);
    if (isListingId(n)) return n;
  }
}

/** The problems core finds in the form, by field. The field of work is the name's, never the form's. */
export function draftProblems(draft: ListingDraft, field: FieldOfWork): readonly Problem<ListingField>[] {
  const checked = validateListing({ ...draft, fieldOfWork: field });
  return checked.ok ? [] : checked.problems;
}

/**
 * Whether `account` may publish a listing as `name` now. The field of work is read from the name's
 * entry in the names program: the listings program copies it from there.
 */
export async function publishRoom(chain: ChainContext, name: string | null, account: string | null): Promise<PublishRoom> {
  if (!listingsLive(chain)) return { state: "not_live" };
  if (name === null) return { state: "refused", reason: "no_name" };
  if (account === null) return { state: "refused", reason: "name_not_held" };
  const fresh = { fresh: true } as const;
  const [settings, open, owner, info] = await Promise.all([readListingSettings(chain, fresh), readListingOpenCount(chain, account, fresh), readOwnerOf(chain, name, fresh), readNameInfo(chain, name, fresh)]);
  if (!settings.ok || !open.ok || !owner.ok || !info.ok) {
    const notLive = [settings, open, owner, info].some((r) => !r.ok && r.reason === "not_deployed");
    return notLive ? { state: "not_live" } : { state: "refused", reason: "unreadable" };
  }
  if (owner.value !== account || info.value === null) return { state: "refused", reason: "name_not_held" };
  if (info.value.kind !== "business" || info.value.fieldOfWork === null || info.value.fieldOfWork === "none") return { state: "refused", reason: "not_business" };
  if (!settings.value.publishingAllowed) return { state: "refused", reason: "fee_not_zero" };
  if (open.value >= settings.value.openCap) return { state: "refused", reason: "over_cap" };
  return { state: "open", field: info.value.fieldOfWork, fieldCode: info.value.fieldOfWorkCode, listed: open.value, cap: settings.value.openCap };
}

const request = (call: { program: WriteRequest["program"]; function: string; inputs: readonly string[] }): WriteRequest =>
  // A listing is public and names the account that published it, so a public fee shows nothing more.
  ({ program: call.program, function: call.function, inputs: call.inputs, fee: "public", touches: [] }) as WriteRequest;

async function packed(draft: ListingDraft, field: FieldOfWork): Promise<{ ok: true; bytes: Uint8Array; text: ListingBody } | { ok: false; reason: "bad_text" | "too_long" }> {
  const checked = validateListing({ ...draft, fieldOfWork: field });
  if (!checked.ok) return { ok: false, reason: "bad_text" };
  const text = { headline: checked.value.headline, area: checked.value.area, description: checked.value.description };
  const p = await packListingText(text);
  return p.ok ? { ok: true, bytes: p.bytes, text } : p;
}

export type PublishResult = WriteOutcome<PublishRefusal> & { readonly key?: ListingKey };

/**
 * Publishes a listing as `name`, from the account linked to this one (`linked`). `random` gives the
 * new listing's id. Answers the key once the chain accepted it.
 */
export async function publishListing(deps: WriteDeps, me: { name: string | null; linked: string | null }, draft: ListingDraft, random: (length: number) => Uint8Array): Promise<PublishResult> {
  if (!listingsLive(deps.chain)) return { state: "not_live" };
  const who = signerCheck(deps, me.linked);
  if (who) return { state: "refused", reason: who };
  const room = await publishRoom(deps.chain, me.name, me.linked);
  if (room.state !== "open") return room;
  const words = await packed(draft, room.field);
  if (!words.ok) return { state: "refused", reason: words.reason };
  const id = newListingId(random);
  const call = publishListingInputs(id, me.name as string, draft.takingClients, words.bytes);
  if (!call.ok) return { state: "refused", reason: call.reason === "body_too_long" ? "too_long" : "bad_text" };
  const out = await sendOne<PublishRefusal>(deps, request(call.value));
  return out.state === "done" ? { ...out, key: { poster: me.linked as string, id } } : out;
}

/** Reads the listing again just before a change: it must be this account's and listed. */
async function ownListed(chain: ChainContext, key: ListingKey, linked: string): Promise<ChangeRefusal | "unreadable" | "not_live" | { readonly heldInField: boolean; readonly field: FieldOfWork | null }> {
  if (key.poster !== linked) return "not_yours";
  const read = await readListing(chain, key.poster, key.id, { fresh: true });
  if (!read.ok) return read.reason === "not_deployed" ? "not_live" : "unreadable";
  if (read.value === null) return "not_found";
  if (read.value.stored !== "listed") return "not_listed";
  return { heldInField: read.value.businessName === "held", field: FIELDS_OF_WORK.byCode(read.value.fieldOfWork)?.key ?? null };
}

/** Changes a listing's words and whether the business is taking clients. */
export async function updateListing(deps: WriteDeps, linked: string | null, key: ListingKey, draft: ListingDraft): Promise<WriteOutcome<ChangeRefusal>> {
  if (!listingsLive(deps.chain)) return { state: "not_live" };
  const who = signerCheck(deps, linked);
  if (who) return { state: "refused", reason: who };
  const now = await ownListed(deps.chain, key, linked as string);
  if (now === "not_live") return { state: "not_live" };
  if (typeof now === "string") return { state: "refused", reason: now };
  if (!now.heldInField || now.field === null) return { state: "refused", reason: "name_not_held" };
  const words = await packed(draft, now.field);
  if (!words.ok) return { state: "refused", reason: words.reason };
  const call = updateListingInputs(key.id, draft.takingClients, words.bytes);
  if (!call.ok) return { state: "refused", reason: call.reason === "body_too_long" ? "too_long" : "bad_text" };
  return sendOne<ChangeRefusal>(deps, request(call.value));
}

/** Withdraws a listing. The account need not hold the name any more: an old listing can always be taken down. */
export async function withdrawListing(deps: WriteDeps, linked: string | null, key: ListingKey): Promise<WriteOutcome<ChangeRefusal>> {
  if (!listingsLive(deps.chain)) return { state: "not_live" };
  const who = signerCheck(deps, linked);
  if (who) return { state: "refused", reason: who };
  const now = await ownListed(deps.chain, key, linked as string);
  if (now === "not_live") return { state: "not_live" };
  if (typeof now === "string") return { state: "refused", reason: now };
  const call = withdrawListingInputs(key.id);
  if (!call.ok) return { state: "refused", reason: "not_found" };
  return sendOne<ChangeRefusal>(deps, request(call.value));
}
