// ---------------------------------------------------------------------------
// The worker's resume, kept in the vault, and the disclosures made from it.
//
// What is kept (core's collections.ts):
//   resume   { v: 2, facts, commitment: { seed: <ref>, places } | null }
//   keys     factSeeds[<ref>] = the commitment's 32-byte seed, a secret
//
// Both are written in one vault transaction, so the facts and the seed they
// were committed under never part. Every change to the facts makes a new
// commitment (a new seed under a new reference, new places) and drops the
// old seed: the root changes exactly when the resume does, or when the
// person asks for a new root. Showing facts makes no change, so every
// disclosure made between two changes has the same root.
//
// Edits name a fact by its place in the list the page showed. The page hands
// back that list (`seen`); if the vault holds another list (another tab
// changed it), the edit is refused and the page reads again.
//
// Nothing here touches the network or the chain.
// ---------------------------------------------------------------------------

import {
  type Keys,
  type LocalId,
  MAX_FACT_SEEDS,
  MAX_RESUME_FACTS,
  type Problem,
  type ResumeCommitment,
  type ResumeDisclosure,
  type ResumeFact,
  type StoredResume,
  discloseResume,
  disclosureText,
  emptyKeys,
  factKey,
  localIdFrom,
  newResumeCommitment,
  readCollection,
  resumeRoot,
  validateResume,
} from "@kalux/core";
import { FACT_SEED_BYTES, fromBase64Url, toBase64Url } from "@kalux/crypto";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import { VaultError } from "@kalux/vault";

export const RESUME_COLLECTION = "resume";
const KEYS_COLLECTION = "keys";

/** The resume as the pages hold it: the facts, and the commitment they are shown under (null until first shown). */
export type Kept = { readonly facts: readonly ResumeFact[]; readonly commitment: ResumeCommitment | null };

export const EMPTY_KEPT: Kept = Object.freeze({ facts: [], commitment: null });

export type ResumeDeps = { readonly session: Pick<VaultSession, "transaction">; readonly random: (length: number) => Uint8Array };

export type Edit =
  | { readonly kind: "add"; readonly fact: unknown }
  | { readonly kind: "replace"; readonly index: number; readonly fact: unknown }
  | { readonly kind: "remove"; readonly index: number }
  /** A new root over the same facts: what is shown after it cannot be matched to what was shown before. */
  | { readonly kind: "new_root" }
  /** Makes the commitment if there is none yet. Changes nothing else. */
  | { readonly kind: "prepare" };

export type EditRefusal =
  /** The resume changed since the page read it (another tab). */
  | "changed_elsewhere"
  /** The fact has problems; `problems` names the fields, by their names in the fact. */
  | "invalid"
  /** The same fact is already in the resume. */
  | "already_there"
  /** The resume holds MAX_RESUME_FACTS facts. */
  | "full"
  /** No fact at that place. */
  | "no_such_fact"
  /** Nothing to commit to: the resume is empty. */
  | "empty"
  /** The kept resume or keys could not be read; nothing is written over them. */
  | "damaged"
  /** The keys hold as many fact seeds as they can. */
  | "no_room";

export type EditOutcome = { readonly ok: true; readonly kept: Kept; readonly changed: boolean } | { readonly ok: false; readonly reason: EditRefusal; readonly problems?: readonly Problem[] };

const sameList = (a: readonly ResumeFact[], b: readonly ResumeFact[]): boolean => a.length === b.length && a.every((f, i) => factKey(f) === factKey(b[i] as ResumeFact));

/** The problems of the fact at `index` in a list `validateResume` refused, by the fact's own field names; a problem of the whole list keeps "facts". */
function problemsFor(problems: readonly Problem[], index: number): Problem[] {
  const own = `facts.${index}`;
  return problems.flatMap((p) => {
    if (p.field === "facts") return [p];
    if (p.field === own) return [{ ...p, field: "kind" }];
    if (p.field.startsWith(`${own}.`)) return [{ ...p, field: p.field.slice(own.length + 1) }];
    return [];
  });
}

/**
 * One change to a kept resume, worked out in memory: the vault service and the sample
 * fixture both use it. Every change to the facts comes with a new commitment.
 */
