// "Check a business": the marker's page (business-mark.md, slice M6). A marker the admin added reads
// a business's token from its own machine (section 3, "How the marker reads it"), types in what it
// read, and signs a mark. Everything a mark needs is decided here, in this order, before anything
// is kept or signed:
//
//   1. The token. The business's line, exactly as core's `parseMarkToken` reads it: its network,
//      its name and its account. The name's key is computed from the token's name by chain's
//      builder (`markInputs`); no key is ever typed in, so a token for one name can never make a
//      mark for another name's key. A token for another network is refused.
//   2. The marking rule (D16), core's `planMark`, before anything else is judged: the domain is
//      exactly a registrable domain under an ICANN-section public suffix (no shared host, no
//      subdomain), neither the name nor the domain's first label reads like the app's own words or
//      a name on the business list unless check 4 is set and both are exact forms of one
//      organisation's line, only checks this app has words for, at least one domain check, and
//      never the marker's own account. `checkMarkEvidence` alone is not enough: it accepts a record
//      for a domain the rule refuses.
//   3. A name kept for the app itself (one of `appReservedWords`), refused by name whatever the
//      rule says.
//   4. The days (1 to 400; the page offers 365) and the evidence record, by core's
//      `checkMarkEvidence`: the reads must hold the token, the file read only with check 1 and from
//      the domain's own address (one redirect, to www), the DNS read only with check 2 from two to
//      four resolvers, a register entry exactly with check 8.
//   5. The chain, read fresh: this account is a marker the program trusts; the marker does not hold
//      the name and the name is not kept for it; the token's account holds the name as a
//      business's, or nobody holds it and the admin keeps it for that account; the account is not a
//      person's; and no other trusted marker's mark still stands on the name (unless this is the
//      admin). Each is a refusal the program would make after the fee is paid.
//
// Then the record is kept in the marker's vault with a fresh salt (evidence.ts), its commitment is
// computed, and `mark` goes through the wallet's one write path (K-09). If the record cannot be kept,
// nothing is signed. While kalux_marks_v1 is not in the build's table, nothing is read or built, and
// the wallet's pinned-edition check would stop the write before Shield in any case.
//
// A mark names no last block, so once Shield has been asked it may land at any later time, even
// after the page said the network had not answered. So for MARK_SEND_HOLD_MS after Shield was asked,
// a record whose mark is not on chain cannot be removed, and no second mark for the same name,
// account and marker is made (`may_still_land`): it would carry a second record and a second public
// fee, and replace the first. A standing mark of this marker's is made again only when the marker
// asks for a renewal (`already_made`), since the business must accept it again.
//
// A name nobody holds, which the admin has not yet kept for the token's account but may (an
// organisation's own name on the business list, kept back for nobody or for another account), is
// checked the same way, and its record is kept with nothing signed (`keepRecord`, business-mark.md,
// section 5, step 3). Once the admin keeps the name for the account, the mark is made from that
// record, with the same salt and commitment (`makeKeptMark`).
//
// Ending a mark (`unmark`) is planned the same way: a trusted marker, a mark on the name, not
// already ended by an end that counts, and made by this marker or by one the admin retired (the
// admin may end any).

import {
  type ChainContext,
  type ChainMark,
  type ChainMarker,
  MARK_MAX_DAYS,
  type MarksCall,
  isAddress,
  markInputs,
  readAccountKind,
  readMark,
  readMarker,
  readNameInfo,
  readOwnerOf,
  readReserved,
  readReservedFor,
  unmarkInputs,
} from "@kalux/chain";
import {
  MARK_CHECKS,
  MAX_MARK_RESOLVERS,
  type MarkDomain,
  type MarkEvidence,
  type MarkNetwork,
  type MarkRefusal,
  type MarkTokenFailure,
  type Name,
  type Problem,
  type EvidenceField,
  appReservedWords,
  businessMatch,
  checkMarkEvidence,
  cleanBlock,
  cleanLine,
  isName,
  markDnsName,
  markFileUrl,
  markWwwFileUrl,
  parseMarkToken,
  planMark,
} from "@kalux/core";
import { randomBytes } from "@kalux/crypto";
import type { VaultSession } from "@kalux/vault";
import { domainAsTyped, isOrganisationForm } from "./ask";
import { type KeptEvidence, keepEvidence, loadEvidence, newEvidence, removeEvidence, setSentAt } from "./evidence";
import { marksLive } from "./live";
import type { MarkerPort, SendOutcome } from "./marker_port";
import { ADMIN_ACCOUNT, isTrusted } from "./marker_role";

/** The days the page offers for a mark (D7: up to 400, 365 offered). */
export const MARK_DAYS_OFFERED = 365;

/**
 * How long after Shield was asked a mark is taken as one that may still land (this app's choice: a
 * mark names no last block, and a day is far longer than a transaction waits to be taken). While it
 * runs, the record behind it stays and no second mark for the same name is made.
 */
export const MARK_SEND_HOLD_MS = 24 * 60 * 60_000;

