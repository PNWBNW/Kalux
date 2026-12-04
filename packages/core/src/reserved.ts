// ---------------------------------------------------------------------------
// Names nobody may take, and names that look like another.
//
// The point is that nobody can pose as the app or its staff. The app refuses
// to register a reserved name, never shows one as trusted, and drops a hello
// or an application that gives one.
//
// Names are compared in a "folded" form, in which characters that look alike
// are made the same:
//
//   1. hyphens are removed                       kalux-team    -> kaluxteam
//   2. digits become the letter they look like   0 o, 1 l or i, 2 z, 3 e, 4 a, 5 s, 6 g, 7 t, 8 b, 9 g
//   3. letter pairs that look like one letter    "rn" -> m, "vv" -> w
//   4. a letter repeated in a row is kept once   kaaluxx      -> kalux
//
// The look-alike check between two names also folds each with step 4 before
// step 3, so a doubled "v" reads as one "v" as well as a "w" ("rivver" is
// near "river").
//
// The "light" form stops after step 3. The digit 1 looks like both l and i,
// so a name with a 1 in it is folded twice, once each way, and either form
// counts. A name is also compared with its digits at either end removed, so
// "kalux1" and "2admin" are found.
//
// How near counts as too near depends on the length of the target's folded
// form, because the shorter a word, the more fair words sit one letter from it:
//
//   under 5 letters   the light forms are equal (so "r00t" is "root", but
//                     "rot" is not: folding "root" whole gives "rot")
//   5 or 6 letters    equal folded forms, one letter added, or two
//                     neighbours swapped ("admins", "amdin"; not "amin",
//                     "sport" for "support", "walt" for "wallet")
//   7 or more         also one letter dropped or one put for another
//   the product name  any of those, a letter put for another only inside the
//                     word ("kalvx", "kelux"; not "kalua", a fair word)
//
// A name is reserved when:
//   - it is near a reserved word, or two reserved words written together;
//   - one of its parts between hyphens is near a claim word (a word that
//     says the account speaks for the app: "site-admin", "verified-pro"),
//     also with "the", "sys" or "site" in front ("sysadmin");
//   - every part is a reserved word or a filler word, and one is reserved
//     ("customer-support", "trust-and-safety", "help-center");
//   - one part holds the product's name, or a run of whole parts is near the
//     product's name or a sound-alike of it ("kalux-pro", "my-ka-lux",
//     "kalx-help", "calux"). The run must start and end on part boundaries,
//     so "alaska-luxury-homes" is free.
//
// Most reserved words count only as the whole name: "hewn" is also a word
// ("hand-hewn-tables" is a fair business name), and "security", "support"
// or "billing" sit in fair names of trades ("ace-security-services",
// "medical-billing"). Claim words count anywhere because no fair business
// is "verified" or "staff" of this app.
// ---------------------------------------------------------------------------

import { PRODUCT_NAME } from "./product";

/** The words, as typed, that nobody may register. The product's own name is first. */
export const RESERVED_WORDS: readonly string[] = [
  PRODUCT_NAME.toLowerCase(),
  "hewn",
  "admin",
  "administrator",
  "sysadmin",
  "support",
  "help",
  "helpdesk",
  "helpcenter",
  "info",
  "official",
  "security",
  "team",
  "staff",
  "moderator",
  "mod",
  "mods",
  "system",
  "root",
  "wallet",
  "shield",
  "aleo",
  "provable",
  "verified",
  "verify",
  "trust",
  "safety",
  "abuse",
  "noreply",
  "donotreply",
  "postmaster",
  "webmaster",
  "billing",
  "foundation",
];

/** Words that say an account speaks for the app. Refused as any part of a name, not only the whole. */
export const CLAIM_WORDS: readonly string[] = [
  "admin",
  "administrator",
  "sysadmin",
  "official",
  "verified",
  "verify",
  "moderator",
  "mod",
  "mods",
  "staff",
  "noreply",
  "postmaster",
  "webmaster",
];

/** Words that, beside a reserved word and nothing else, still read as the app's own account. */
export const FILLER_WORDS: readonly string[] = [
  "the",
  "a",
  "an",
  "and",
  "of",
  "our",
  "your",
  "my",
  "customer",
  "customers",
  "center",
  "centre",
  "desk",
  "teams",
  "only",
  "contact",
  "reply",
  "do",
  "not",
  "no",
  "dept",
  "department",
  "office",
];

/** Spellings of the product's name that sound like it, reserved and refused as a part of a name too. */
export const PRODUCT_SOUND_ALIKES: readonly string[] = ["calux", "kaluks", "kalucks", "qalux"];

/** Prefixes tried removed from a part before it is compared with the claim words. */
const CLAIM_PREFIXES = ["the", "sys", "site"] as const;

