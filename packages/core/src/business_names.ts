// ---------------------------------------------------------------------------
// Names kept for well-known businesses and institutions: the list the admin
// reserves, and the app's look-alike check against it (docs/policy/RESERVED_NAMES.md).
//
// The list (business_list.ts) holds the forms people type for each
// organisation. The names program can refuse only an exact name, so the app
// also refuses a name that reads as one of them. The app's own words
// (reserved.ts) are checked first and keep their own rule.
//
// THE LIST THE PROGRAM SEES
//   Every valid form of every organisation, and for the sectors marked
//   imitated, the impostor forms: the first form (as people write it,
//   "wells-fargo") and every form without a hyphen ("wellsfargo"), each
//   followed by "-support", "-help", "-official", "-jobs", "-careers", "-hr"
//   or "-pay". Forms under three
//   characters are dropped (no such name can be registered); an impostor form
//   over 31 characters is dropped too.
//
// THE ORDER THE ADMIN RESERVES IT IN
//   1. the forms of the imitated sectors, sector by sector;
//   2. the forms of the other sectors, sector by sector;
//   3. the impostor forms, sector by sector.
//   Each sector's names are sorted, and a name appears once, where it first
//   comes. `reservationBatches` cuts the order into batches.
//
// THE LOOK-ALIKE RULE (the app only; the program enforces exact names)
//   Names are folded as in reserved.ts (hyphens out, digits as the letters
//   they look like, "rn" as m, "vv" as w, a letter repeated in a row kept
//   once), with one step more for forms of five folded letters or more: "l"
//   and "i" count as one letter, because they look alike in many fonts
//   ("linkedln"). A form that folds to under five letters is compared by its
//   light form instead, which keeps repeated letters and l apart from i
//   ("shel" and "deli" are free next to "shell" and "dell"; "she11" is not).
//
//   A form of the list is "coined" unless the list marks it "~" (an ordinary
//   word, place or name, such as "apple", "delta" or "four-seasons") or it
//   folds to under five letters. A name is refused when:
//     a. it is a name of the list exactly;
//     b. the whole name folds equal to a form ("app1e", "pay-pal", "chasse");
//     c. the whole name is a coined form of seven folded letters or more
//        with two neighbouring letters swapped ("micorsoft");
//     d. it is a form with only impostor words around it: at least one
//        strong word, or two service words that say as much
//        ("chase-helpline", "delta-careers", "official-target",
//        "applepayhelp", "amazon-customer-service"), or, for a form not
//        marked "~", a service word ("usps-tracking", "walmart-online");
//        filler words never count alone ("the-target", "abc-inc"). See
//        IMPOSTOR_WORDS. A form under five letters is found when the words
//        stand as whole parts ("irs-refund"), or when strong words are
//        written after it and it is spelled letter for letter
//        ("irsrefund"); words written before it are not read, so
//        "helping" is not "help" and "ing";
//     e. a run of its whole parts, not the whole name, folds equal to a
//        coined form of an imitated sector ("paypal-refunds",
//        "my-coin-base"), unless a part is a trade word (TRADE_WORDS:
//        "iphone-repair", "medicare-advisors").
//   So a bare word that is a famous brand is taken whole ("apple", "target",
//   "delta"), and any honest addition leaves it free ("apple-orchard-farm",
//   "target-practice-range", "delta-plumbing").
//
//   What the rule still refuses that a fair business might want: a run of
//   parts that spells a coined brand of an imitated sector with no trade
//   word ("linked-in-heart-counseling", "key-bank-street-cafe"), a "~"
//   brand beside a strong word ("visa-help-center"), a bare word that folds
//   equal to a form ("goggle" is google, "chasse" is chase, "mig" is mi6),
//   and a coined brand as a part with service words ("walmart-online"). Ordinary words one letter away
//   from a brand stay free ("energy" beside "entergy", "general" beside
//   "generali"): an English word list was run through the rule to find them,
//   and brands that are ordinary words are marked "~".
// ---------------------------------------------------------------------------

