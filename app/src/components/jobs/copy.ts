// Every word of the jobs pages: the board, one posting, and a business's own postings.
//
// Rules (jobs.test.tsx holds them): nothing claims a protection that is not built (rule K-04);
// anything that waits on the programs says so; nothing pretends to have been sent or published;
// times worked out from block heights say they are rough; no em dash; no word from fishing. The
// product's name comes from @kalux/core.

import { PRODUCT_NAME } from "@kalux/core";
import { BLOCKS_PER_DAY } from "@kalux/chain";
import { SECONDS_PER_BLOCK } from "./board";

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n.toLocaleString("en-US")} ${many}`);

/** About how long to wait, from the explorer's own figure. */
const wait = (ms: number | undefined) => (ms === undefined ? "" : ` Try again in about ${Math.max(1, Math.ceil(ms / 1000))} seconds.`);

export const JOBS = {
  title: (page: string) => `${page} | ${PRODUCT_NAME}`,
  nav: "Jobs",
  tabs: { label: "Jobs", board: "Board", yours: "Your postings" },
  notLive: {
    title: "The job board opens when the jobs program is live on the Aleo network.",
    line: "The program is written and tested, and not deployed yet. Until it is, there is nothing to read here, and nothing has been posted.",
  },
  beingBuilt: "Being built",
  retry: "Try again",
  unchecked: "Each posting is written by the business that posted it. This app does not check what it says.",
  timeNote: `Times are worked out from block heights, at about ${SECONDS_PER_BLOCK} seconds a block (${BLOCKS_PER_DAY.toLocaleString("en-US")} blocks a day), so they are close, not exact.`,
  sample: {
    tag: "Sample",
    title: "Sample board",
    text: "Every posting on these pages is made up, to show how the board reads. None of it is on the network, and nobody is hiring through it.",
  },
  board: {
    heading: "Job board",
    lead: "Jobs posted by businesses, newest first. Anyone can read a posting. Applying needs an account.",
    listHeading: "Postings",
    loading: "Reading the board from the network",
    where: (read: number, total: number) => `Read ${read.toLocaleString("en-US")} of ${plural(total, "posting", "postings")} on the board, newest first.`,
    showing: (n: number) => `Showing ${n.toLocaleString("en-US")}.`,
    empty: { title: "Nothing has been posted yet.", line: "When a business posts a job, it shows here." },
    loadMore: "Load more",
    loadingMore: "Reading more postings",
    end: "That is every posting there was when this list was first read.",
    refresh: "Read the board again",
    refreshing: "Reading the board again",
    noneOpen: (more: boolean) =>
      more ? "None of the postings read so far is open. Load more to look further down the board." : "None of the postings on the board is open.",
    ended: (n: number) => `${plural(n, "closed or expired posting", "closed or expired postings")} left out.`,
    hiddenByName: (n: number) =>
      `${plural(n, "posting", "postings")} hidden: the business name on ${n === 1 ? "it" : "each"} is no longer held by the account that posted it, or could not be checked.`,
    show: "Show them, marked",
    hide: "Hide them again",
    noMatch: { title: "No posting read so far fits these filters.", line: "Load more to look further down the board, or clear the filters." },
  },
  filters: {
    label: "Filter the postings",
    note: "Filters the postings read so far, not the whole board.",
    jobKind: "Kind of work",
    placeType: "Where",
    fieldOfWork: "Field of work",
    any: "Any",
    payShown: "Pay shown only",
    clear: "Clear filters",
  },
  card: {
    posted: (when: string) => `Posted ${when}`,
    closes: (when: string) => (when === "ended" ? "Ended" : `Closes ${when}`),
    noPay: "Pay not shown",
    nameNotHeld: "Name no longer held by this poster",
    nameUnchecked: "Name not checked",
    placeJoin: " · ",
  },
  gap: {
    title: "One posting could not be read",
    at: (index: number, total: number) => `Posting ${(index + 1).toLocaleString("en-US")} of ${total.toLocaleString("en-US")}, counted from the first one posted.`,
    reasons: {
      missing_id: "The list has no entry at this place.",
      bad_id: "The entry at this place does not name a posting this app can read.",
      missing_item: "The list names a posting the network does not hold.",
      bad_item: "The posting holds something the jobs program could not have written, so it is not shown.",
      read_failed: "The network could not be read for it.",
    },
  },
  failure: {
    title: "The network could not be read",
    reasons: {
      timeout: () => "The explorer did not answer in time.",
      network: () => "The explorer could not be reached. Check your connection.",
      rate_limited: (ms?: number) => `The explorer asked this app to slow down.${wait(ms)}`,
      server_error: () => "The explorer had a fault on its side.",
      unavailable: (ms?: number) => `This app paused its reads after several failed in a row.${wait(ms)}`,
      http_error: (_ms?: number, status?: number) => `The explorer answered with an error this app cannot use${status ? ` (${status})` : ""}.`,
      bad_body: () => "The explorer's answer was not in the shape expected.",
      bad_count: () => "The count of postings on the network is not one the jobs program could have written.",
      bad_value: () => "The network holds a value the jobs program could not have written.",
      bad_input: () => "What was asked for is not a valid address.",
      bad_page_options: () => "This app asked for a page it cannot read. That is a fault in this app.",
      unexpected: () => "A fault inside this app's reader.",
    } as Readonly<Record<string, (retryAfterMs?: number, status?: number) => string>>,
    other: (reason: string) => `The read ended without an answer (${reason}).`,
  },
  posting: {
    back: "Back to the board",
    loading: "Reading the posting from the network",
    badLink: {
      title: "This link does not name a posting",
      missing: "It needs both the account that posted the job and the posting's id.",
      bad_poster: "The account in it is not a valid Aleo address.",
      bad_id: "The posting id in it is not one this app makes.",
      line: "Nothing was read from the network.",
    },
    none: { title: "There is no posting at this address", line: "The network holds no posting by this account with this id." },
    removed: { title: "This posting was removed", line: "It was taken down, so this app does not show it." },
    status: { open: "Open", closed: "Closed by the business", expired: "Expired", removed: "Removed" },
    statusLabel: "Status",
    ended: "This posting no longer takes applications.",
    nameNotHeld: {
      title: "The business name on this posting has changed hands",
      line: "The account that posted it no longer holds this name, so the name may now belong to another business.",
    },
    nameUnchecked: {
      title: "The business name could not be checked",
      line: "The names program could not be read, so whether the account that posted this still holds the name is not known.",
    },
    public: "Public: anyone can read this posting",
    about: "About the job",
    facts: "The facts",
    business: "Business",
    jobKind: "Kind of work",
    placeType: "Where",
    location: "Location",
    noLocation: "None given",
    fieldOfWork: "Field of work",
    pay: "Pay",
    posted: "Posted",
    updated: "Changed",
    closes: "Closes",
    poster: "Posted by the account",
    id: "Posting id",
    apply: "Apply",
    applyPanel: {
      title: "Applying comes next",
      text: "Applying to a job is the next part of this app to be built. It will need a worker account with a linked Shield account and a name, and it opens when the programs are live. Nothing is sent from this page.",
      create: "Create an account",
      logIn: "Log in",
      close: "Close",
    },
  },
  yours: {
    heading: "Your postings",
    lead: "Every job this business posted, open or not, read from the network by the Shield account that posted it.",
    loading: "Reading your postings from the network",
    where: (read: number, total: number) => `Read ${read.toLocaleString("en-US")} of ${plural(total, "posting", "postings")}, newest first.`,
    end: "That is every posting this business had when this list was first read.",
    refresh: "Read your postings again",
    refreshing: "Reading your postings again",
    notBusiness: { title: "Only a business has postings", line: "Worker and customer accounts read the board. They do not post." },
    noWallet: {
      title: "No Shield account is linked yet",
      line: "Postings are listed by the Shield account that made them. Link one in setup to see yours here.",
      back: "Back to your side",
    },
    empty: { title: "You have not posted a job.", line: "Posting a job comes next, and opens when the programs are live." },
    sampleAccount: "Shown for a made-up business account, because this account has no linked Shield account.",
    open: "Open the board",
  },
  visitor: {
    logIn: "Log in",
    create: "Create an account",
  },
  side: { board: "Open the job board" },
} as const;