const DIGIT_LOOKS: Readonly<Record<string, string>> = { "0": "o", "2": "z", "3": "e", "4": "a", "5": "s", "6": "g", "7": "t", "8": "b", "9": "g" };

/** Steps 1 to 3 of the fold: hyphens out, digits as letters, look-alike pairs merged. */
export function lightFold(name: string, one: "l" | "i" = "l"): string {
  let s = name.toLowerCase().replaceAll("-", "");
  s = s.replace(/[0-9]/g, (d) => (d === "1" ? one : (DIGIT_LOOKS[d] ?? d)));
  return s.replaceAll("rn", "m").replaceAll("vv", "w");
}

/**
 * The folded form described above, with the digit 1 read as `one` ("l" unless told "i").
 * Works on any ASCII text; other characters pass through as they are.
 */
export function foldName(name: string, one: "l" | "i" = "l"): string {
  let out = "";
  for (const c of lightFold(name, one)) if (out.at(-1) !== c) out += c;
  return out;
}

/** The name with any digits at its start and end removed. */
export const withoutEdgeDigits = (name: string): string => name.replace(/^[0-9-]+/, "").replace(/[0-9-]+$/, "");

/** Whether `longer` is `shorter` with one character added. */
export function oneAdded(longer: string, shorter: string): boolean {
  if (longer.length !== shorter.length + 1) return false;
  let i = 0;
  while (i < shorter.length && longer[i] === shorter[i]) i++;
  return longer.slice(i + 1) === shorter.slice(i);
}