import { BUSINESS_SECTORS, type BusinessSector } from "./business_list";
import { MIN_NAME_LENGTH, isName } from "./names";
import { type Result, fail, ok } from "./result";
import { foldName, foldRepeatsFirst, lightFold, oneSwap, reservedMatch, withoutEdgeDigits } from "./reserved";

/** The endings added to each name of an imitated sector, in the forms impostors use. */
export const BUSINESS_IMPOSTOR_SUFFIXES: readonly string[] = ["support", "help", "official", "jobs", "careers", "hr", "pay"];

/** How many names one reservation batch holds unless told otherwise. The names program decides its own batch size. */
export const DEFAULT_RESERVATION_BATCH = 16;

/** The shortest folded form counted as coined; shorter forms are compared whole only. */
export const COINED_MIN_LENGTH = 5;
/** The shortest folded coined form for which two neighbouring letters swapped still count as near. */
export const COINED_NEAR_MIN_LENGTH = 7;

/**
 * Words that, around a name of the list, say the account speaks for that business, in three
 * strengths. A name made of a form and these words only is refused when one of them is strong, or
 * when one is a service word and the form is not marked "~" ("usps-tracking", "walmart-online").
 * A "~" form needs a strong word ("delta-services" stays free, "delta-careers" does not), and
 * filler words alone never count ("the-target", "abc-inc"). Strong prefixes come before the form,
 * strong suffixes after it; service and filler words may stand on either side.
 */
export const IMPOSTOR_WORDS = {
  strongSuffixes: [
    "support",
    "help",
    "helpdesk",
    "helpline",
    "hotline",
    "official",
    "jobs",
    "job",
    "careers",
    "career",
    "hiring",
    "recruiting",
    "hr",
    "pay",
    "payment",
    "payments",
    "login",
    "signin",
    "verify",
    "verification",
    "refund",
    "refunds",
    "billing",
    "payroll",
    "account",
    "accounts",
    "fraud",
    "secure",
    "recruiter",
    "recruiters",
    "recruitment",
    "giveaway",
    "prize",
    "giftcard",
    "giftcards",
    "dispute",
    "unlock",
    "suspended",
    "alert",
    "alerts",
  ],
  strongPrefixes: ["official", "support", "help", "login", "verify"],
  /** Two service words that together say as much as a strong word; they count on either side. */
  strongPhrases: ["customer-service", "customer-services", "customer-care", "gift-card", "gift-cards"],
  service: ["customer", "customers", "service", "services", "center", "centre", "desk", "team", "care", "online", "app", "delivery", "tracking", "security", "claims", "rewards", "wallet", "tax", "gov", "package"],
  filler: ["us", "usa", "inc", "hq", "my", "the", "real", "your", "our"],
} as const;

/**
 * Words of a trade that works on a brand's goods or knows its rules ("toyota-repair",
 * "shopify-developer", "medicare-advisors"). A name with one of these as a whole part is not refused
 * for holding a coined brand as a run of its parts (rule e); impostor words still count (rule d).
 */
export const TRADE_WORDS: readonly string[] = [
  "repair", "repairs", "parts", "specialist", "specialists", "detailing", "mechanic", "mechanics", "garage", "bodyshop",
  "installer", "installers", "dealer", "dealers", "reseller", "resellers", "rentals", "developer", "developers",
  "agency", "bookkeeping", "bookkeeper", "advisor", "advisors", "adviser", "advisers", "planning", "lawyer", "lawyers",
  "attorney", "attorneys", "law",
];

/** What the app found: the name of the list it is, or the one it reads too close to (`exact` false). */
export type BusinessMatch = { readonly entry: string; readonly exact: boolean };

/** One form of an organisation as the list gives it. */
export type BusinessForm = { readonly form: string; readonly common: boolean; readonly sector: string };