// ---------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------

export type ChosenChecks = { readonly file: boolean; readonly dns: boolean; readonly official: boolean; readonly register: boolean };

/** What the marker typed in, as the page holds it. */
export type MarkForm = {
  /** The business's token line, pasted. */
  readonly token: string;
  readonly domain: string;
  readonly checks: ChosenChecks;
  readonly days: number;
  /** The status the bare domain's address answered with: 200, or a redirect to www (301, 302, 307, 308). */
  readonly fileStatus: number;
  /** The www address's status, after a redirect. */
  readonly wwwStatus: number;
  /** The file's text as read (from the www address after a redirect). */
  readonly fileText: string;
  /** Each resolver and what `dig +short TXT` printed there. Rows left empty are ignored. */
  readonly dns: readonly { readonly resolver: string; readonly text: string }[];
  readonly register: string;
  readonly contact: string;
  readonly notes: string;
  /** The marker asks to make its own standing mark on this name again (the business must accept it again). */
  readonly renew?: boolean;
};

/** The checks value of the bits chosen. */
export const checksOf = (c: ChosenChecks): number =>
  (c.file ? MARK_CHECKS.DOMAIN_FILE : 0) | (c.dns ? MARK_CHECKS.DOMAIN_DNS : 0) | (c.official ? MARK_CHECKS.OFFICIAL_DOMAIN : 0) | (c.register ? MARK_CHECKS.PUBLIC_REGISTER : 0);

// ---------------------------------------------------------------------------
// Refusals
// ---------------------------------------------------------------------------

export type MarkerRefusal =
  /** The marks or names program is not in this build's table: nothing was read, built or signed. */
  | { readonly reason: "not_live" }
  /** No Shield account is linked to this account. */
  | { readonly reason: "no_wallet" }
  /** The marks program does not list this account as a marker. */
  | { readonly reason: "not_marker" }
  /** The admin retired this account as a marker. */
  | { readonly reason: "retired"; readonly voidFrom: number }
  | { readonly reason: "bad_token"; readonly failure: MarkTokenFailure | "empty" }
  /** The token names another network than this build's. */
  | { readonly reason: "other_network"; readonly network: MarkNetwork }
  /** Core's marking rule (D16) refused it. */
  | { readonly reason: "rule"; readonly refusal: MarkRefusal }
  /** One of the names kept for this app itself. */
  | { readonly reason: "app_name" }
  | { readonly reason: "bad_days" }
  /** The evidence record does not hold together (core's `checkMarkEvidence`). */
  | { readonly reason: "evidence"; readonly problems: readonly Problem<EvidenceField>[] }
  /** The marker holds the name, or the admin keeps it for the marker. */
  | { readonly reason: "marker_holds" }
  /** Another account holds the name. */
  | { readonly reason: "held_by_other" }
  /** The account holds the name as a person's name. */
  | { readonly reason: "held_as_person" }
  /** Nobody holds the name and the admin does not keep it for this account. */
  | { readonly reason: "not_kept_for_account" }
  /** The account registered as a person's. */
  | { readonly reason: "account_is_person" }
  /** Another marker the program still trusts has a mark standing on this name. */
  | { readonly reason: "standing_other"; readonly by: string }
  /** This marker's own mark stands on this name until `expiresAt`, and no renewal was asked for. */
  | { readonly reason: "already_made"; readonly expiresAt: number }
  /** Shield was asked for a mark on this name for this account at `sentAt`; it may still land until `until` (this device's clock, ms). */
  | { readonly reason: "may_still_land"; readonly sentAt: number; readonly until: number }
  /** keepRecord: the name is held by the account, or kept for it, already: make the mark instead. */
  | { readonly reason: "not_needed" }
  /** keepRecord: a record for this name and account waits on this device already, with nothing signed. */
  | { readonly reason: "record_waiting" }
  /** makeKeptMark: no record waiting with that commitment on this device. */
  | { readonly reason: "not_found" }
  /** The explorer could not be read: nothing was kept or signed. */
  | { readonly reason: "unreadable" }
  /** The record could not be kept in the vault first: nothing was signed. */
  | { readonly reason: "not_kept" }
  | { readonly reason: "too_many" }
  | { readonly reason: "damaged" }
  /** Chain's builder refused the call (it cannot, after the checks above). */
  | { readonly reason: "not_buildable" };

const refuse = <R extends MarkerRefusal>(r: R) => ({ ok: false as const, refusal: r });

// ---------------------------------------------------------------------------
// Planning a mark
// ---------------------------------------------------------------------------

