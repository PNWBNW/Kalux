// ---------------------------------------------------------------------------
// The partner apps, in words: docs/architecture/HANDOFF.md, part 9.
//
// The truth is on chain: kalux_reviews_v1's `partners` mapping, id to 1
// (active) or 2 (retired), written only by the admin. This table holds what
// the app shows for each id: a name and one line. Kalux names a partner in
// words only: no link, no logo and no address of the partner anywhere.
//
// An offer's `partner` is a u16. 0 means no partner app: always offered,
// always acceptable, never on the list and never in this table. An id is
// added once, ever; a retired id never comes back, and a partner that does
// gets a new one, so an entry here is never given to another app.
//
// The app reads `partners` for every id in this table, in this order, each
// time it reads one at all, so the read never says which partner an offer
// names. It never reads an id that is not here.
// ---------------------------------------------------------------------------

/** "No partner app": the partner of an offer that names none. Not in the table, never on chain. */
export const NO_PARTNER = 0;
/** The largest partner id: the offer's `partner` is a u16. */
export const MAX_PARTNER_ID = 0xffff;

export type PartnerApp = { readonly id: number; readonly name: string; readonly line: string };

/** Every partner app this version of Kalux knows, in the order the app reads and shows them. */
export const PARTNER_APPS: readonly PartnerApp[] = Object.freeze(
  [{ id: 1, name: "Hewn", line: "Bookkeeping and payroll" }].map((p) => Object.freeze(p)),
);

for (const [i, p] of PARTNER_APPS.entries()) {
  if (!Number.isInteger(p.id) || p.id <= NO_PARTNER || p.id > MAX_PARTNER_ID) throw new Error(`A partner id out of range: ${p.id}`);
  if (PARTNER_APPS.findIndex((q) => q.id === p.id) !== i) throw new Error(`A partner id given twice: ${p.id}`);
}

/** Whether a value is a partner id an offer may carry: 0 to 65,535. Says nothing of the table or the chain. */
export const isPartnerField = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= NO_PARTNER && v <= MAX_PARTNER_ID;

/** The table's entry for an id, or undefined: for 0 and for every id this version does not know. */
export const partnerApp = (id: unknown): PartnerApp | undefined => PARTNER_APPS.find((p) => p.id === id);

/** The ids to read on chain, in the table's order: every one, whatever partner an offer names. */
export const partnerIdsToRead = (): readonly number[] => PARTNER_APPS.map((p) => p.id);
