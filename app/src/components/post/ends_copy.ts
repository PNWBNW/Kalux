// The words for the posting's loose ends: a posting the jobs program's administrator removed, a
// given-up post that may still land and how it is cleared, and one send at a time across tabs.
// Kept apart from copy.ts so this part's words are in one place.

import { LEASE_MS } from "../../locks/hold";

const fmt = (n: number) => n.toLocaleString("en-US");
const LEASE_SECONDS = Math.round(LEASE_MS / 1000);

export const POST_ENDS = {
  removed: {
    title: "This posting was removed",
    line: "The jobs program's administrator took it down. It is off the board, and it cannot be changed or closed.",
    yours: "Applications sent to it are still yours. They open with its hiring key, which this account keeps on the device that posted it.",
    status: "Removed",
  },

  givenUp: {
    tag: "Given up",
    line: (landBy: number) => `Shield may have sent it, so its hiring key and its line stay in this account. It cannot reach the chain after block ${fmt(landBy)}.`,
    unbounded: "Shield may have sent it, so its hiring key and its line stay in this account. No last block was kept for it, so this app cannot show that it never landed, and it cannot be cleared.",
    how: "Once the network is past that block and the posting is not there, it never landed and never will, and you can clear it. If it lands, it becomes one of your postings.",
    clear: "Check and clear",
    checking: "Checking the network",
    cleared: (title: string) => `${title}: cleared. It never reached the chain, and its hiring key is deleted from this account.`,
    landed: (title: string) => `${title}: it reached the chain after all. It is one of your postings now, and its hiring key stays.`,
    notYet: (title: string, after: number) => `${title}: it may still land. It can be cleared from block ${fmt(after)}. Nothing was deleted.`,
  },

  refusal: {
    given_up: "You gave this post up, so it is not sent again. Clear it once the network shows it never landed.",
    may_still_land: "This post may still land: the network is not yet past the last block it could land in. Nothing was deleted.",
    unbounded: "No last block was kept for this post, so this app cannot show that it never landed. Its hiring key stays.",
    not_given_up: "Only a post you gave up can be cleared.",
  },

  oneTab: {
    lease: `This browser cannot hold a lock across tabs, so this account keeps a short note of which tab is sending a change. If that tab closes while sending, other tabs wait up to ${LEASE_SECONDS} seconds before they can send the same change.`,
  },
} as const;
