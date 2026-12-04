// ---------------------------------------------------------------------------
// A business listing: what a business says about itself in the directory.
// Public. The business's name is not here: it is the name the account holds
// on the names registry, never text the listing claims.
// ---------------------------------------------------------------------------

import { type Checked, type Problem, checked, isRecord } from "./result";
import { type TextRule, cleanBlock, cleanLine, textProblems } from "./text";
import { FIELDS_OF_WORK, type FieldOfWork } from "./vocabulary";

export const LISTING_TEXT_LIMITS = { headline: 120, area: 120, description: 1_500 } as const;

export const LISTING_TEXT_RULES: Readonly<Record<"headline" | "area" | "description", TextRule>> = {
  headline: { maxBytes: LISTING_TEXT_LIMITS.headline, required: true, multiline: false },
  area: { maxBytes: LISTING_TEXT_LIMITS.area, required: true, multiline: false },
  description: { maxBytes: LISTING_TEXT_LIMITS.description, required: false, multiline: true },
};

export type BusinessListing = {
  /** One line on what the business does. */
  readonly headline: string;
  readonly fieldOfWork: Exclude<FieldOfWork, "none">;
  /** Where it works: a town, a county, "within 20 miles of ...". */
  readonly area: string;
  readonly description: string;
  readonly takingClients: boolean;
};

export type ListingInput = {
  readonly headline?: unknown;
  readonly fieldOfWork?: unknown;
  readonly area?: unknown;
  readonly description?: unknown;
  readonly takingClients?: unknown;
};

export type ListingField = "headline" | "fieldOfWork" | "area" | "description" | "takingClients";

export function validateListing(raw: ListingInput): Checked<BusinessListing, ListingField> {
  const input: ListingInput = isRecord(raw) ? raw : {};
  const headline = typeof input.headline === "string" ? cleanLine(input.headline) : input.headline;
  const area = typeof input.area === "string" ? cleanLine(input.area) : input.area;
  const description = typeof input.description === "string" ? cleanBlock(input.description) : (input.description ?? "");
  const problems: Problem<ListingField>[] = [
    ...textProblems("headline", "The headline", headline, LISTING_TEXT_RULES.headline),
    ...textProblems("area", "The area", area, LISTING_TEXT_RULES.area),
    ...textProblems("description", "The description", description, LISTING_TEXT_RULES.description),
  ];
  if (!FIELDS_OF_WORK.isKey(input.fieldOfWork) || input.fieldOfWork === "none")
    problems.push({ field: "fieldOfWork", code: "not_in_list", message: "Choose the field of work." });
  if (typeof input.takingClients !== "boolean")
    problems.push({ field: "takingClients", code: "required", message: "Say whether the business is taking clients." });
  return checked(problems, () => ({
    headline: headline as string,
    fieldOfWork: input.fieldOfWork as BusinessListing["fieldOfWork"],
    area: area as string,
    description: description as string,
    takingClients: input.takingClients as boolean,
  }));
}
