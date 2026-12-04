// The card each account gets: issuing it once the account's name is registered, showing or hiding
// it, and what a profile shows of it.
//
// The cards program keeps one public entry per name key: the account that issued it, the height it
// was issued at and whether its holder shows it. Nothing counts anything an account does (rule
// K-03, PLAN.md decision 7), so a card shows only the name, the kind of account (business or
// person, from the names program) and since when. "Since when" is a block height turned into a
// date by counting back from the chain's height now at about 3 seconds a block, so it is always
// said with "about".
//
// Issuing and switching are public and permanent: the transaction stays in the chain's history,
// and hiding asks every honest app not to draw the card, it erases nothing. The pages say so
// before anything is signed.

import {
  BLOCKS_PER_DAY,
  CARDS_PROGRAM,
  type ChainCard,
  type ChainContext,
  issueCardInputs,
  programTable,
  readCard,
  readNameInfo,
  readOwnerOf,
  setCardShownInputs,
} from "@kalux/chain";
import type { AccountKind } from "@kalux/core";
import type { WriteRequest } from "@kalux/wallet";
import { type Failure, type Outcome, failureOf } from "./directory";
import { type WriteDeps, type WriteOutcome, sendOne, signerCheck } from "./writes";

/** Whether the cards program is in the program table this context reads by. */
export function cardsLive(context: ChainContext): boolean {
  const table = context.table ?? programTable(context.explorer.network);
  return table[CARDS_PROGRAM].present;
}

/** Milliseconds a block is taken to last: a day is 28,800 blocks. */
export const MS_PER_BLOCK = 86_400_000 / BLOCKS_PER_DAY;

/**
 * About when a height was reached: the time now, less the blocks since at about 3 seconds each.
 * An estimate, never a timestamp the chain gave.
 */