/** A mark that passed every rule this page knows, read against the chain. */
export type PlannedMark = {
  readonly name: Name;
  readonly account: string;
  readonly marker: string;
  readonly domain: MarkDomain;
  readonly checks: number;
  readonly days: number;
  readonly network: MarkNetwork;
  /** The height the record carries: the latest height when it was planned. */
  readonly height: number;
  readonly expiresAt: number;
  readonly record: MarkEvidence;
  /** The mark this one writes over, if any (an earlier one of this marker's, an ended, expired or retired marker's one, or any if this is the admin). */
  readonly replaces: ChainMark | null;
  /** True when the name is not held yet: the admin keeps it for the account (`reserve_for`), and it must register the name as a business. */
  readonly keptNotHeld: boolean;
  /**
   * True when nobody holds the name and the admin has not kept it for the account yet, but may: the
   * record can be kept now (`keepRecord`), and the mark made from it once the admin has.
   */
  readonly awaitingReserve: boolean;
};

const BLOCKS_PER_DAY = 28_800;

/**
 * The rules that need no chain: the token, the marking rule (planMark, first), the app's own names,
 * the days and the evidence record. `marker` is this account; `height` the latest height. Pure.
 */
type LocalPlan = Omit<PlannedMark, "replaces" | "keptNotHeld" | "awaitingReserve">;

export function planMarkLocal(form: MarkForm, marker: string, network: MarkNetwork, height: number): { ok: true; plan: LocalPlan } | { ok: false; refusal: MarkerRefusal } {
  const line = typeof form.token === "string" ? form.token.trim() : "";
  if (line.length === 0) return refuse({ reason: "bad_token", failure: "empty" });
  const token = parseMarkToken(line);
  if (!token.ok) return refuse({ reason: "bad_token", failure: token.reason });
  if (token.value.network !== network) return refuse({ reason: "other_network", network: token.value.network });
  const { name, account } = token.value;
  const checks = checksOf(form.checks);
  const domain = domainAsTyped(typeof form.domain === "string" ? form.domain : "");

  // The marking rule, before anything else about the mark is judged.
  const rule = planMark({ name, account, marker, domain, checks });
  if (!rule.ok) return refuse({ reason: "rule", refusal: rule.reason });
  if (appReservedWords().includes(name)) return refuse({ reason: "app_name" });
  if (!Number.isSafeInteger(form.days) || form.days < 1 || form.days > MARK_MAX_DAYS) return refuse({ reason: "bad_days" });

  const d = rule.value.domain;
  const record: MarkEvidence = {
    v: 1,
    network,
    name,
    account,
    marker,
    checks,
    domain: d,
    height,
    file:
      (checks & MARK_CHECKS.DOMAIN_FILE) !== 0
        ? form.fileStatus === 200
          ? { url: markFileUrl(d), status: 200, redirect: null, redirectStatus: null, text: form.fileText }
          : { url: markFileUrl(d), status: form.fileStatus, redirect: markWwwFileUrl(d), redirectStatus: form.wwwStatus, text: form.fileText }
        : null,
    dns:
      (checks & MARK_CHECKS.DOMAIN_DNS) !== 0
        ? {
            name: markDnsName(d),
            answers: form.dns
              .filter((a) => a.resolver.trim() !== "" || a.text.trim() !== "")
              .slice(0, MAX_MARK_RESOLVERS + 1)
              .map((a) => ({ resolver: cleanLine(a.resolver), text: a.text.trim() })),
          }
        : null,
    register: (checks & MARK_CHECKS.PUBLIC_REGISTER) !== 0 ? cleanBlock(form.register) : "",
    contact: cleanBlock(form.contact),
    notes: cleanBlock(form.notes),
  };
  const checked = checkMarkEvidence(record);
  if (!checked.ok) return refuse({ reason: "evidence", problems: checked.problems });
  return {
    ok: true,
    plan: { name, account, marker, domain: d, checks, days: form.days, network, height, expiresAt: height + form.days * BLOCKS_PER_DAY, record: checked.value },
  };
}

export type ReadOptions = { readonly signal?: AbortSignal };

/** Whether this account is a trusted marker now, read fresh; a refusal when it is not or the read failed. */
async function trustedNow(chain: ChainContext, me: string, read: { fresh: true; signal?: AbortSignal }): Promise<{ ok: true; height: number } | { ok: false; refusal: MarkerRefusal }> {
  const [entry, height] = await Promise.all([readMarker(chain, me, read), chain.explorer.latestHeight(read)]);
  if (!entry.ok) return refuse(entry.reason === "not_deployed" ? { reason: "not_live" } : { reason: "unreadable" });
  if (!height.ok) return refuse({ reason: "unreadable" });
  if (entry.value === null) return refuse({ reason: "not_marker" });
  if (!isTrusted(entry.value)) return refuse({ reason: "retired", voidFrom: entry.value.voidFrom });
  return { ok: true, height: height.value };
}

/**
 * Plans a mark: every rule of this module, the chain read fresh. Reads nothing in a build without
 * the marks and names programs, and nothing at all when the local rules refuse.
 */
