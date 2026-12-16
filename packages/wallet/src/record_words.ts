// The plain reason for each refusal that only a write taking a record, or one held to a private
// fee, can get. Every one of them is decided before Shield is asked, so each ends by saying
// nothing was sent. A page may show these as they are or put its own words in their place; no
// other refusal has words here.

import type { InputProblem, RecordProblem } from "./inputs";
import type { Refusal } from "./send";

const RECORD_PROBLEMS: readonly InputProblem[] = ["not_a_record", "other_program", "other_record", "wrong_record", "spent", "same_record"] satisfies readonly RecordProblem[];
const isRecordProblem = (problem: InputProblem): problem is RecordProblem => RECORD_PROBLEMS.includes(problem);

export const RECORD_REFUSAL_WORDS = {
  not_a_record: "This is not a record as the wallet lists it: a record has a program, a name and its contents, which start with its owner and end with its nonce. Nothing was sent.",
  other_program: "This record belongs to another program than the one this step spends from. Nothing was sent.",
  other_record: "This is another kind of record than the one this step takes. Nothing was sent.",
  wrong_record: "This record's contents are not the ones the program gives that record. Nothing was sent.",
  spent: "The wallet says this record is already spent. Nothing was sent.",
  same_record: "The same record is given twice in one step, and a record can be spent only once. Nothing was sent.",
  record_not_owned: "This record belongs to another account, not the one connected in Shield. Nothing was sent.",
  private_fee_only: "This step is paid with a private fee only, so the fee does not name the account. Nothing was sent.",
  more_than_two_records: "This step is listed as taking more than two records, and at most two can be spent in a step. Nothing was sent.",
  another_program: "This step is listed as taking a record of another program, which it cannot spend. Nothing was sent.",
} as const;

/** The plain reason for a refusal about a record input or the private fee, or null for any other refusal. */
export function recordRefusalWords(refusal: Refusal): string | null {
  switch (refusal.reason) {
    case "bad_input":
      return isRecordProblem(refusal.problem) ? RECORD_REFUSAL_WORDS[refusal.problem] : null;
    case "record_not_owned":
    case "private_fee_only":
      return RECORD_REFUSAL_WORDS[refusal.reason];
    case "bad_record_spec":
      return RECORD_REFUSAL_WORDS[refusal.problem];
    default:
      return null;
  }
}
