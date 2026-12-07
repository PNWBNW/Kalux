import { type OpportunityId, isOpportunityId } from "@kalux/core";
import { fragmentHref } from "../address/fragment";

// Where the opportunity pages live. Each needs an open account; posting, editing, closing and the
// business's own list need a business's. Editing and closing name the opportunity by its id after
// "#", read back through core's check before anything is read.

export const OPPORTUNITIES_PATHS = {
  home: "/opportunities/",
  new: "/opportunities/new/",
  edit: "/opportunities/edit/",
  close: "/opportunities/close/",
  yours: "/opportunities/yours/",
  sent: "/opportunities/sent/",
  received: "/opportunities/responses/",
  private: "/opportunities/private/",
} as const;

export const editHref = (id: OpportunityId): string => fragmentHref(OPPORTUNITIES_PATHS.edit, { id });
export const closeHref = (id: OpportunityId): string => fragmentHref(OPPORTUNITIES_PATHS.close, { id });

/** The opportunity id a page's address names, or null when it names none that checks. */
export function opportunityIdIn(params: Pick<URLSearchParams, "get"> | null): OpportunityId | null {
  const raw = params?.get("id") ?? null;
  return raw !== null && isOpportunityId(raw) ? raw : null;
}