export async function planMarkerMark(chain: ChainContext | null, form: MarkForm, me: string | null, options: ReadOptions = {}): Promise<{ ok: true; plan: PlannedMark } | { ok: false; refusal: MarkerRefusal }> {
  if (!marksLive(chain)) return refuse({ reason: "not_live" });
  if (me === null || !isAddress(me)) return refuse({ reason: "no_wallet" });
  const network = chain.explorer.network.name;
  // The local rules first, with a placeholder height: nothing is read for a mark they refuse.
  const local = planMarkLocal(form, me, network, 1);
  if (!local.ok) return local;
  const read = { fresh: true as const, ...(options.signal ? { signal: options.signal } : {}) };
  const role = await trustedNow(chain, me, read);
  if (!role.ok) return role;
  const planned = planMarkLocal(form, me, network, role.height);
  if (!planned.ok) return planned;
  const p = planned.plan;

  return planOnChain(chain, p, me, role.height, form.renew === true, read);
}

/** Whether the admin may keep `name` for `account` (an organisation's own name on the business list, kept back): the record can wait for it. */
const adminMayKeep = (name: Name, account: string, reserved: boolean, keptFor: string | null): boolean =>
  account !== ADMIN_ACCOUNT && businessMatch(name)?.exact === true && isOrganisationForm(name) && (reserved || keptFor !== null);

/** The rules that read the chain, for a plan the local rules passed, at the latest height `height`. */
async function planOnChain(
  chain: ChainContext,
  p: LocalPlan,
  me: string,
  height: number,
  renew: boolean,
  read: { fresh: true; signal?: AbortSignal },
): Promise<{ ok: true; plan: PlannedMark } | { ok: false; refusal: MarkerRefusal }> {
  const [owner, info, keptFor, reserved, kind, existing] = await Promise.all([
    readOwnerOf(chain, p.name, read),
    readNameInfo(chain, p.name, read),
    readReservedFor(chain, p.name, read),
    readReserved(chain, p.name, read),
    readAccountKind(chain, p.account, read),
    readMark(chain, p.name, read),
  ]);
  if (!owner.ok || !info.ok || !keptFor.ok || !reserved.ok || !kind.ok || !existing.ok) return refuse({ reason: "unreadable" });
  // A marker never marks a name it holds, or one the admin keeps for it.
  if (owner.value === me || (owner.value === null && keptFor.value === me)) return refuse({ reason: "marker_holds" });
  let awaitingReserve = false;
  if (owner.value !== null) {
    if (owner.value !== p.account) return refuse({ reason: "held_by_other" });
    if (info.value?.kind !== "business") return refuse({ reason: "held_as_person" });
  } else if (keptFor.value !== p.account) {
    if (!adminMayKeep(p.name, p.account, reserved.value, keptFor.value)) return refuse({ reason: "not_kept_for_account" });
    awaitingReserve = true;
  }
  if (kind.value === "person") return refuse({ reason: "account_is_person" });

  const m = existing.value;
  const stands = m !== null && m.endedBy === null && height < m.expiresAt;
  if (m !== null && stands && m.by !== me && me !== ADMIN_ACCOUNT) {
    const by = await readMarker(chain, m.by, read);
    if (!by.ok) return refuse({ reason: "unreadable" });
    if (isTrusted(by.value)) return refuse({ reason: "standing_other", by: m.by });
  }
  // This marker's own standing mark is made again only on purpose: the business must accept it again.
  if (m !== null && stands && m.by === me && !renew) return refuse({ reason: "already_made", expiresAt: m.expiresAt });
  return { ok: true, plan: { ...p, expiresAt: height + p.days * BLOCKS_PER_DAY, replaces: m, keptNotHeld: owner.value === null, awaitingReserve } };
}

/**
 * A record of this marker's for the same name and account whose mark Shield was asked for less than
 * MARK_SEND_HOLD_MS ago and which the chain does not carry now: that mark may still land.
 */
function stillLanding(entries: readonly KeptEvidence[], p: PlannedMark, now: number, except: bigint | null = null): { sentAt: number; until: number } | null {
  let found: { sentAt: number; until: number } | null = null;
  for (const e of entries) {
    if (e.sentAt === null || e.commitment === except) continue;
    if (e.record.name !== p.name || e.record.account !== p.account || e.record.marker !== p.marker) continue;
    if (p.replaces !== null && p.replaces.evidence === e.commitment) continue;
    const until = e.sentAt + MARK_SEND_HOLD_MS;
    if (now < until && (found === null || until > found.until)) found = { sentAt: e.sentAt, until };
  }
  return found;
}

// ---------------------------------------------------------------------------
// Making the mark
// ---------------------------------------------------------------------------

export type MarkerDeps = {
  readonly chain: ChainContext | null;
  readonly port: MarkerPort;
  /** The marker's vault: the evidence record is kept there before Shield is asked. */
  readonly session: Pick<VaultSession, "transaction">;
  /** This device's clock, in milliseconds. */
  readonly now?: () => number;
  /** Random bytes for the salt (crypto's `randomBytes` unless a test gives its own). */
  readonly random?: (n: number) => Uint8Array;
};