/** Each organisation's forms, in list order. */
function organisations(sector: BusinessSector): BusinessForm[][] {
  return sector.organisations.map((line) => {
    const raw = line.split(" ").filter((f) => f.length > 0);
    // A form that folds the same as a "~" form of its organisation is common too ("bestbuy" beside "~best-buy").
    const commonFolds = new Set(raw.filter((f) => f.startsWith("~")).map((f) => foldName(f.slice(1))));
    return raw.map((f) => {
      const form = f.replace(/^~/, "");
      return { form, common: f.startsWith("~") || commonFolds.has(foldName(form)), sector: sector.key };
    });
  });
}

/**
 * The impostor forms of one organisation, valid names only: built on its first form (the name as
 * people write it, "wells-fargo") and on every form without a hyphen ("wellsfargo").
 */
function impostorForms(org: readonly BusinessForm[]): string[] {
  const bases = [...new Set([...org.slice(0, 1), ...org.filter((f) => !f.form.includes("-"))].map((f) => f.form))];
  return bases.flatMap((b) => BUSINESS_IMPOSTOR_SUFFIXES.map((s) => `${b}-${s}`)).filter((n) => isName(n));
}

type Built = {
  readonly order: readonly string[];
  readonly sorted: readonly string[];
  readonly dropped: readonly string[];
  readonly counts: readonly BusinessSectorCount[];
  readonly forms: readonly BusinessForm[];
};

/** How many names a sector puts on the list: its own forms and its impostor forms, each counted where it first appears. */
export type BusinessSectorCount = { readonly sector: string; readonly label: string; readonly organisations: number; readonly forms: number; readonly impostor: number };

let built: Built | null = null;

function build(): Built {
  if (built) return built;
  const seen = new Set<string>();
  const dropped: string[] = [];
  const forms: BusinessForm[] = [];
  const base = new Map<string, string[]>();
  const impostor = new Map<string, string[]>();
  for (const sector of BUSINESS_SECTORS) {
    const own: string[] = [];
    const extra: string[] = [];
    for (const org of organisations(sector)) {
      for (const f of org) {
        forms.push(f);
        if (f.form.length < MIN_NAME_LENGTH) dropped.push(f.form);
        else own.push(f.form);
      }
      if (sector.imitated) extra.push(...impostorForms(org));
    }
    base.set(sector.key, own.sort());
    impostor.set(sector.key, extra.sort());
  }
  const order: string[] = [];
  const counted = new Map<string, { forms: number; impostor: number }>(BUSINESS_SECTORS.map((s) => [s.key, { forms: 0, impostor: 0 }]));
  const take = (key: string, names: readonly string[], kind: "forms" | "impostor") => {
    for (const n of names) {
      if (seen.has(n)) continue;
      seen.add(n);
      order.push(n);
      const c = counted.get(key);
      if (c) c[kind]++;
    }
  };
  for (const s of BUSINESS_SECTORS) if (s.imitated) take(s.key, base.get(s.key) ?? [], "forms");
  for (const s of BUSINESS_SECTORS) if (!s.imitated) take(s.key, base.get(s.key) ?? [], "forms");
  for (const s of BUSINESS_SECTORS) take(s.key, impostor.get(s.key) ?? [], "impostor");
  const counts = BUSINESS_SECTORS.map((s) => {
    const c = counted.get(s.key) ?? { forms: 0, impostor: 0 };
    return { sector: s.key, label: s.label, organisations: s.organisations.length, forms: c.forms, impostor: c.impostor };
  });
  // Frozen, each list and each entry: the same values are handed to every caller, so one caller's
  // change must never reach the next (or the reservation order the admin sends).
  built = Object.freeze({
    order: Object.freeze(order),
    sorted: Object.freeze([...order].sort()),
    dropped: Object.freeze(dropped),
    counts: Object.freeze(counts.map((c) => Object.freeze(c))),
    forms: Object.freeze(forms.map((f) => Object.freeze(f))),
  });
  return built;
}

/** Every name kept for a business, sorted, each once. */
export const reservedBusinessNames = (): readonly string[] => build().sorted;

/** The same names in the order the admin reserves them (see the top of this file). */
export const businessReservationOrder = (): readonly string[] => build().order;

/** Forms the list gives that are too short to be a name, so never reserved. */
export const droppedBusinessForms = (): readonly string[] => build().dropped;

