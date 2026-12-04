// ---------------------------------------------------------------------------
// Names nobody may take, and names that look like another.
//
// The point is that nobody can pose as the app or its staff. The app refuses
// to register a reserved name and never shows one as trusted.
//
// Both checks compare a "folded" form of the two names, in which characters
// that look alike are made the same:
//
//   1. hyphens are removed                       kalux-team    -> kaluxteam
//   2. digits become the letter they look like   0 o, 1 l or i, 2 z, 3 e, 4 a, 5 s, 6 g, 7 t, 8 b, 9 g
//   3. letter pairs that look like one letter    "rn" -> m, "vv" -> w
//   4. a letter repeated in a row is kept once   kaaluxx      -> kalux
//
// The digit 1 looks like both l and i, so a name with a 1 in it is folded
// twice, once each way, and either form counts.
//
// A folded form is "near" a target when it is equal to it or, for a target of
// at least five letters, one letter away by a letter dropped or added, or two
// neighbours swapped. Shorter targets need an exact match, or "steam" would
// be a near-miss of "team". A name is also compared with its digits at either end removed, so
// "kalux1" and "2admin" are caught.
//
// A name is reserved when:
//   - it is near a reserved word;
//   - it is near two reserved words written together ("support-team");
//   - its folded form contains the product's name, or one of its parts
//     between hyphens is near the product's name or a sound-alike of it
//     ("kalux-support", "my-ka1ux", "kalx-help", "calux").
//
// Containment applies to the product's name only. "hewn" is also a word
// ("hand-hewn-tables" is a fair business name), and "team" or "help" sit
// inside many fair names, so for every other word only the whole name counts.
// ---------------------------------------------------------------------------

import { PRODUCT_NAME } from "./product";

/** The words, as typed, that nobody may register. The product's own name is first. */
export const RESERVED_WORDS: readonly string[] = [
  PRODUCT_NAME.toLowerCase(),
  "hewn",
  "admin",
  "administrator",
  "support",
  "help",
  "helpdesk",
  "official",
  "security",
  "team",
  "staff",
  "moderator",
  "system",
  "root",
  "wallet",
  "shield",
  "aleo",
  "provable",
  "verified",
  "verify",
  "safety",
  "abuse",
  "noreply",
];

/** Spellings of the product's name that sound like it, reserved and refused as a part of a name too. */
export const PRODUCT_SOUND_ALIKES: readonly string[] = ["calux", "kaluks", "kalucks", "qalux"];

const DIGIT_LOOKS: Readonly<Record<string, string>> = { "0": "o", "2": "z", "3": "e", "4": "a", "5": "s", "6": "g", "7": "t", "8": "b", "9": "g" };

/**
 * The folded form described above, with the digit 1 read as `one` ("l" unless told "i").
 * Works on any ASCII text; other characters pass through as they are.
 */
export function foldName(name: string, one: "l" | "i" = "l"): string {
  let s = name.toLowerCase().replaceAll("-", "");
  s = s.replace(/[0-9]/g, (d) => (d === "1" ? one : (DIGIT_LOOKS[d] ?? d)));
  s = s.replaceAll("rn", "m").replaceAll("vv", "w");
  let out = "";
  for (const c of s) if (out.at(-1) !== c) out += c;
  return out;
}

/** The name with any digits at its start and end removed. */
const withoutEdgeDigits = (name: string): string => name.replace(/^[0-9-]+/, "").replace(/[0-9-]+$/, "");

/** Whether `longer` is `shorter` with one character added. */
function oneAdded(longer: string, shorter: string): boolean {
  if (longer.length !== shorter.length + 1) return false;
  let i = 0;
  while (i < shorter.length && longer[i] === shorter[i]) i++;
  return longer.slice(i + 1) === shorter.slice(i);
}

/** Whether `a` is `b` with two neighbouring characters swapped. */
function oneSwap(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/** The shortest folded form for which a dropped letter or a swap still counts as near. */
export const NEAR_MIN_LENGTH = 5;

/** Whether a folded form is near a folded target, as described above. */
export function nearFolded(form: string, target: string): boolean {
  if (form === target) return true;
  if (target.length < NEAR_MIN_LENGTH) return false;
  return oneAdded(form, target) || oneAdded(target, form) || oneSwap(form, target);
}

/** The folded forms a name is compared by: as it is and without edge digits, each with 1 read as l and as i. */
const candidates = (name: string): string[] => {
  const texts = [name];
  const trimmed = withoutEdgeDigits(name);
  if (trimmed.length > 0 && trimmed !== name) texts.push(trimmed);
  const forms = texts.flatMap((t) => [foldName(t, "l"), foldName(t, "i")]);
  return [...new Set(forms)];
};

const FOLDED_WORDS = RESERVED_WORDS.map((word) => ({ word, folded: foldName(word) }));
const FOLDED_PAIRS = RESERVED_WORDS.flatMap((a) => RESERVED_WORDS.map((b) => ({ word: `${a}-${b}`, folded: foldName(a + b) })));
const PRODUCT_FOLDED = foldName(PRODUCT_NAME);
const PRODUCT_PARTS = [PRODUCT_NAME.toLowerCase(), ...PRODUCT_SOUND_ALIKES].map((word) => ({ word, folded: foldName(word) }));

/**
 * The reserved word a name stands too close to, or null when it is free of them all.
 * Takes the name as stored (see `names.ts`); other text is folded the same way.
 */
export function reservedMatch(name: string): string | null {
  const forms = candidates(name);
  for (const form of forms) {
    for (const { word, folded } of FOLDED_WORDS) if (nearFolded(form, folded)) return word;
    for (const { word, folded } of FOLDED_PAIRS) if (form === folded) return word;
    if (form.includes(PRODUCT_FOLDED)) return PRODUCT_NAME.toLowerCase();
  }
  for (const part of name.split("-")) {
    if (part.length === 0) continue;
    for (const form of candidates(part)) {
      for (const { word, folded } of PRODUCT_PARTS) if (nearFolded(form, folded)) return word;
    }
  }
  return null;
}

export const isReservedName = (name: string): boolean => reservedMatch(name) !== null;

/**
 * Whether `name` looks like `trusted` without being it: digits for letters,
 * doubled or dropped letters, swapped neighbours, added hyphens, or digits
 * added at either end. The same name is not a look-alike of itself.
 */
export function isLookAlike(name: string, trusted: string): boolean {
  if (name === trusted) return false;
  const target = foldName(trusted);
  return candidates(name).some((form) => nearFolded(form, target));
}

/** The first of `trusted` that `name` looks like, or null. */
export function lookAlikeOf(name: string, trusted: readonly string[]): string | null {
  for (const t of trusted) if (isLookAlike(name, t)) return t;
  return null;
}