/** How a write that reached Shield ended, as read back: "done" when the chain shows it as sent, "unconfirmed" when it does not read back yet. */
export type WriteOutcome = { readonly kind: "done" } | { readonly kind: "unconfirmed" } | Exclude<SendOutcome, { kind: "on_chain" }>;

export type MarkDone =
  | { readonly ok: false; readonly refusal: MarkerRefusal }
  /** Shield was asked. `commitment` is the evidence commitment the mark carries. */
  | { readonly ok: true; readonly outcome: WriteOutcome; readonly plan: PlannedMark; readonly commitment: bigint };

/** The kept records, or a refusal when they cannot be read. */
async function keptNow(session: MarkerDeps["session"]): Promise<{ ok: true; entries: KeptEvidence[] } | { ok: false; refusal: MarkerRefusal }> {
  try {
    const entries = await loadEvidence(session);
    return entries === null ? refuse({ reason: "damaged" }) : { ok: true, entries };
  } catch {
    return refuse({ reason: "not_kept" });
  }
}

/**
 * Makes the mark the form describes: planned again, fresh, just before anything is kept; refused
 * while an earlier mark for the same name may still land; the record kept in the vault with a new
 * salt; then one approval in Shield; then the mark read back. When Shield surely did not send it,
 * the record goes again (no mark can rest on it).
 */
export async function makeMark(deps: MarkerDeps, form: MarkForm, me: string | null, options: ReadOptions = {}): Promise<MarkDone> {
  const planned = await planMarkerMark(deps.chain, form, me, options);
  if (!planned.ok) return planned;
  const p = planned.plan;
  // The admin must keep the name for the account first: the page keeps the record instead (keepRecord).
  if (p.awaitingReserve) return refuse({ reason: "not_kept_for_account" });
  const now = (deps.now ?? Date.now)();
  const kept = await keptNow(deps.session);
  if (!kept.ok) return kept;
  const landing = stillLanding(kept.entries, p, now);
  if (landing) return refuse({ reason: "may_still_land", ...landing });
  const entry = newEvidence(p.record, p.days, now, deps.random ?? randomBytes);
  if (entry === null) return refuse({ reason: "not_kept" });
  const call = markInputs({ name: p.name, account: p.account, marker: p.marker, checks: p.checks, domain: p.domain, evidence: entry.commitment, days: p.days });
  if (!call.ok) return refuse({ reason: "not_buildable" });
  // Kept before Shield is asked: from here the mark may land at any later time.
  const stored = await keepEvidence(deps.session, entry);
  if (!stored.ok) return refuse({ reason: stored.reason });
  return sendMark(deps, p, entry.commitment, call.value, () => removeEvidence(deps.session, entry.commitment), options);
}

/** Sends a mark whose record is kept, and reads it back. `unsent` runs when Shield surely did not send it. */
async function sendMark(deps: MarkerDeps, p: PlannedMark, commitment: bigint, call: MarksCall, unsent: () => Promise<unknown>, options: ReadOptions): Promise<MarkDone> {
  const sent = await deps.port.send(call, { admin: false, as: p.marker });
  if (sent.kind === "not_sent") {
    // Shield did not send it, or the network refused it: no mark rests on this record.
    await unsent().catch(() => false);
    if (sent.problem === "refused" && sent.detail === "not_in_table") return refuse({ reason: "not_live" });
    return { ok: true, outcome: sent, plan: p, commitment };
  }
  if (sent.kind === "maybe") return { ok: true, outcome: sent, plan: p, commitment };
  const after = await readMarkAfter(deps.chain as ChainContext, p.name, options);
  const done = after !== null && after.evidence === commitment && after.by === p.marker && after.holder === p.account && after.acceptedAt === 0 && after.endedBy === null;
  return { ok: true, outcome: { kind: done ? "done" : "unconfirmed" }, plan: p, commitment };
}

export type KeepDone = { readonly ok: false; readonly refusal: MarkerRefusal } | { readonly ok: true; readonly plan: PlannedMark; readonly commitment: bigint };

/**
 * Keeps the record for a name nobody holds that the admin has not kept for the token's account yet
 * (business-mark.md, section 5, step 3): planned fresh, by every rule a mark is, and kept in the vault
 * with a new salt. Nothing is signed. The mark is made from it later (`makeKeptMark`).
 */
export async function keepRecord(deps: Pick<MarkerDeps, "chain" | "session" | "now" | "random">, form: MarkForm, me: string | null, options: ReadOptions = {}): Promise<KeepDone> {
  const planned = await planMarkerMark(deps.chain, form, me, options);
  if (!planned.ok) return planned;
  const p = planned.plan;
  if (!p.awaitingReserve) return refuse({ reason: "not_needed" });
  const kept = await keptNow(deps.session);
  if (!kept.ok) return kept;
  if (kept.entries.some((e) => e.sentAt === null && e.record.name === p.name && e.record.account === p.account && e.record.marker === p.marker)) return refuse({ reason: "record_waiting" });
  const entry = newEvidence(p.record, p.days, (deps.now ?? Date.now)(), deps.random ?? randomBytes, false);
  if (entry === null) return refuse({ reason: "not_kept" });
  const stored = await keepEvidence(deps.session, entry);
  if (!stored.ok) return refuse({ reason: stored.reason });
  return { ok: true, plan: p, commitment: entry.commitment };
}