export function editKept(kept: Kept, seen: readonly ResumeFact[], edit: Edit, random: ResumeDeps["random"]): EditOutcome {
  if (!sameList(kept.facts, seen)) return { ok: false, reason: "changed_elsewhere" };
  const facts = kept.facts;
  if (edit.kind === "prepare" || edit.kind === "new_root") {
    if (facts.length === 0) return { ok: false, reason: "empty" };
    if (edit.kind === "prepare" && kept.commitment !== null) return { ok: true, kept, changed: false };
    return { ok: true, kept: { facts, commitment: newResumeCommitment(facts.length, random) }, changed: true };
  }
  let next: unknown[];
  let at: number;
  if (edit.kind === "add") {
    if (facts.length >= MAX_RESUME_FACTS) return { ok: false, reason: "full" };
    next = [...facts, edit.fact];
    at = facts.length;
  } else {
    if (!Number.isInteger(edit.index) || edit.index < 0 || edit.index >= facts.length) return { ok: false, reason: "no_such_fact" };
    at = edit.index;
    next = edit.kind === "remove" ? facts.filter((_, i) => i !== at) : facts.map((f, i) => (i === at ? edit.fact : f));
  }
  const checked = validateResume({ facts: next });
  if (!checked.ok) return { ok: false, reason: "invalid", problems: problemsFor(checked.problems, at) };
  const out = checked.value.facts;
  if (edit.kind !== "remove") {
    const key = factKey(out[at] as ResumeFact);
    if (out.some((f, i) => i !== at && factKey(f) === key)) return { ok: false, reason: "already_there" };
  }
  if (sameList(out, facts)) return { ok: true, kept, changed: false };
  return { ok: true, kept: { facts: out, commitment: out.length > 0 ? newResumeCommitment(out.length, random) : null }, changed: true };
}

/** The root of a kept resume, or null before it has a commitment. */
export const rootOf = (kept: Kept): Uint8Array | null => (kept.commitment ? resumeRoot({ facts: kept.facts }, kept.commitment) : null);

// ---- The vault ----------------------------------------------------------------------------------

type Read = { ok: true; stored: StoredResume | null; keys: Keys | null } | { ok: false; reason: "damaged" };

async function readBoth(tx: VaultTransaction): Promise<Read> {
  const rawResume = await tx.read(RESUME_COLLECTION);
  let stored: StoredResume | null = null;
  if (rawResume !== undefined) {
    const r = readCollection(RESUME_COLLECTION, rawResume);
    if (!r.ok || r.value.kind !== "resume") return { ok: false, reason: "damaged" };
    stored = r.value.value;
  }
  const rawKeys = await tx.read(KEYS_COLLECTION);
  let keys: Keys | null = null;
  if (rawKeys !== undefined) {
    const r = readCollection(KEYS_COLLECTION, rawKeys);
    if (!r.ok || r.value.kind !== "keys") return { ok: false, reason: "damaged" };
    keys = r.value.value;
  }
  return { ok: true, stored, keys };
}

/** The kept resume from what was read. A commitment whose seed is missing from the keys counts as none. */
function keptFrom(stored: StoredResume | null, keys: Keys | null): Kept {
  if (!stored) return EMPTY_KEPT;
  const c = stored.commitment;
  const seedText = c && keys ? keys.factSeeds[c.seed] : undefined;
  const seed = seedText !== undefined ? fromBase64Url(seedText) : null;
  return { facts: stored.facts, commitment: c && seed && seed.length === FACT_SEED_BYTES ? { seed, places: c.places } : null };
}

export type LoadResult = { readonly ok: true; readonly kept: Kept } | { readonly ok: false; readonly reason: "damaged" };

/** The resume as kept, read inside a transaction the caller holds (apply reads it with its own collections). */
export async function readKept(tx: VaultTransaction): Promise<LoadResult> {
  let read: Read;
  try {
    read = await readBoth(tx);
  } catch (error) {
    // A row that will not open (the vault's DAMAGED or ROLLED_BACK) reads as damaged, as a value of the wrong shape does; any other error still throws.
    if (error instanceof VaultError && (error.code === "DAMAGED" || error.code === "ROLLED_BACK")) return { ok: false, reason: "damaged" };
    throw error;
  }
  return read.ok ? { ok: true as const, kept: keptFrom(read.stored, read.keys) } : read;
}

/** The resume as kept. Nothing is written. */
export function loadResume(session: ResumeDeps["session"]): Promise<LoadResult> {
  return session.transaction((tx) => readKept(tx));
}

