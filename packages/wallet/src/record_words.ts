// The plain reason for each refusal that only a write taking a record can get. Every one of them
// is decided before Shield is asked, so each ends by saying nothing was sent. A page may show
// these as they are or put its own words in their place; no other refusal has words here.

import type { Refusal } from "./send";

export const RECORD_REFUSAL_WORDS = {
  not_a_record: "This is not a record. A record starts with its owner and ends with its nonce, and every value in it is marked private or public. Nothing was sent.",
  wrong_record: "This is not the record this step takes: its members are not the ones the program gives that record. Nothing was sent.",
  record_not_owned: "This record belongs to another account, not the one connected in Shield. Nothing was sent.",
  private_fee_only: "A step that spends a record is paid with a private fee only, so the fee does not name the account. Nothing was sent.",
  more_than_one_record: "This step is listed as taking more than one record, and only one can be spent in a step. Nothing was sent.",
  another_program: "This step is listed as taking a record of another program, which it cannot spend. Nothing was sent.",
} as const;

/** The plain reason for a refusal about a record input, or null for any other refusal. */
export function recordRefusalWords(refusal: Refusal): string | null {
  switch (refusal.reason) {
    case "bad_input":
      return refusal.problem === "not_a_record" || refusal.problem === "wrong_record" ? RECORD_REFUSAL_WORDS[refusal.problem] : null;
    case "record_not_owned":
    case "private_fee_only":
      return RECORD_REFUSAL_WORDS[refusal.reason];
    case "bad_record_spec":
      return RECORD_REFUSAL_WORDS[refusal.problem];
    default:
      return null;
  }
}