/**
 * Makes the mark from a record kept with nothing signed (`keepRecord`), once the admin keeps the name
 * for its account: the same record, salt and commitment. Planned fresh by every rule, the time Shield
 * is asked written to the record first, then one approval in Shield. When Shield surely did not send
 * it, the record goes back to waiting.
 */
export async function makeKeptMark(deps: MarkerDeps, commitment: bigint, me: string | null, options: ReadOptions = {}): Promise<MarkDone> {
  if (!marksLive(deps.chain)) return refuse({ reason: "not_live" });
  if (me === null || !isAddress(me)) return refuse({ reason: "no_wallet" });
  const chain = deps.chain;
  const kept = await keptNow(deps.session);
  if (!kept.ok) return kept;
  const entry = kept.entries.find((e) => e.commitment === commitment && e.sentAt === null && e.record.marker === me);
  if (!entry) return refuse({ reason: "not_found" });
  const r = entry.record;
  const rule = planMark({ name: r.name, account: r.account, marker: me, domain: r.domain, checks: r.checks });
  if (!rule.ok) return refuse({ reason: "rule", refusal: rule.reason });
  if (appReservedWords().includes(r.name)) return refuse({ reason: "app_name" });
  const read = { fresh: true as const, ...(options.signal ? { signal: options.signal } : {}) };
  const role = await trustedNow(chain, me, read);
  if (!role.ok) return role;
  const local: LocalPlan = { name: r.name, account: r.account, marker: me, domain: rule.value.domain, checks: r.checks, days: entry.days, network: r.network, height: r.height, expiresAt: 0, record: r };
  const planned = await planOnChain(chain, local, me, role.height, false, read);
  if (!planned.ok) return planned;
  const p = planned.plan;
  if (p.awaitingReserve) return refuse({ reason: "not_kept_for_account" });
  const now = (deps.now ?? Date.now)();
  const landing = stillLanding(kept.entries, p, now, commitment);
  if (landing) return refuse({ reason: "may_still_land", ...landing });
  const call = markInputs({ name: p.name, account: p.account, marker: p.marker, checks: p.checks, domain: p.domain, evidence: commitment, days: p.days });
  if (!call.ok) return refuse({ reason: "not_buildable" });
  // The time Shield is asked is in the vault before it is asked.
  if (!(await setSentAt(deps.session, commitment, now))) return refuse({ reason: "not_kept" });
  return sendMark(deps, p, commitment, call.value, () => setSentAt(deps.session, commitment, null), options);
}

