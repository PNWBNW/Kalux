// ---------------------------------------------------------------------------
// A customer's request for work to be done. On the board a request is public:
// anyone can read its words, field and area, and only a business in its field
// can answer (Joshua, 2026-12-04: names are free in any field, so no key could
// keep a field's readers to its real businesses). For something sensitive the
// customer sends the same request privately, as a sealed letter to each
// business they pick (docs/PRIVACY_MODEL.md). The customer's identity is not
// part of the request.
// ---------------------------------------------------------------------------

import { type Checked, type Problem, checked, isRecord } from "./result";
import { type TextRule, cleanBlock, cleanLine, textProblems } from "./text";
import { FIELDS_OF_WORK, type FieldOfWork } from "./vocabulary";

export const REQUEST_TEXT_LIMITS = { title: 120, area: 120, description: 1_500 } as const;

export const REQUEST_TEXT_RULES: Readonly<Record<"title" | "area" | "description", TextRule>> = {
  title: { maxBytes: REQUEST_TEXT_LIMITS.title, required: true, multiline: false },
  area: { maxBytes: REQUEST_TEXT_LIMITS.area, required: true, multiline: false },
  description: { maxBytes: REQUEST_TEXT_LIMITS.description, required: true, multiline: true },
};

export type CustomerRequest = {
  /** One line on what needs doing. */
  readonly title: string;
  /** The one field of work whose businesses may read it. */
  readonly fieldOfWork: Exclude<FieldOfWork, "none">;
  /** Where the work is: a town or a neighbourhood, never a street address. */
  readonly area: string;
  readonly description: string;
};

export type RequestInput = { readonly title?: unknown; readonly fieldOfWork?: unknown; readonly area?: unknown; readonly description?: unknown };

export type RequestField = "title" | "fieldOfWork" | "area" | "description";

export function validateRequest(raw: RequestInput): Checked<CustomerRequest, RequestField> {
  const input: RequestInput = isRecord(raw) ? raw : {};
  const title = typeof input.title === "string" ? cleanLine(input.title) : input.title;
  const area = typeof input.area === "string" ? cleanLine(input.area) : input.area;
  const description = typeof input.description === "string" ? cleanBlock(input.description) : input.description;
  const problems: Problem<RequestField>[] = [
    ...textProblems("title", "The title", title, REQUEST_TEXT_RULES.title),
    ...textProblems("area", "The area", area, REQUEST_TEXT_RULES.area),
    ...textProblems("description", "The description", description, REQUEST_TEXT_RULES.description),
  ];
  if (!FIELDS_OF_WORK.isKey(input.fieldOfWork) || input.fieldOfWork === "none")
    problems.push({ field: "fieldOfWork", code: "not_in_list", message: "Choose the one field of work that may read this request." });
  return checked(problems, () => ({
    title: title as string,
    fieldOfWork: input.fieldOfWork as CustomerRequest["fieldOfWork"],
    area: area as string,
    description: description as string,
  }));
}
