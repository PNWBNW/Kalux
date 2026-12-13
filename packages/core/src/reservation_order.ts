// ---------------------------------------------------------------------------
// Every name the admin reserves on chain, in the order the admin sends them
// (docs/policy/RESERVED_NAMES.md, "Reserving the list").
//
// The names program refuses a reserved name exactly as written, and nothing
// else. The app's own words (reserved.ts) were refused by the app only, so
// anyone calling the program directly after registration opens could take
// "kalux", "support" or "verified". This list is what puts them on chain, once
// the admin sends it.
//
// THE ORDER
//   1. the app's own words: RESERVED_WORDS, then PRODUCT_SOUND_ALIKES;
//   2. the product's name with the seven impostor endings the business list
//      uses (BUSINESS_IMPOSTOR_SUFFIXES), with a hyphen ("kalux-support"),
//      then the same without it ("kaluxsupport");
//   3. the business list, in businessReservationOrder() order.
//   A name appears once, where it first comes. With 16 names a call, the
//   app's words fill the first batches, so they go in before any business
//   name does.
//
// The program takes a key for each name (a hash), not the name; turning a
// name into its key is packages/chain's job (`nameKey`, `reserveManyInputs`).
// ---------------------------------------------------------------------------

import { BUSINESS_IMPOSTOR_SUFFIXES, DEFAULT_RESERVATION_BATCH, businessReservationOrder, reservationBatches } from "./business_names";
import { isName } from "./names";
import { PRODUCT_NAME } from "./product";
import { PRODUCT_SOUND_ALIKES, RESERVED_WORDS } from "./reserved";
import { type Result, fail, ok } from "./result";

/** The product's name with each impostor ending, first with a hyphen, then without. */
export function productImpostorForms(): readonly string[] {
  const base = PRODUCT_NAME.toLowerCase();
  return [...BUSINESS_IMPOSTOR_SUFFIXES.map((s) => `${base}-${s}`), ...BUSINESS_IMPOSTOR_SUFFIXES.map((s) => `${base}${s}`)];
}

/**
 * The app's own words the admin reserves, in order: the reserved words, the sound-alikes of the
 * product's name, then the product's impostor forms. Each once; only valid names (the tests check
 * that every one is valid, so none is dropped).
 */
export function appReservedWords(): readonly string[] {
  return Object.freeze(unique([...RESERVED_WORDS, ...PRODUCT_SOUND_ALIKES, ...productImpostorForms()]).filter((n) => isName(n)));
}

let order: readonly string[] | null = null;

/**
 * Every name the admin reserves, in the order of the top of this file, each once. Frozen: the same
 * array is handed to every caller, and the batches and `checkReservationOrder` are read from it.
 */
export function appReservationOrder(): readonly string[] {
  if (!order) order = Object.freeze(unique([...appReservedWords(), ...businessReservationOrder()]));
  return order;
}

/** `appReservationOrder()` cut into batches of `size` names (16 unless told), the last possibly shorter. */
export function appReservationBatches(size: number = DEFAULT_RESERVATION_BATCH): Result<string[][], "bad_size"> {
  return reservationBatches(appReservationOrder(), size);
}

/** Why a list of names to reserve is not the one the app expects. */
export type ReservationOrderProblem =
  /** What was given is not a list of names (a malformed batch file, say). */
  | { readonly problem: "not_a_list" }
  /** A name appears twice (`name` is the second one). */
  | { readonly problem: "duplicate"; readonly name: string }
  /** A name no one can register, so reserving it does nothing (`name` is the first, as text). */
  | { readonly problem: "invalid_name"; readonly name: string }
  /** A name of the app's list is not in it (`name` is the first missing). */
  | { readonly problem: "missing"; readonly name: string }
  /** A name not on the app's list (`name` is the first). */
  | { readonly problem: "unexpected"; readonly name: string }
  /** A business name comes before one of the app's own words (`name` is that app word). */
  | { readonly problem: "app_word_late"; readonly name: string };

/**
 * Checks a list of names to reserve (a batch file read back, say) against the app's list: every
 * name valid and given once, nothing missing or added, and the app's own words before every
 * business name. Takes anything (parsed JSON, say) and refuses what is not a list. Gives the list
 * back when it holds.
 */
export function checkReservationOrder(given: unknown): Result<readonly string[], ReservationOrderProblem> {
  if (!Array.isArray(given)) return fail({ problem: "not_a_list" });
  const names = given as readonly string[];
  const seen = new Set<string>();
  for (const n of given as readonly unknown[]) {
    if (typeof n !== "string" || !isName(n)) return fail({ problem: "invalid_name", name: asText(n) });
    if (seen.has(n)) return fail({ problem: "duplicate", name: n });
    seen.add(n);
  }
  const expected = appReservationOrder();
  const wanted = new Set(expected);
  for (const n of expected) if (!seen.has(n)) return fail({ problem: "missing", name: n });
  for (const n of names) if (!wanted.has(n)) return fail({ problem: "unexpected", name: n });
  const app = new Set(appReservedWords());
  const firstBusiness = names.findIndex((n) => !app.has(n));
  if (firstBusiness >= 0) {
    const late = names.slice(firstBusiness).find((n) => app.has(n));
    if (late !== undefined) return fail({ problem: "app_word_late", name: late });
  }
  return ok(names);
}

const unique = (names: readonly string[]): string[] => [...new Set(names)];

/** Anything as text for a refusal; a value with no text form is named by its type. */
const asText = (value: unknown): string => {
  try {
    return String(value);
  } catch {
    return typeof value;
  }
};