/** How many names each sector puts on the list. */
export const businessNameCounts = (): readonly BusinessSectorCount[] => build().counts;

/** Every form of every organisation as the list gives it, with its "~" mark as `common`. */
export const businessForms = (): readonly BusinessForm[] => build().forms;

/** Cuts names into batches of `size` (16 unless told), in order; the last may be shorter. */
export function reservationBatches(names: readonly string[], size: number = DEFAULT_RESERVATION_BATCH): Result<string[][], "bad_size"> {
  if (!Number.isSafeInteger(size) || size < 1) return fail("bad_size");
  const out: string[][] = [];
  for (let i = 0; i < names.length; i += size) out.push(names.slice(i, i + size));
  return ok(out);
}

// --- The look-alike check -------------------------------------------------

/** A letter repeated in a row, kept once. */
const once = (s: string): string => s.replace(/(.)\1+/g, "$1");
/** "l" and "i" as one letter. */
const iForL = (s: string): string => s.replaceAll("l", "i");

type Forms = { readonly light: string; readonly folded: readonly string[] };
type Target = { readonly word: string; readonly common: boolean; readonly coined: boolean; readonly light: string; readonly folded: string; readonly sector: string };

/** How strongly the words around a form say the account speaks for its business. */
type Strength = 0 | 1 | 2;
const FILLER: Strength = 0;
const SERVICE: Strength = 1;
const STRONG: Strength = 2;

/** The forms a text is compared by: as it is and without digits at either end, folded both ways. */
function formsOf(text: string): Forms[] {
  const texts = [text];
  const trimmed = withoutEdgeDigits(text);
  if (trimmed.length > 0 && trimmed !== text) texts.push(trimmed);
  return texts.map((t) => ({
    light: lightFold(t),
    folded: [...new Set([iForL(foldName(t)), iForL(foldRepeatsFirst(t, "l"))])],
  }));
}

function targetOf(f: BusinessForm): Target {
  const folded = iForL(foldName(f.form));
  return { word: f.form, common: f.common, coined: !f.common && folded.length >= COINED_MIN_LENGTH, light: lightFold(f.form), folded, sector: f.sector };
}

type Index = {
  readonly exact: ReadonlySet<string>;
  /** Targets of five folded letters or more, by folded form. */
  readonly byFolded: ReadonlyMap<string, Target>;
  /** Shorter targets, by light form. */
  readonly byLight: ReadonlyMap<string, Target>;
  /** Coined targets of seven folded letters or more, by folded length, for the swap in rule c. */
  readonly longCoined: ReadonlyMap<number, readonly Target[]>;
  readonly words: { readonly suffixes: readonly (readonly [string, Strength])[]; readonly prefixes: readonly (readonly [string, Strength])[] };
  /** Impostor words that are whole hyphen parts, by light form; phrases by their parts written together. */
  readonly partWords: { readonly suffixes: ReadonlyMap<string, Strength>; readonly prefixes: ReadonlyMap<string, Strength> };
  /** The sectors whose names impostors use most (`imitated` in the list). */
  readonly imitated: ReadonlySet<string>;
  readonly trade: ReadonlySet<string>;
};

let index: Index | null = null;

