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
// fail. A listing is public, and the chain is its record once it lands. Until then a publish is kept
// in the vault (publishing.ts, "listing_sends"): its id and packed body are written, marked
// "asking", before Shield is asked, so Try again sends that same id (after reading the chain for
// it) and never a second listing under a new id. A try that ended with no final answer is kept as
// the last try, with Shield's transaction id when it gave one: Try again looks that transaction up,
// and sends nothing again (`still_pending`) while it may still be on its way, until RESEND_WAIT_MS
// after it, as posts and opportunities do. A new publish is refused while the kept one may still
// land. Edits and withdrawals keep nothing: they name a listing that is already on chain, and
// a second copy of one changes nothing the first did not.

import {
  type ChainContext,
  type ListingKey,
  isListingId,
  isTransactionId,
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
import { toBase64Url } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import type { WriteRequest, WriteResult } from "@kalux/wallet";
import type { HoldLock } from "../locks/hold";
import type { OutboxProblem } from "../messages/outbox";
import { RESEND_WAIT_MS, tryState } from "../post/service";
import type { LastTry } from "../post/sending";
import { listingsLive } from "./directory";
import { packListingText, readListingText } from "./listing_text";
import { type ListingSend, type ListingSends, LISTING_SENDS_COLLECTION, keptBody, keptListingId, mayStillLand, parseListingSends } from "./publishing";
import { type WriteDeps, type WriteOutcome, outcomeOf, sendOne, signerCheck } from "./writes";

export { RESEND_WAIT_MS };

export type ListingDraft = { readonly headline: string; readonly area: string; readonly description: string; readonly takingClients: boolean };

export type PublishRefusal =
  | "fee_not_zero"
  | "over_cap"
  | "name_not_held"
  | "not_business"
  | "no_name"
  | "too_long"
  | "bad_text"
  /** A listing kept from an earlier publish may still land: Try again or wait for it, never a second one. */
  | "publish_pending"
  /** Another tab is sending or giving up the kept listing now. */
  | "in_progress"
  /** An earlier try may still be on its way to a block: nothing is sent again until RESEND_WAIT_MS after it. */
  | "still_pending"
  /** Nothing is kept to send again. */
  | "nothing_kept"
  /** The kept listing was kept for another Shield account. */
  | "kept_for_other"
  /** The vault could not be read or written, so nothing was asked of Shield. */
  | "vault";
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

/** What publishing needs beside the write path: the open account's vault, a clock and, in a page, the lock across tabs. */
export type PublishDeps = WriteDeps & {
  readonly session: Pick<VaultSession, "transaction">;
  readonly now: () => number;
  /** Keeps two tabs from sending or giving up the kept listing at once (`../locks/hold.ts`). */
  readonly lock?: HoldLock;
};

/** The lock every publish, Try again and Give up holds: there is one kept listing at a time. */
export const PUBLISH_LOCK = "kalux-listing-publish";

type Kept = { readonly ok: true; readonly sends: ListingSends } | { readonly ok: false };

async function readSends(tx: Pick<VaultTransaction, "read">): Promise<Kept> {
  const sends = parseListingSends(await tx.read(LISTING_SENDS_COLLECTION));
  return sends === null ? { ok: false } : { ok: true, sends };
}

/** One vault transaction: read the kept entry, decide, write. Never rejects: a vault that cannot be read or written answers null. */
async function change<T>(session: PublishDeps["session"], fn: (entry: ListingSend | null) => { readonly entry: ListingSend | null; readonly value: T } | { readonly refused: PublishRefusal }): Promise<{ ok: true; value: T } | { ok: false; reason: PublishRefusal }> {
  try {
    return await session.transaction(async (tx) => {
      const read = await readSends(tx);
      if (!read.ok) return { ok: false as const, reason: "vault" as const };
      const out = fn(read.sends.entry);
      if ("refused" in out) return { ok: false as const, reason: out.refused };
      if (out.entry !== read.sends.entry) tx.write(LISTING_SENDS_COLLECTION, { v: 1, entry: out.entry } satisfies ListingSends);
      return { ok: true as const, value: out.value };
    });
  } catch {
    return { ok: false, reason: "vault" };
  }
}

async function held<T>(deps: Pick<PublishDeps, "lock">, run: () => Promise<T>): Promise<T | { readonly state: "refused"; readonly reason: "in_progress" }> {
  if (!deps.lock) return run();
  const h = await deps.lock(PUBLISH_LOCK, run);
  return h.held ? h.value : { state: "refused", reason: "in_progress" };
}

const sameTry = (a: LastTry | null, b: LastTry | null): boolean => (a === null ? b === null : b !== null && a.at === b.at && a.transactionId === b.transactionId);
const same = (a: ListingSend, b: ListingSend): boolean => a.id === b.id && a.status === b.status && a.mayHaveLanded === b.mayHaveLanded && a.at === b.at && sameTry(a.lastTry, b.lastTry);

/** How a try ended, for the kept entry. */
function endOf(out: WriteOutcome<string>): { problem: OutboxProblem; detail: string | null; maybe: boolean } {
  switch (out.state) {
    case "unknown":
      return { problem: "uncertain", detail: out.detail.slice(0, 40), maybe: true };
    case "declined":
      return { problem: out.detail === "declined" ? "declined" : "not_allowed", detail: out.detail, maybe: false };
    case "failed":
      return { problem: out.detail === "rejected" ? "rejected" : "wallet_failed", detail: out.detail.slice(0, 40), maybe: false };
    default:
      // Refused before Shield was asked, or the program not live: nothing was sent.
      return { problem: "refused", detail: out.state === "refused" ? out.reason : "not_live", maybe: false };
  }
}

/**
 * Records how a try ended: a listing on chain needs no entry; any other end keeps it, with why. A try
 * with no final answer becomes the last try, with the transaction id Shield gave (`txId`); a try that
 * surely sent nothing or surely ended leaves the earlier last try as it was, since that one may still
 * be on its way.
 */
async function record(deps: PublishDeps, sent: ListingSend, out: WriteOutcome<string>, txId: string | null): Promise<void> {
  await change(deps.session, (now) => {
    if (now === null || now.id !== sent.id) return { entry: now, value: null };
    if (out.state === "done") return { entry: null, value: null };
    const end = endOf(out);
    const detail = end.detail !== null && /^[a-z_]{1,40}$/.test(end.detail) ? end.detail : null;
    const lastTry = end.maybe ? { at: deps.now(), transactionId: txId } : now.lastTry;
    return { entry: { ...now, status: "failed", problem: end.problem, detail, mayHaveLanded: now.mayHaveLanded || end.maybe, lastTry }, value: null };
  });
}

/** Sends the kept entry's call, already marked "asking", and records how it ended. */
async function sendKept(deps: PublishDeps, entry: ListingSend, call: { program: WriteRequest["program"]; function: string; inputs: readonly string[] }): Promise<PublishResult> {
  let result: WriteResult | null = null;
  try {
    result = await deps.send(request(call));
  } catch {
    // no answer at all: it may still land
  }
  const out: WriteOutcome<PublishRefusal> = result === null ? { state: "unknown", detail: "unexpected" } : outcomeOf<PublishRefusal>(result);
  // The transaction id, when Shield gave one, so Try again can look it up before signing again.
  const txId = result !== null && result.outcome === "unknown" && isTransactionId(result.transactionId) ? result.transactionId : null;
  // If the vault cannot record it (the account was locked while Shield asked), the entry stays
  // "asking" and is read from the chain the next time the page opens.
  await record(deps, entry, out, txId);
  const key = { poster: entry.poster, id: keptListingId(entry.id) as bigint };
  return out.state === "done" ? { ...out, key } : out;
}

/**
 * Publishes a listing as `name`, from the account linked to this one (`linked`). `random` gives the
 * new listing's id. The id and the packed body are kept in the vault, marked "asking", before
 * Shield is asked. Refused while a listing kept earlier may still land. Answers the key once the
 * chain accepted it.
 */
export async function publishListing(deps: PublishDeps, me: { name: string | null; linked: string | null }, draft: ListingDraft, random: (length: number) => Uint8Array): Promise<PublishResult> {
  return held(deps, () => publishHeld(deps, me, draft, random));
}

async function publishHeld(deps: PublishDeps, me: { name: string | null; linked: string | null }, draft: ListingDraft, random: (length: number) => Uint8Array): Promise<PublishResult> {
  if (!listingsLive(deps.chain)) return { state: "not_live" };
  const who = signerCheck(deps, me.linked);
  if (who) return { state: "refused", reason: who };
  const before = await loadKeptEntry(deps.session);
  if (!before.ok) return { state: "refused", reason: "vault" };
  if (before.entry !== null && mayStillLand(before.entry)) return { state: "refused", reason: "publish_pending" };
  const room = await publishRoom(deps.chain, me.name, me.linked);
  if (room.state !== "open") return room;
  const words = await packed(draft, room.field);
  if (!words.ok) return { state: "refused", reason: words.reason };
  const id = newListingId(random);
  const call = publishListingInputs(id, me.name as string, draft.takingClients, words.bytes);
  if (!call.ok) return { state: "refused", reason: call.reason === "body_too_long" ? "too_long" : "bad_text" };
  const entry: ListingSend = {
    id: id.toString(),
    poster: me.linked as string,
    business: me.name as ListingSend["business"],
    takingClients: draft.takingClients,
    body: toBase64Url(words.bytes),
    status: "asking",
    problem: null,
    detail: null,
    mayHaveLanded: false,
    lastTry: null,
    at: deps.now(),
  };
  // Kept before Shield is asked. An entry that surely never reached the chain is replaced; one that
  // may still land (kept by another tab since the read above) refuses this publish.
  const kept = await change(deps.session, (now) => (now !== null && mayStillLand(now) ? { refused: "publish_pending" } : { entry, value: null }));
  if (!kept.ok) return { state: "refused", reason: kept.reason };
  return sendKept(deps, entry, call.value);
}

/** The kept entry, read once. */
export async function loadKeptEntry(session: PublishDeps["session"]): Promise<{ ok: true; entry: ListingSend | null } | { ok: false }> {
  try {
    const read = await session.transaction((tx) => readSends(tx));
    return read.ok ? { ok: true, entry: read.sends.entry } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** The kept listing as the page shows it. */
export type KeptPublish = {
  readonly key: ListingKey;
  readonly business: string;
  readonly takingClients: boolean;
  /** Its words, read back from the kept body; null when they do not read. */
  readonly text: ListingBody | null;
  readonly status: ListingSend["status"];
  readonly problem: OutboxProblem | null;
  readonly detail: string | null;
  /** Whether it may be on chain or still get there: Give up is refused, and so is a new publish. */
  readonly mayLand: boolean;
};

export type KeptRead =
  | { readonly ok: true; readonly kept: KeptPublish | null; readonly landed?: ListingKey }
  | { readonly ok: false; readonly reason: "vault" | "damaged" };

/**
 * The kept listing, after reading the chain for it when it may have landed: one the chain holds is
 * finished (the entry is dropped, `landed` names it) and nothing more is sent. A chain that cannot be
 * read leaves the entry as it is.
 */
export async function loadPublishing(deps: Pick<PublishDeps, "session" | "chain">): Promise<KeptRead> {
  const read = await loadKeptEntry(deps.session);
  if (!read.ok) return { ok: false, reason: "vault" };
  const entry = read.entry;
  if (entry === null) return { ok: true, kept: null };
  const id = keptListingId(entry.id);
  const body = keptBody(entry.body);
  if (id === null || body === null) return { ok: false, reason: "damaged" };
  const key = { poster: entry.poster, id };
  if (mayStillLand(entry) && listingsLive(deps.chain)) {
    const there = await readListing(deps.chain, entry.poster, id, { fresh: true });
    if (there.ok && there.value !== null) {
      const done = await change(deps.session, (now) => (now !== null && now.id === entry.id ? { entry: null, value: null } : { entry: now, value: null }));
      if (done.ok) return { ok: true, kept: null, landed: key };
    }
  }
  const text = await readListingText(body);
  return {
    ok: true,
    kept: { key, business: entry.business, takingClients: entry.takingClients, text: text.ok ? text.text : null, status: entry.status, problem: entry.problem, detail: entry.detail, mayLand: mayStillLand(entry) },
  };
}

/**
 * Sends the kept listing again: the same id, name, taking-clients and body. The chain is read first:
 * a listing already there under that id is finished (`done`) and nothing is signed. Then the same
 * checks as a new publish (fee setting, the name, the cap) refuse before Shield is asked.
 */
export async function retryPublish(deps: PublishDeps, linked: string | null): Promise<PublishResult> {
  return held(deps, () => retryHeld(deps, linked));
}

async function retryHeld(deps: PublishDeps, linked: string | null): Promise<PublishResult> {
  if (!listingsLive(deps.chain)) return { state: "not_live" };
  const before = await loadKeptEntry(deps.session);
  if (!before.ok) return { state: "refused", reason: "vault" };
  const was = before.entry;
  if (was === null) return { state: "refused", reason: "nothing_kept" };
  if (linked === null || was.poster !== linked) return { state: "refused", reason: linked === null ? "no_wallet" : "kept_for_other" };
  const who = signerCheck(deps, linked);
  if (who) return { state: "refused", reason: who };
  const id = keptListingId(was.id);
  const body = keptBody(was.body);
  if (id === null || body === null) return { state: "refused", reason: "vault" };
  const key = { poster: was.poster, id };
  const there = await readListing(deps.chain, was.poster, id, { fresh: true });
  if (!there.ok) return there.reason === "not_deployed" ? { state: "not_live" } : { state: "refused", reason: "unreadable" };
  // Not on chain yet. A try that may still be on its way is looked up by its transaction id when
  // Shield gave one: accepted, it is finished; while it may still reach a block, nothing is signed.
  let accepted = there.value !== null;
  if (!accepted && mayStillLand(was)) {
    const way = await earlierTries(deps, was);
    if (way === null) return { state: "refused", reason: "unreadable" };
    if (way === "on_its_way") return { state: "refused", reason: "still_pending" };
    accepted = way === "accepted";
  }
  if (accepted) {
    await change(deps.session, (now) => (now !== null && now.id === was.id ? { entry: null, value: null } : { entry: now, value: null }));
    return { state: "done", key };
  }
  const room = await publishRoom(deps.chain, was.business, linked);
  if (room.state !== "open") return room;
  const call = publishListingInputs(id, was.business, was.takingClients, body);
  if (!call.ok) return { state: "refused", reason: "vault" };
  const ready = await change<ListingSend>(deps.session, (now) => {
    if (now === null || now.id !== was.id) return { refused: "nothing_kept" };
    // Another tab marked it "asking", or ended a try, after this one read it: that tab is sending it.
    if (!same(now, was)) return { refused: "in_progress" };
    // An entry left "asking" was handed to Shield and its answer lost: it may still land.
    const asking: ListingSend = { ...now, status: "asking", problem: null, detail: null, mayHaveLanded: mayStillLand(now), at: deps.now() };
    return { entry: asking, value: asking };
  });
  if (!ready.ok) return { state: "refused", reason: ready.reason };
  return sendKept(deps, ready.value, call.value);
}

/**
 * The tries of a kept entry that may still be on their way: its last try with no final answer, and
 * a try marked "asking" whose end was never recorded (or, for an entry kept before the last try was,
 * one that may have landed), counted from when the entry was marked.
 */
function triesOf(e: ListingSend): readonly LastTry[] {
  const tries: LastTry[] = e.lastTry ? [e.lastTry] : [];
  if (e.status === "asking" || (e.mayHaveLanded && e.lastTry === null)) tries.push({ at: e.at, transactionId: null });
  return tries;
}

/**
 * Where the earlier tries stand: "accepted" when the explorer shows one accepted; "on_its_way" when
 * one may still reach a block (not in a block, and less than RESEND_WAIT_MS since it); "over"
 * otherwise. Null when the explorer could not be read.
 */
async function earlierTries(deps: Pick<PublishDeps, "chain" | "now">, e: ListingSend): Promise<"accepted" | "on_its_way" | "over" | null> {
  let onItsWay = false;
  for (const t of triesOf(e)) {
    const state = await tryState(deps, t);
    if (state === null) return null;
    if (state === "accepted") return "accepted";
    if (state === "on_its_way") onItsWay = true;
  }
  return onItsWay ? "on_its_way" : "over";
}

export type GiveUpResult =
  | { readonly ok: true; readonly landed?: ListingKey }
  | { readonly ok: false; readonly reason: "may_still_land" | "in_progress" | "unreadable" | "vault" };

/**
 * Forgets the kept listing when it surely never reached the chain. One that may have landed is read
 * from the chain first: there, it is finished (`landed`; withdraw it from the list if it is not
 * wanted); not there, it is kept and Give up is refused, since `publish` names no last block it may
 * land in and so nothing can show it never will. Try again sends the same listing, which lands at
 * most once.
 */
export async function giveUpPublish(deps: Pick<PublishDeps, "session" | "chain" | "lock">): Promise<GiveUpResult> {
  const out = await held(deps, () => giveUpHeld(deps));
  return "state" in out ? { ok: false, reason: "in_progress" } : out;
}

async function giveUpHeld(deps: Pick<PublishDeps, "session" | "chain">): Promise<GiveUpResult> {
  const before = await loadKeptEntry(deps.session);
  if (!before.ok) return { ok: false, reason: "vault" };
  const was = before.entry;
  if (was === null) return { ok: true };
  let landed: ListingKey | undefined;
  if (mayStillLand(was)) {
    const id = keptListingId(was.id);
    if (id === null || !listingsLive(deps.chain)) return { ok: false, reason: "may_still_land" };
    const there = await readListing(deps.chain, was.poster, id, { fresh: true });
    if (!there.ok) return { ok: false, reason: "unreadable" };
    if (there.value === null) return { ok: false, reason: "may_still_land" };
    landed = { poster: was.poster, id };
  }
  const done = await change(deps.session, (now) => {
    if (now === null) return { entry: null, value: null };
    if (!same(now, was)) return { refused: "in_progress" };
    return { entry: null, value: null };
  });
  if (!done.ok) return { ok: false, reason: done.reason === "in_progress" ? "in_progress" : "vault" };
  return landed ? { ok: true, landed } : { ok: true };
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
