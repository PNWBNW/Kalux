// The words for a posting's currency and for a hiring key this app cannot seal to yet: the form's
// currency field, how the board and the posting page name the currency, and why applying to a
// posting with an ML-KEM-1024 hiring key is not open. Plain and direct, no dashes for pauses,
// nothing from fishing. Nothing here claims more than is built (rule K-04).

import { type AmountCurrency, CURRENCIES_OFFERED, currencyName } from "@kalux/core";

export const CURRENCY = {
  form: {
    label: "Currency",
    hint: "US dollars is the only currency a posting can show for now.",
    option: (c: AmountCurrency) => currencyName(c),
    /** The currencies the form offers, in order. */
    offered: CURRENCIES_OFFERED,
  },
  /** Pay with its currency, as the board and the posting page show it: "$25 to $35 an hour, in US dollars". */
  withCurrency: (amount: string, c: AmountCurrency) => `${amount}, in ${currencyName(c)}`,
  /** The posting page's fact. */
  term: "Currency",
  none: "None, pay is not shown",
  name: (c: AmountCurrency) => currencyName(c),
} as const;

export const HIRING_KEY = {
  /** On the posting page, when its hiring key uses ML-KEM-1024. */
  notYet: {
    title: "Applying to this posting is not open in this app yet",
    text: "This posting's hiring key uses ML-KEM-1024. This app seals applications with ML-KEM-768 only for now, so it cannot send one to this posting. You can still read it.",
  },
  /** The apply panel's refusal for the same posting. */
  refusal: "This posting's hiring key uses ML-KEM-1024, which this app cannot seal an application to yet. This app sends no applications to it for now.",
} as const;