export function estimateDate(height: number, latestHeight: number, nowMs: number): Date {
  const blocks = Math.max(0, latestHeight - height);
  return new Date(nowMs - blocks * MS_PER_BLOCK);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "about December 2026": a month is as close as an estimate from block heights should claim. */
export function aboutMonth(date: Date): string {
  return `about ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** What a card shows, and nothing more. */
export type CardFaceData = {
  readonly name: string;
  readonly kind: AccountKind;
  readonly issuedAt: number;
  /** "about December 2026". */
  readonly since: string;
};

export function faceOf(name: string, kind: AccountKind, card: Pick<ChainCard, "issuedAt">, latestHeight: number, nowMs: number): CardFaceData {
  return { name, kind, issuedAt: card.issuedAt, since: aboutMonth(estimateDate(card.issuedAt, latestHeight, nowMs)) };
}

/** A card as a profile shows it. Only `shown` draws anything. */
export type ProfileCard =
  /** Nobody holds the name. */
  | { readonly state: "no_name" }
  /** The name's holder has not issued a card. */
  | { readonly state: "none" }
  /** The card under the name was issued by an earlier holder of the name: not drawn. */
  | { readonly state: "earlier_holder" }
  /** Whether its holder still holds the name could not be read: not drawn. */
  | { readonly state: "unchecked" }
  /** Its holder hides it: not drawn. */
  | { readonly state: "hidden" }
  | { readonly state: "shown"; readonly face: CardFaceData };

/** The card under `name`, read from the chain, as a profile shows it. */
export async function readProfileCard(chain: ChainContext, name: string, nowMs: number, signal?: AbortSignal): Promise<Outcome<ProfileCard>> {
  if (!cardsLive(chain)) return { kind: "not_live" };
  const options = signal ? { signal } : {};
  const [card, owner, info, height] = await Promise.all([readCard(chain, name, options), readOwnerOf(chain, name, options), readNameInfo(chain, name, options), chain.explorer.latestHeight(options)]);
  if (signal?.aborted) return { kind: "aborted" };
  if (!owner.ok) return failureOf(owner);
  if (owner.value === null) return { kind: "ok", value: { state: "no_name" } };
  if (!card.ok) return failureOf(card);
  if (card.value === null) return { kind: "ok", value: { state: "none" } };
  if (card.value.holderName === "not_held" || card.value.holder !== owner.value) return { kind: "ok", value: { state: "earlier_holder" } };
  if (card.value.holderName === "unchecked") return { kind: "ok", value: { state: "unchecked" } };
  if (!card.value.shown) return { kind: "ok", value: { state: "hidden" } };
  if (!info.ok) return failureOf(info);
  if (!height.ok) return failureOf(height);
  if (info.value === null) return { kind: "ok", value: { state: "no_name" } };
  return { kind: "ok", value: { state: "shown", face: faceOf(name, info.value.kind, card.value, height.value, nowMs) } };
}

/** This account's own card, as its card page shows it. */
export type OwnCard =
  /** The account has no registered name kept in its vault, or its linked account does not hold it. */
  | { readonly state: "no_name" }
  /** No card of this account's under its name (none, or one an earlier holder left, which issuing replaces). */
  | { readonly state: "none"; readonly earlier: boolean }
  | { readonly state: "issued"; readonly shown: boolean; readonly face: CardFaceData };

/** This account's card, read from the chain: `name` from its vault, `linked` its Shield account. */
export async function readOwnCard(chain: ChainContext, name: string | null, linked: string | null, nowMs: number, signal?: AbortSignal): Promise<Outcome<OwnCard>> {
  if (!cardsLive(chain)) return { kind: "not_live" };
  if (name === null || linked === null) return { kind: "ok", value: { state: "no_name" } };
  const options = signal ? { signal, fresh: true } : { fresh: true };
  const [card, owner, info, height] = await Promise.all([readCard(chain, name, options), readOwnerOf(chain, name, options), readNameInfo(chain, name, options), chain.explorer.latestHeight(options)]);
  if (signal?.aborted) return { kind: "aborted" };
  for (const r of [owner, card, info, height]) if (!r.ok) return failureOf(r);
  if (!owner.ok || !card.ok || !info.ok || !height.ok) return { kind: "failed", failure: { reason: "unexpected" } };
  if (owner.value !== linked || info.value === null) return { kind: "ok", value: { state: "no_name" } };
  if (card.value === null || card.value.holder !== linked) return { kind: "ok", value: { state: "none", earlier: card.value !== null } };
  return { kind: "ok", value: { state: "issued", shown: card.value.shown, face: faceOf(name, info.value.kind, card.value, height.value, nowMs) } };
}

export type CardRefusal = "no_name" | "already_issued" | "no_card" | "already_so";

// A card names its holder in public, so a public fee shows nothing more.
const request = (call: { program: WriteRequest["program"]; function: string; inputs: readonly string[] }): WriteRequest =>
  ({ program: call.program, function: call.function, inputs: call.inputs, fee: "public", touches: [] }) as WriteRequest;

async function current(deps: WriteDeps, name: string | null, linked: string | null): Promise<Outcome<OwnCard>> {
  return readOwnCard(deps.chain, name, linked, 0);
}

function refusedByRead(read: Exclude<Outcome<OwnCard>, { kind: "ok" }>): WriteOutcome<CardRefusal> {
  return read.kind === "not_live" ? { state: "not_live" } : { state: "refused", reason: "unreadable" };
}

/** Issues this account's card for the name it holds, shown or hidden from the start. */
export async function issueCard(deps: WriteDeps, me: { name: string | null; linked: string | null }, shown: boolean): Promise<WriteOutcome<CardRefusal>> {
  if (!cardsLive(deps.chain)) return { state: "not_live" };
  const who = signerCheck(deps, me.linked);
  if (who) return { state: "refused", reason: who };
  const now = await current(deps, me.name, me.linked);
  if (now.kind !== "ok") return refusedByRead(now);
  if (now.value.state === "no_name") return { state: "refused", reason: "no_name" };
  if (now.value.state === "issued") return { state: "refused", reason: "already_issued" };
  const call = issueCardInputs(shown);
  if (!call.ok) return { state: "failed", detail: call.reason };
  return sendOne<CardRefusal>(deps, request(call.value));
}

/** Shows or hides this account's card. */
export async function setCardShown(deps: WriteDeps, me: { name: string | null; linked: string | null }, shown: boolean): Promise<WriteOutcome<CardRefusal>> {
  if (!cardsLive(deps.chain)) return { state: "not_live" };
  const who = signerCheck(deps, me.linked);
  if (who) return { state: "refused", reason: who };
  const now = await current(deps, me.name, me.linked);
  if (now.kind !== "ok") return refusedByRead(now);
  if (now.value.state === "no_name") return { state: "refused", reason: "no_name" };
  if (now.value.state === "none") return { state: "refused", reason: "no_card" };
  if (now.value.shown === shown) return { state: "refused", reason: "already_so" };
  const call = setCardShownInputs(shown);
  if (!call.ok) return { state: "failed", detail: call.reason };
  return sendOne<CardRefusal>(deps, request(call.value));
}

export type { Failure };