/** Makes one change and keeps it: the resume and its seed in one transaction. */
export function editResume(deps: ResumeDeps, seen: readonly ResumeFact[], edit: Edit): Promise<EditOutcome> {
  return deps.session.transaction(async (tx): Promise<EditOutcome> => {
    const read = await readBoth(tx);
    if (!read.ok) return { ok: false, reason: "damaged" };
    const before = keptFrom(read.stored, read.keys);
    const out = editKept(before, seen, edit, deps.random);
    if (!out.ok || !out.changed) return out;
    const keys = read.keys ?? emptyKeys();
    const seeds: Record<string, string> = { ...keys.factSeeds };
    const old = read.stored?.commitment?.seed;
    if (old !== undefined) delete seeds[old];
    let commitment: StoredResume["commitment"] = null;
    if (out.kept.commitment) {
      let ref: LocalId | null = null;
      while (ref === null || Object.hasOwn(seeds, ref)) {
        const id = localIdFrom(deps.random(16));
        if (id.ok) ref = id.value;
      }
      if (Object.keys(seeds).length >= MAX_FACT_SEEDS) return { ok: false, reason: "no_room" };
      seeds[ref] = toBase64Url(out.kept.commitment.seed);
      commitment = { seed: ref, places: [...out.kept.commitment.places] };
    }
    const stored: StoredResume = { v: 2, facts: [...out.kept.facts], commitment };
    tx.write(RESUME_COLLECTION, stored);
    tx.write(KEYS_COLLECTION, { ...keys, factSeeds: seeds });
    return { ok: true, kept: out.kept, changed: true };
  });
}

// ---- Showing facts ------------------------------------------------------------------------------

export type ShowRefusal = EditRefusal | "nothing_chosen" | "bad_choice" | "repeated_fact" | "no_commitment";

export type Shown = { readonly disclosure: ResumeDisclosure; readonly text: string; readonly facts: readonly ResumeFact[]; readonly root: Uint8Array };

/** A disclosure of the facts at `chosen` in a kept resume, made in memory. */
export function showKept(kept: Kept, chosen: readonly number[]): { ok: true; value: Shown } | { ok: false; reason: ShowRefusal } {
  if (!kept.commitment) return { ok: false, reason: kept.facts.length === 0 ? "empty" : "no_commitment" };
  const d = discloseResume({ facts: kept.facts }, kept.commitment, chosen);
  if (!d.ok) return d;
  const root = rootOf(kept) as Uint8Array;
  const facts = [...chosen].sort((a, b) => a - b).map((i) => kept.facts[i] as ResumeFact);
  return { ok: true, value: { disclosure: d.value, text: disclosureText(d.value), facts, root } };
}

/** The places in `kept`'s list of `facts`, or null when one of them is not in it (the resume changed) or one is given twice. */
export function placesOf(kept: Kept, facts: readonly ResumeFact[]): number[] | null {
  const at = new Map(kept.facts.map((f, i) => [factKey(f), i]));
  const out: number[] = [];
  for (const f of facts) {
    const i = at.get(factKey(f));
    if (i === undefined || out.includes(i)) return null;
    out.push(i);
  }
  return out;
}

/**
 * For applying. The disclosure of the chosen facts, from the resume in the vault, making the
 * commitment first if there is none (kept in the vault before anything is returned). The root is
 * the one every other disclosure from this resume carries, until the resume changes or the worker
 * makes a new root. The facts are named by their words, as the page showed them: a fact no longer
 * in the resume (another tab changed it) refuses the whole choice as `changed_elsewhere`.
 */
export async function disclosureForApplication(deps: ResumeDeps, facts: readonly ResumeFact[]): Promise<{ ok: true; value: Shown } | { ok: false; reason: ShowRefusal }> {
  if (facts.length === 0) return { ok: false, reason: "nothing_chosen" };
  const read = await loadResume(deps.session);
  if (!read.ok) return read;
  if (placesOf(read.kept, facts) === null) return { ok: false, reason: "changed_elsewhere" };
  const prepared = await editResume(deps, read.kept.facts, { kind: "prepare" });
  if (!prepared.ok) return prepared;
  const chosen = placesOf(prepared.kept, facts);
  if (chosen === null) return { ok: false, reason: "changed_elsewhere" };
  return showKept(prepared.kept, chosen);
}
