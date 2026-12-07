// The words for a name read from the chain that this app does not show as a name (D14 in the
// deploy-once design): left out of public lists, and marked where a person opens it.

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n.toLocaleString("en-US")} ${many}`);

export const CHAIN_NAME = {
  /** The one plain line beside the account shown in a refused name's place. */
  line: "Name not shown: it reads like a name this app keeps back, so the account is shown in its place.",
  /** A profile's heading when its name is one this app keeps back. */
  profileHeading: "A profile",
  /** What stands in the name's place when not even the account is known. */
  noAccount: "An account this app could not name",
  /** The words around the account, for a screen reader. */
  accountLabel: "Account",
  /** In a list: how many entries were left out for their name. */
  hidden: {
    postings: (n: number) => `${plural(n, "posting", "postings")} left out: the business name on ${n === 1 ? "it reads" : "each reads"} like a name this app keeps back.`,
    listings: (n: number) => `${plural(n, "listing", "listings")} left out: the business name on ${n === 1 ? "it reads" : "each reads"} like a name this app keeps back.`,
    businesses: (n: number) => `${plural(n, "business", "businesses")} left out: ${n === 1 ? "its name reads" : "each name reads"} like a name this app keeps back.`,
  },
} as const;
