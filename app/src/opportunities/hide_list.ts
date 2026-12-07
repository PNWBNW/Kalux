// The app's hide list for opportunities (PLAN decision 4, which the opportunities design's O-15
// extends to opportunities): the opportunities and business names this app does not show, published
// here in the app's own source, so anyone can read what is hidden and the rule that hid it. Only the
// administrator adds to it, as for postings, and only by a change to this file in a pull request.
//
// It is empty today: nothing is deployed, so nothing has been hidden. An opportunity it names, or
// one posted under a business name it names, is read as removed (chain's `opportunityStatusAt` with
// `hidden`): the board never shows it or counts it, and this app sends no response to it. The
// program itself is not changed by the list; another app can still show and answer what is on it.
//
// The names entry is also where the names behind responses are hidden once responses received are
// built (the next slice): a response under a name on the list is set aside there.

import { type OpportunityId, isOpportunityId, isName } from "@kalux/core";

export type HiddenOpportunity = { readonly poster: string; readonly id: OpportunityId; readonly why: string };
export type HiddenName = { readonly name: string; readonly why: string };

export type HideList = {
  readonly v: 1;
  /** Opportunities by their poster's account and id. */
  readonly opportunities: readonly HiddenOpportunity[];
  /** Business names: every opportunity posted under one is hidden, whoever holds it. */
  readonly names: readonly HiddenName[];
};

/** The list this app publishes. Empty: nothing is deployed, so nothing has been hidden. */
export const HIDE_LIST: HideList = Object.freeze({ v: 1, opportunities: Object.freeze([]), names: Object.freeze([]) }) as HideList;

const ADDRESS = /^aleo1[02-9ac-hj-np-z]{58}$/;

/** Whether a list holds only what this app can read: addresses, ids and names in their own forms, and a reason for each. */
export function isHideList(list: unknown): list is HideList {
  if (typeof list !== "object" || list === null) return false;
  const l = list as Record<string, unknown>;
  if (l.v !== 1 || !Array.isArray(l.opportunities) || !Array.isArray(l.names)) return false;
  const why = (w: unknown) => typeof w === "string" && w.trim().length > 0 && w.length <= 300;
  return (
    l.opportunities.every((o: unknown) => typeof o === "object" && o !== null && ADDRESS.test(String((o as HiddenOpportunity).poster)) && isOpportunityId((o as HiddenOpportunity).id) && why((o as HiddenOpportunity).why)) &&
    l.names.every((n: unknown) => typeof n === "object" && n !== null && isName((n as HiddenName).name) && why((n as HiddenName).why))
  );
}

/** Whether the list hides this opportunity: by its key, or by the business name it was posted under. */
export function isHidden(list: HideList, poster: string, id: OpportunityId | null, business: string): boolean {
  if (list.names.some((n) => n.name === business)) return true;
  return id !== null && list.opportunities.some((o) => o.poster === poster && o.id === id);
}
