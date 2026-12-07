// The words a business mark shows with, beside the ones core holds (the sentence for each check,
// the label, what a mark does not mean, the line for a name the admin kept, "could not check").
// None of them says "verified", "trusted", "safe" or "official" (marks.test.tsx holds that): a
// mark says what a marker checked, never more.

import { PRODUCT_NAME } from "@kalux/core";

const block = (n: number) => n.toLocaleString("en-US");
/** What the check-it-yourself commands read: only what the marker checked. */
const where = (file: boolean, dns: boolean): string =>
  file && dns ? "The file at the domain and its DNS record should each" : file ? "The file at the domain should" : "The domain's DNS record should";

export const MARKS = {
  /** Beside the label, for a screen reader: the label opens its panel. */
  open: "Show what was checked",
  /** The panel's parts. */
  checked: "What was checked",
  who: (marker: string) => `Marked by the account ${marker}, a marker named by the ${PRODUCT_NAME} admin.`,
  heights: (marked: number, accepted: number, ends: number) =>
    `Marked at block ${block(marked)}. The business accepted it at block ${block(accepted)}. It ends at block ${block(ends)} unless it is made again.`,
  /** Rule 6: an end made by a marker the admin had retired by then. */
  endIgnored: (by: string, at: number, voidFrom: number) =>
    `The account ${by} ended this mark at block ${block(at)}. The admin retired that marker from block ${block(voidFrom)}, so an end it made from then on does not count.`,
  notMeans: "What it does not mean",
  testnet: "This mark was made on testnet. It means nothing on mainnet, where a business has to be marked again.",
  yourself: "Check it yourself",
  /** Names only what the marker checked: the file, the DNS record, or both. */
  yourselfLine: (file: boolean, dns: boolean) => `Anyone can run ${file ? "these" : "this"} from their own computer. ${where(file, dns)} hold this line:`,
  yourselfLineNoName: (file: boolean, dns: boolean) => `Anyone can run ${file ? "these" : "this"} from their own computer. ${where(file, dns)} hold a line naming this account.`,
  fileFirst: "The file at the domain:",
  fileWww: "The file at its www address:",
  dns: "The DNS record:",
  noDomain: "This mark has no domain to check: only the marker's own record of the check backs it.",
  /** The sample build only. */
  sample: "Sample",
} as const;
