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
import { domainAsTyped } from "./ask";
import { type KeptEvidence, keepEvidence, newEvidence, removeEvidence } from "./evidence";
import { marksLive } from "./live";
import type { MarkerPort, SendOutcome } from "./marker_port";
import { ADMIN_ACCOUNT, isTrusted } from "./marker_role";

/** The days the page offers for a mark (D7: up to 400, 365 offered). */
export const MARK_DAYS_OFFERED = 365;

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
};

const BLOCKS_PER_DAY = 28_800;

/**
 * The rules that need no chain: the token, the marking rule (planMark, first), the app's own names,
 * the days and the evidence record. `marker` is this account; `height` the latest height. Pure.
 */
export function planMarkLocal(form: MarkForm, marker: string, network: MarkNetwork, height: number): { ok: true; plan: Omit<PlannedMark, "replaces" | "keptNotHeld"> } | { ok: false; refusal: MarkerRefusal } {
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

  const [owner, info, keptFor, kind, existing] = await Promise.all([
    readOwnerOf(chain, p.name, read),
    readNameInfo(chain, p.name, read),
    readReservedFor(chain, p.name, read),
    readAccountKind(chain, p.account, read),
    readMark(chain, p.name, read),
  ]);
  if (!owner.ok || !info.ok || !keptFor.ok || !kind.ok || !existing.ok) return refuse({ reason: "unreadable" });
  // A marker never marks a name it holds, or one the admin keeps for it.
  if (owner.value === me || (owner.value === null && keptFor.value === me)) return refuse({ reason: "marker_holds" });
  if (owner.value !== null) {
    if (owner.value !== p.account) return refuse({ reason: "held_by_other" });
    if (info.value?.kind !== "business") return refuse({ reason: "held_as_person" });
  } else if (keptFor.value !== p.account) return refuse({ reason: "not_kept_for_account" });
  if (kind.value === "person") return refuse({ reason: "account_is_person" });

  const m = existing.value;
  if (m !== null && m.endedBy === null && role.height < m.expiresAt && m.by !== me && me !== ADMIN_ACCOUNT) {
    const by = await readMarker(chain, m.by, read);
    if (!by.ok) return refuse({ reason: "unreadable" });
    if (isTrusted(by.value)) return refuse({ reason: "standing_other", by: m.by });
  }
  return { ok: true, plan: { ...p, replaces: m, keptNotHeld: owner.value === null } };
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

/**
 * Makes the mark the form describes: planned again, fresh, just before anything is kept; the record
 * kept in the vault with a new salt; then one approval in Shield; then the mark read back. When
 * Shield surely did not send it, the record goes again (no mark can rest on it).
 */
export async function makeMark(deps: MarkerDeps, form: MarkForm, me: string | null, options: ReadOptions = {}): Promise<MarkDone> {
  const planned = await planMarkerMark(deps.chain, form, me, options);
  if (!planned.ok) return planned;
  const p = planned.plan;
  const entry = newEvidence(p.record, p.days, (deps.now ?? Date.now)(), deps.random ?? randomBytes);
  if (entry === null) return refuse({ reason: "not_kept" });
  const call = markInputs({ name: p.name, account: p.account, marker: p.marker, checks: p.checks, domain: p.domain, evidence: entry.commitment, days: p.days });
  if (!call.ok) return refuse({ reason: "not_buildable" });
  // Kept before Shield is asked: from here the mark may land at any later time.
  const kept = await keepEvidence(deps.session, entry);
  if (!kept.ok) return refuse({ reason: kept.reason });
  const sent = await deps.port.send(call.value, { admin: false });
  if (sent.kind === "not_sent") {
    // Shield did not send it, or the network refused it: no mark rests on this record.
    await removeEvidence(deps.session, entry.commitment).catch(() => false);
    if (sent.problem === "refused" && sent.detail === "not_in_table") return refuse({ reason: "not_live" });
    return { ok: true, outcome: sent, plan: p, commitment: entry.commitment };
  }
  if (sent.kind === "maybe") return { ok: true, outcome: sent, plan: p, commitment: entry.commitment };
  const after = await readMarkAfter(deps.chain as ChainContext, p.name, options);
  const done = after !== null && after.evidence === entry.commitment && after.by === p.marker && after.holder === p.account && after.acceptedAt === 0 && after.endedBy === null;
  return { ok: true, outcome: { kind: done ? "done" : "unconfirmed" }, plan: p, commitment: entry.commitment };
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
  const sent = await deps.port.send(call.value as MarksCall, { admin: false });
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
  /** No mark on the name carries this record's commitment: the mark was never made, or another replaced it. */
  | { readonly kind: "no_mark" }
  | { readonly kind: "replaced" }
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
  /** This marker may end the mark now (it is the marker's, standing, not expired). */
  readonly canEnd: boolean;
  /** The record may be removed from this device: no standing mark rests on it, and a year has passed since its mark ended. */
  readonly canRemove: boolean;
};

/**
 * Each kept record with what the chain says of its mark now, read fresh. A record whose mark ended
 * by an end that does not count reads as still standing, as every page reads it.
 */
export async function readKept(chain: ChainContext | null, entries: readonly KeptEvidence[], me: string | null, options: ReadOptions = {}): Promise<KeptView[]> {
  const view = (entry: KeptEvidence, state: KeptState, canEnd = false, canRemove = false): KeptView => ({ entry, state, canEnd, canRemove });
  if (!marksLive(chain)) return entries.map((e) => view(e, { kind: "not_live" }));
  const read = { fresh: true as const, ...(options.signal ? { signal: options.signal } : {}) };
  const height = await chain.explorer.latestHeight(read);
  return Promise.all(
    entries.map(async (entry): Promise<KeptView> => {
      if (!height.ok) return view(entry, { kind: "failed" });
      const got = await readMark(chain, entry.record.name, read);
      if (!got.ok) return view(entry, { kind: "failed" });
      const m = got.value;
      if (m === null) return view(entry, { kind: "no_mark" }, false, true);
      if (m.evidence !== entry.commitment || m.by !== entry.record.marker) return view(entry, { kind: "replaced" }, false, true);
      const pastYear = (h: number) => height.value >= h + EVIDENCE_KEEP_BLOCKS;
      if (m.endedBy !== null) {
        let ender: ChainMarker | null = null;
        if (m.endedBy !== m.holder) {
          const e = await readMarker(chain, m.endedBy, read);
          if (!e.ok) return view(entry, { kind: "failed" });
          ender = e.value;
        }
        if (endCounts(m, ender)) return view(entry, { kind: "ended", mark: m, by: m.endedBy === m.holder ? "holder" : "marker" }, false, pastYear(m.endedAt));
      }
      if (height.value >= m.expiresAt) return view(entry, { kind: "expired", mark: m }, false, pastYear(m.expiresAt));
      const mine = me !== null && (m.by === me || me === ADMIN_ACCOUNT);
      return view(entry, m.acceptedAt === 0 ? { kind: "waiting", mark: m } : { kind: "accepted", mark: m }, mine);
    }),
  );
}