/** Whether `a` is `b` with two neighbouring characters swapped. */
export function oneSwap(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/** Whether `a` is `b` with one character put for another, at position `from` or later and before the last `fromEnd`. */
function oneSubstituted(a: string, b: string, from = 0, fromEnd = 0): boolean {
  if (a.length !== b.length || a === b) return false;
  let diffs = 0;
  let at = -1;
  for (let i = 0; i < a.length; i++)
    if (a[i] !== b[i]) {
      diffs++;
      at = i;
    }
  return diffs === 1 && at >= from && at < a.length - fromEnd;
}

/** The shortest folded form for which a dropped letter or a swap still counts as near, in look-alike checks. */
export const NEAR_MIN_LENGTH = 5;
/** The shortest folded reserved word for which a dropped or substituted letter counts as near. */
export const LOOSE_MIN_LENGTH = 7;

/**
 * Whether a folded form is near a folded target, for the look-alike checks
 * between two account names: equal, or for a target of at least five letters
 * one letter dropped, added, or two neighbours swapped. A warning costs
 * little, so this is looser than the reserved-name rule.
 */
export function nearFolded(form: string, target: string): boolean {
  if (form === target) return true;
  if (target.length < NEAR_MIN_LENGTH) return false;
  return oneAdded(form, target) || oneAdded(target, form) || oneSwap(form, target);
}

type Forms = { readonly folded: string; readonly light: string };
type Target = Forms & { readonly word: string };

const target = (word: string): Target => ({ word, folded: foldName(word), light: lightFold(word) });

/** Whether a name's forms are near a reserved word, by the rule for its length described above. */
function nearReserved(forms: Forms, t: Target): boolean {
  if (t.folded.length < NEAR_MIN_LENGTH) return forms.light === t.light;
  if (forms.folded === t.folded || oneAdded(forms.folded, t.folded) || oneSwap(forms.folded, t.folded)) return true;
  if (t.folded.length < LOOSE_MIN_LENGTH) return false;
  return oneAdded(t.folded, forms.folded) || oneSubstituted(forms.folded, t.folded);
}

const PRODUCT = target(PRODUCT_NAME.toLowerCase());

/** Whether a name's forms are near the product's name or a sound-alike of it. */
function nearProduct(forms: Forms): boolean {
  if (forms.folded === PRODUCT.folded || nearFolded(forms.folded, PRODUCT.folded)) return true;
  if (oneSubstituted(forms.folded, PRODUCT.folded, 1, 1)) return true;
  return SOUND_ALIKES.some((t) => nearFolded(forms.folded, t.folded));
}

/**
 * The forms a name is compared by: as it is and without edge digits, each with 1 read as l and as
 * i, and each folded both ways (pairs merged first, and repeats kept once first, so "vverify"
 * folds to "verify" as well as "werify"). The light form, for short words, is the same for both.
 */
const candidates = (name: string): Forms[] => {
  const texts = [name];
  const trimmed = withoutEdgeDigits(name);
  if (trimmed.length > 0 && trimmed !== name) texts.push(trimmed);
  const seen = new Set<string>();
  const out: Forms[] = [];
  for (const t of texts)
    for (const one of ["l", "i"] as const) {
      const light = lightFold(t, one);
      for (const folded of [foldName(t, one), foldRepeatsFirst(t, one)]) {
        const key = `${folded}/${light}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ folded, light });
        }
      }
    }
  return out;
};

const WORDS = RESERVED_WORDS.map(target);
const CLAIMS = CLAIM_WORDS.map(target);
const SOUND_ALIKES = PRODUCT_SOUND_ALIKES.map(target);
const FILLERS = new Set(FILLER_WORDS);
const FOLDED_PAIRS = RESERVED_WORDS.flatMap((a) => RESERVED_WORDS.map((b) => ({ word: `${a}-${b}`, folded: foldName(a + b) })));

/** The first target a text's forms are near, or null. */
const nearAny = (text: string, targets: readonly Target[]): string | null => {
  for (const forms of candidates(text)) for (const t of targets) if (nearReserved(forms, t)) return t.word;
  return null;
};

/** The claim word a part says, also with a prefix such as "sys" removed, or null. */
function claimIn(part: string): string | null {
  const direct = nearAny(part, CLAIMS);
  if (direct) return direct;
  for (const prefix of CLAIM_PREFIXES) {
    if (part.length > prefix.length + 2 && part.startsWith(prefix)) {
      const found = nearAny(part.slice(prefix.length), CLAIMS);
      if (found) return found;
    }
  }
  return null;
}

/**
 * The reserved word a name stands too close to, or null when it is free of them all.
 * Takes the name as stored (see `names.ts`); other text is folded the same way.
 */
export function reservedMatch(name: string): string | null {
  const whole = nearAny(name, WORDS);
  if (whole) return whole;
  for (const forms of candidates(name)) for (const { word, folded } of FOLDED_PAIRS) if (forms.folded === folded) return word;

  const parts = name.split("-").filter((p) => p.length > 0);
  for (const part of parts) {
    const claim = claimIn(part);
    if (claim) return claim;
    if (candidates(part).some((forms) => forms.folded.includes(PRODUCT.folded))) return PRODUCT.word;
  }
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j <= parts.length; j++) {
      if (candidates(parts.slice(i, j).join("-")).some(nearProduct)) return PRODUCT.word;
    }

  if (parts.length > 1) {
    let found: string | null = null;
    const allStaff = parts.every((part) => {
      if (FILLERS.has(lightFold(part))) return true;
      const word = nearAny(part, WORDS);
      if (word && !found) found = word;
      return word !== null;
    });
    if (allStaff && found) return found;
  }
  return null;
}

export const isReservedName = (name: string): boolean => reservedMatch(name) !== null;

/**
 * The folded form with letters repeated in a row kept once before the pairs
 * of step 3 are merged. `foldName` merges first, so a doubled "v" becomes a
 * "w" ("rivver" folds to "riwer"); here "rivver" folds to "river".
 */
export function foldRepeatsFirst(name: string, one: "l" | "i"): string {
  let s = name.toLowerCase().replaceAll("-", "");
  s = s.replace(/[0-9]/g, (d) => (d === "1" ? one : (DIGIT_LOOKS[d] ?? d)));
  s = s.replace(/(.)\1+/g, "$1");
  return s.replaceAll("rn", "m").replaceAll("vv", "w").replace(/(.)\1+/g, "$1");
}

/**
 * Every folded form of a name for the look-alike check: both ways of reading
 * the digit 1, both orders of folding (pairs first, repeats first), and also
 * without digits at either end.
 */
function lookAlikeForms(name: string): Set<string> {
  const texts = [name];
  const trimmed = withoutEdgeDigits(name);
  if (trimmed.length > 0 && trimmed !== name) texts.push(trimmed);
  const out = new Set<string>();
  for (const t of texts)
    for (const one of ["l", "i"] as const) {
      out.add(foldName(t, one));
      out.add(foldRepeatsFirst(t, one));
    }
  return out;
}

/**
 * Whether two folded forms are near for the look-alike check: equal, or, when
 * the shorter has at least five letters, one letter added or dropped or two
 * neighbours swapped. It gives the same answer with its arguments swapped.
 */
function nearEitherWay(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < NEAR_MIN_LENGTH) return false;
  return oneAdded(a, b) || oneAdded(b, a) || oneSwap(a, b);
}

/**
 * Whether `name` looks like `trusted` without being it: digits for letters,
 * doubled or dropped letters, swapped neighbours, added hyphens, or digits
 * added at either end. Both names are folded every way `lookAlikeForms`
 * gives and compared by `nearEitherWay`, so the answer is the same whichever
 * of the two is changed. The same name is not a look-alike of itself.
 */
export function isLookAlike(name: string, trusted: string): boolean {
  if (name === trusted) return false;
  const targets = [...lookAlikeForms(trusted)];
  for (const form of lookAlikeForms(name)) if (targets.some((t) => nearEitherWay(form, t))) return true;
  return false;
}

/** The first of `trusted` that `name` looks like, or null. */
export function lookAlikeOf(name: string, trusted: readonly string[]): string | null {
  for (const t of trusted) if (isLookAlike(name, t)) return t;
  return null;
}