async function readMarkAfter(chain: ChainContext, name: string, options: ReadOptions): Promise<ChainMark | null> {
  try {
    const r = await readMark(chain, name, { fresh: true, ...(options.signal ? { signal: options.signal } : {}) });
    return r.ok ? r.value : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Ending a mark
// ---------------------------------------------------------------------------

export type UnmarkRefusal =
  | { readonly reason: "not_live" | "no_wallet" | "not_marker" | "bad_name" | "no_mark" | "unreadable" | "not_buildable" }
  | { readonly reason: "retired"; readonly voidFrom: number }
  /** It already ended by an end that counts (by the holder, or by a marker the admin has not retired from at or before the end). */
  | { readonly reason: "already_ended"; readonly by: "holder" | "marker" }
  /** Another marker made it, and the admin still trusts that marker: only the admin may end it. */
  | { readonly reason: "other_marker"; readonly by: string };

export type PlannedUnmark = { readonly name: Name; readonly mark: ChainMark; readonly height: number; readonly byMe: boolean; readonly expired: boolean };

/** Whether an end counts, as the program reads it: the holder's always; a marker's unless the admin voided that marker at or before it. */
export function endCounts(mark: ChainMark, ender: ChainMarker | null): boolean {
  if (mark.endedBy === null) return false;
  if (mark.endedBy === mark.holder) return true;
  return ender === null || ender.voidFrom > mark.endedAt;
}

/** Plans ending the mark on `name`, read fresh. */
export async function planUnmark(chain: ChainContext | null, typedName: string, me: string | null, options: ReadOptions = {}): Promise<{ ok: true; plan: PlannedUnmark } | { ok: false; refusal: UnmarkRefusal }> {
  const no = (refusal: UnmarkRefusal) => ({ ok: false as const, refusal });
  if (!marksLive(chain)) return no({ reason: "not_live" });
  if (me === null || !isAddress(me)) return no({ reason: "no_wallet" });
  const name = typeof typedName === "string" ? typedName.trim() : "";
  if (!isName(name)) return no({ reason: "bad_name" });
  const read = { fresh: true as const, ...(options.signal ? { signal: options.signal } : {}) };
  const role = await trustedNow(chain, me, read);
  if (!role.ok) {
    const r: MarkerRefusal = role.refusal;
    if (r.reason === "retired") return no({ reason: "retired", voidFrom: r.voidFrom });
    return no(r.reason === "not_live" || r.reason === "not_marker" ? { reason: r.reason } : { reason: "unreadable" });
  }
  const got = await readMark(chain, name, read);
  if (!got.ok) return no({ reason: "unreadable" });
  const m = got.value;
  if (m === null) return no({ reason: "no_mark" });
  if (m.endedBy !== null) {
    let ender: ChainMarker | null = null;
    if (m.endedBy !== m.holder) {
      const e = await readMarker(chain, m.endedBy, read);
      if (!e.ok) return no({ reason: "unreadable" });
      ender = e.value;
    }
    if (endCounts(m, ender)) return no({ reason: "already_ended", by: m.endedBy === m.holder ? "holder" : "marker" });
  }
  if (m.by !== me && me !== ADMIN_ACCOUNT) {
    const by = await readMarker(chain, m.by, read);
    if (!by.ok) return no({ reason: "unreadable" });
    if (isTrusted(by.value)) return no({ reason: "other_marker", by: m.by });
  }
  return { ok: true, plan: { name: name as Name, mark: m, height: role.height, byMe: m.by === me, expired: role.height >= m.expiresAt } };
}

export type UnmarkDone = { readonly ok: false; readonly refusal: UnmarkRefusal } | { readonly ok: true; readonly outcome: WriteOutcome };

/** Ends the mark on `name`: planned again fresh, one approval in Shield, then read back. */
export async function endMark(deps: Pick<MarkerDeps, "chain" | "port">, typedName: string, me: string | null, options: ReadOptions = {}): Promise<UnmarkDone> {
  const planned = await planUnmark(deps.chain, typedName, me, options);
  if (!planned.ok) return planned;
  const call: ReturnType<typeof unmarkInputs> = unmarkInputs(planned.plan.name);
  if (!call.ok) return { ok: false, refusal: { reason: "not_buildable" } };
  const sent = await deps.port.send(call.value as MarksCall, { admin: false, as: me as string });
  if (sent.kind === "not_sent" && sent.problem === "refused" && sent.detail === "not_in_table") return { ok: false, refusal: { reason: "not_live" } };
  if (sent.kind !== "on_chain") return { ok: true, outcome: sent };
  const after = await readMarkAfter(deps.chain as ChainContext, planned.plan.name, options);
  return { ok: true, outcome: { kind: after !== null && after.endedBy === me && after.evidence === planned.plan.mark.evidence ? "done" : "unconfirmed" } };
}

// ---------------------------------------------------------------------------
// The records kept, against the chain
// ---------------------------------------------------------------------------

/** One year of blocks: a record is kept while its mark stands and one year after (D19). */
export const EVIDENCE_KEEP_BLOCKS = 365 * BLOCKS_PER_DAY;

export type KeptState =
  /** Kept with nothing signed: the admin has not kept the name for the account yet (`ready` once it has, or once the account holds the name). */
  | { readonly kind: "awaiting_reserve"; readonly ready: boolean }
  /** No mark on the name carries this record. It may still land until `until` (this device's clock, ms): `mayLand` while that has not passed. */
  | { readonly kind: "no_mark"; readonly until: number; readonly mayLand: boolean }
  /** Another mark is on the name now. The record stays until block `until`: a year after this one could have ended. */
  | { readonly kind: "replaced"; readonly until: number }
  /** The mark carries this record and waits for its holder. */
  | { readonly kind: "waiting"; readonly mark: ChainMark }
  | { readonly kind: "accepted"; readonly mark: ChainMark }
  | { readonly kind: "ended"; readonly mark: ChainMark; readonly by: "holder" | "marker" }
  | { readonly kind: "expired"; readonly mark: ChainMark }
  | { readonly kind: "failed" }
  | { readonly kind: "not_live" };

export type KeptView = {
  readonly entry: KeptEvidence;
  readonly state: KeptState;
  /** This marker may end the mark now (it is the marker's, standing, not expired, and the marker is trusted). */
  readonly canEnd: boolean;
  /** The mark can be made from this record now (it waits, the name is kept for or held by its account, and the marker is trusted). */
  readonly canMake: boolean;
  /**
   * The record may be removed from this device: nothing was signed with it; or its mark cannot land
   * any more (MARK_SEND_HOLD_MS after Shield was asked) and it never stood, or stood and ended, ran
   * out or was replaced a year ago.
   */
  readonly canRemove: boolean;
};

export type KeptReadOptions = ReadOptions & {
  /** This device's clock, in milliseconds. */
  readonly now?: number;
  /** The account is a marker the admin has not retired; when false nothing can be ended or made from here. */
  readonly trusted?: boolean;
};

/**
 * Each kept record with what the chain says of its mark now, read fresh. A record whose mark ended
 * by an end that does not count reads as still standing, as every page reads it.
 */
export async function readKept(chain: ChainContext | null, entries: readonly KeptEvidence[], me: string | null, options: KeptReadOptions = {}): Promise<KeptView[]> {
  const view = (entry: KeptEvidence, state: KeptState, flags: { canEnd?: boolean; canMake?: boolean; canRemove?: boolean } = {}): KeptView => ({
    entry,
    state,
    canEnd: flags.canEnd ?? false,
    canMake: flags.canMake ?? false,
    canRemove: flags.canRemove ?? false,
  });
  if (!marksLive(chain)) return entries.map((e) => view(e, { kind: "not_live" }));
  const now = options.now ?? Date.now();
  const trusted = options.trusted ?? true;
  const read = { fresh: true as const, ...(options.signal ? { signal: options.signal } : {}) };
  const height = await chain.explorer.latestHeight(read);
  return Promise.all(
    entries.map(async (entry): Promise<KeptView> => {
      if (!height.ok) return view(entry, { kind: "failed" });
      const name = entry.record.name;
      if (entry.sentAt === null) {
        // Nothing signed with it: it can go at any time, and the mark is made from it once the name is the account's.
        const [owner, keptFor, info] = await Promise.all([readOwnerOf(chain, name, read), readReservedFor(chain, name, read), readNameInfo(chain, name, read)]);
        if (!owner.ok || !keptFor.ok || !info.ok) return view(entry, { kind: "failed" }, { canRemove: true });
        const account = entry.record.account;
        const ready = owner.value === null ? keptFor.value === account : owner.value === account && info.value?.kind === "business";
        return view(entry, { kind: "awaiting_reserve", ready }, { canMake: ready && trusted, canRemove: true });
      }
      const got = await readMark(chain, name, read);
      if (!got.ok) return view(entry, { kind: "failed" });
      const m = got.value;
      // Shield was asked at sentAt, and a mark names no last block: until the hold has run, it may still land.
      const landing = entry.sentAt + MARK_SEND_HOLD_MS;
      const mayLand = now < landing;
      if (m === null) return view(entry, { kind: "no_mark", until: landing, mayLand }, { canRemove: !mayLand });
      if (m.evidence !== entry.commitment || m.by !== entry.record.marker) {
        // If this record's mark ever stood, it stood before the mark there now was made, so it ended by m.markedAt + its days at the latest.
        const until = m.markedAt + entry.days * BLOCKS_PER_DAY + EVIDENCE_KEEP_BLOCKS;
        return view(entry, { kind: "replaced", until }, { canRemove: !mayLand && height.value >= until });
      }
      const pastYear = (h: number) => height.value >= h + EVIDENCE_KEEP_BLOCKS;
      if (m.endedBy !== null) {
        let ender: ChainMarker | null = null;
        if (m.endedBy !== m.holder) {
          const e = await readMarker(chain, m.endedBy, read);
          if (!e.ok) return view(entry, { kind: "failed" });
          ender = e.value;
        }
        if (endCounts(m, ender)) return view(entry, { kind: "ended", mark: m, by: m.endedBy === m.holder ? "holder" : "marker" }, { canRemove: pastYear(m.endedAt) });
      }
      if (height.value >= m.expiresAt) return view(entry, { kind: "expired", mark: m }, { canRemove: pastYear(m.expiresAt) });
      const mine = trusted && me !== null && (m.by === me || me === ADMIN_ACCOUNT);
      return view(entry, m.acceptedAt === 0 ? { kind: "waiting", mark: m } : { kind: "accepted", mark: m }, { canEnd: mine });
    }),
  );
}

export type RemoveDone = { readonly ok: true } | { readonly ok: false; readonly reason: "kept" | "not_found" | "damaged" | "unreadable" };

/**
 * Removes a kept record, only when `readKept`, read fresh, says it may go: never while its mark may
 * still land, stands, or ended less than a year ago.
 */
export async function removeKept(deps: Pick<MarkerDeps, "chain" | "session" | "now">, commitment: bigint, me: string | null, options: KeptReadOptions = {}): Promise<RemoveDone> {
  let entries: KeptEvidence[] | null;
  try {
    entries = await loadEvidence(deps.session);
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  if (entries === null) return { ok: false, reason: "damaged" };
  const entry = entries.find((e) => e.commitment === commitment);
  if (!entry) return { ok: false, reason: "not_found" };
  // Nothing was ever signed with a record that waits for the admin: it may go at any time.
  if (entry.sentAt === null) return (await removeEvidence(deps.session, commitment)) ? { ok: true } : { ok: false, reason: "not_found" };
  const [v] = await readKept(deps.chain, [entry], me, { ...options, now: (deps.now ?? Date.now)() });
  if (!v || v.state.kind === "failed" || v.state.kind === "not_live") return { ok: false, reason: "unreadable" };
  if (!v.canRemove) return { ok: false, reason: "kept" };
  return (await removeEvidence(deps.session, commitment)) ? { ok: true } : { ok: false, reason: "not_found" };
}