function indexOf(): Index {
  if (index) return index;
  const byFolded = new Map<string, Target>();
  const byLight = new Map<string, Target>();
  const longCoined = new Map<number, Target[]>();
  for (const f of businessForms()) {
    const t = targetOf(f);
    if (t.folded.length >= COINED_MIN_LENGTH) {
      // A coined form wins a tie, so the parts rule finds it.
      const had = byFolded.get(t.folded);
      if (!had || (!had.coined && t.coined)) byFolded.set(t.folded, t);
    } else if (!byLight.has(t.light)) byLight.set(t.light, t);
    if (t.coined && t.folded.length >= COINED_NEAR_MIN_LENGTH) {
      const list = longCoined.get(t.folded.length) ?? [];
      list.push(t);
      longCoined.set(t.folded.length, list);
    }
  }
  const fold = (w: string) => lightFold(w);
  const either = [
    ...IMPOSTOR_WORDS.strongPhrases.map((w) => [fold(w), STRONG] as const),
    ...IMPOSTOR_WORDS.service.map((w) => [fold(w), SERVICE] as const),
    ...IMPOSTOR_WORDS.filler.map((w) => [fold(w), FILLER] as const),
  ];
  const suffixes = [...IMPOSTOR_WORDS.strongSuffixes.map((w) => [fold(w), STRONG] as const), ...either];
  const prefixes = [...IMPOSTOR_WORDS.strongPrefixes.map((w) => [fold(w), STRONG] as const), ...either];
  // The first strength given to a word wins, so a strong word is never read as a weaker one.
  const byWord = (list: readonly (readonly [string, Strength])[]) => {
    const m = new Map<string, Strength>();
    for (const [w, k] of list) if (!m.has(w)) m.set(w, k);
    return m;
  };
  index = {
    exact: new Set(reservedBusinessNames()),
    byFolded,
    byLight,
    longCoined,
    words: { suffixes, prefixes },
    partWords: { suffixes: byWord(suffixes), prefixes: byWord(prefixes) },
    imitated: new Set(BUSINESS_SECTORS.filter((s) => s.imitated).map((s) => s.key)),
    trade: new Set(TRADE_WORDS),
  };
  return index;
}

/** The target a text's forms fold equal to, or null. `coinedOnly` leaves out "~" forms and short ones. */
function equalTarget(forms: readonly Forms[], ix: Index, coinedOnly: boolean): Target | null {
  for (const f of forms) {
    for (const folded of f.folded) {
      const t = ix.byFolded.get(folded);
      if (t && (!coinedOnly || t.coined)) return t;
    }
    if (!coinedOnly) {
      const t = ix.byLight.get(f.light);
      if (t) return t;
    }
  }
  return null;
}

/** The long coined target a text's forms are two neighbouring letters swapped from, or null. */
function nearTarget(forms: readonly Forms[], ix: Index): Target | null {
  for (const f of forms)
    for (const folded of f.folded)
      for (const t of ix.longCoined.get(folded.length) ?? []) if (oneSwap(folded, t.folded)) return t;
  return null;
}

/**
 * What is left of a light form once impostor words are taken from either end, with the strongest
 * word taken. `endsOnly` is true when every word was taken from the end, as in "irsrefund".
 */
function cores(light: string, ix: Index): { core: string; strength: Strength; endsOnly: boolean }[] {
  const out: { core: string; strength: Strength; endsOnly: boolean }[] = [];
  const walk = (s: string, strength: Strength, endsOnly: boolean, depth: number) => {
    if (depth > 0) out.push({ core: s, strength, endsOnly });
    if (depth >= 4) return;
    for (const [w, k] of ix.words.suffixes) if (s.length > w.length + 1 && s.endsWith(w)) walk(s.slice(0, -w.length), Math.max(strength, k) as Strength, endsOnly, depth + 1);
    for (const [w, k] of ix.words.prefixes) if (s.length > w.length + 1 && s.startsWith(w)) walk(s.slice(w.length), Math.max(strength, k) as Strength, false, depth + 1);
  };
  walk(light, FILLER, true, 0);
  return out;
}

/**
 * What is left of a name once impostor words standing as whole parts are taken from either end,
 * with the strongest word taken, as light forms. Unlike `cores`, a word is taken only at a hyphen,
 * so a short form is found ("irs-refund") without reading "accounting" as "account" and "ing".
 */
function partCores(parts: readonly string[], ix: Index): { core: string; strength: Strength }[] {
  const out: { core: string; strength: Strength }[] = [];
  const walk = (from: number, to: number, strength: Strength, depth: number) => {
    if (depth > 0) out.push({ core: parts.slice(from, to).join(""), strength });
    if (depth >= 4) return;
    // One whole part, or two ("customer-service"), as long as one part is left.
    for (const n of [1, 2]) {
      if (to - from <= n) break;
      const last = ix.partWords.suffixes.get(parts.slice(to - n, to).join(""));
      if (last !== undefined) walk(from, to - n, Math.max(strength, last) as Strength, depth + 1);
      const first = ix.partWords.prefixes.get(parts.slice(from, from + n).join(""));
      if (first !== undefined) walk(from + n, to, Math.max(strength, first) as Strength, depth + 1);
    }
  };
  walk(0, parts.length, FILLER, 0);
  return out;
}

/** The target a light core stands for: folded equal for five letters or more, light equal below. */
function coreTarget(core: string, ix: Index): Target | null {
  return ix.byFolded.get(iForL(once(core))) ?? ix.byLight.get(core) ?? null;
}

/** The target a light core stands for, among forms of five folded letters or more only. */
function longCoreTarget(core: string, ix: Index): Target | null {
  return ix.byFolded.get(iForL(once(core))) ?? null;
}

/**
 * The short form not marked "~" that a light core is, letter for letter ("irs" in "irsrefund"), or
 * null. No digit is read as a letter here: "misprize" is a word, not "mi5" and "prize".
 */
function shortCoinedTarget(core: string, ix: Index): Target | null {
  const t = ix.byLight.get(core);
  return t && !t.common && t.word.replaceAll("-", "") === core ? t : null;
}

/**
 * The name of the list that `name` is, or reads too close to, or null when it is free of them all.
 * Takes the name as stored (see `names.ts`). The rule is at the top of this file.
 */
export function businessMatch(name: string): BusinessMatch | null {
  const ix = indexOf();
  if (ix.exact.has(name)) return { entry: name, exact: true };

  const whole = formsOf(name);
  const equal = equalTarget(whole, ix, false) ?? nearTarget(whole, ix);
  if (equal) return { entry: equal.word, exact: false };

  const counts = (strength: Strength, t: Target | null): t is Target => t !== null && (strength === STRONG || (strength === SERVICE && !t.common));
  for (const f of whole)
    for (const { core, strength, endsOnly } of cores(f.light, ix)) {
      // A short form is found written together with strong words after it only ("irsrefund",
      // "hsbcsupport"); before it, too many words begin with one ("helping" is help and ing).
      const t = longCoreTarget(core, ix) ?? (strength === STRONG && endsOnly ? shortCoinedTarget(core, ix) : null);
      if (counts(strength, t)) return { entry: t.word, exact: false };
    }

  const parts = name.split("-").filter((p) => p.length > 0);
  for (const text of new Set([name, withoutEdgeDigits(name)])) {
    const lightParts = text.split("-").filter((p) => p.length > 0).map((p) => lightFold(p));
    for (const { core, strength } of partCores(lightParts, ix)) {
      const t = coreTarget(core, ix);
      if (counts(strength, t)) return { entry: t.word, exact: false };
    }
  }
  // Rule e: only for the sectors impostors use, and not when the name names a trade.
  if (!parts.some((p) => ix.trade.has(p)))
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j <= parts.length; j++) {
        if (j - i === parts.length) continue;
        const run = formsOf(parts.slice(i, j).join("-"));
        const t = equalTarget(run, ix, true);
        if (t && ix.imitated.has(t.sector)) return { entry: t.word, exact: false };
      }

  return null;
}

export const isBusinessName = (name: string): boolean => businessMatch(name) !== null;

/** Why the app refuses a name: one of its own words (reserved.ts), or a name kept for a business. */
export type NameRefusal =
  | { readonly reason: "app"; readonly word: string; readonly exact: boolean }
  | { readonly reason: "business"; readonly word: string; readonly exact: boolean };

/**
 * Whether the app refuses `name`, and why: its own words first (reserved.ts, unchanged), then the
 * names kept for businesses. Null when the name is free of both. Whether it is free on the chain is
 * a separate question.
 */
export function nameRefusal(name: string): NameRefusal | null {
  const word = reservedMatch(name);
  if (word !== null) return { reason: "app", word, exact: word === name };
  const business = businessMatch(name);
  if (business !== null) return { reason: "business", word: business.entry, exact: business.exact };
  return null;
}
