// The hand-off's slice H10 (docs/architecture/HANDOFF.md, part 13): no page or document says that
// paying for the work happens somewhere, in Hewn or in any partner app, as a fact about today;
// the published sentences of part 12 read as written there; and the documents that speak of the
// partner side say it is being built. Kalux moves no money (decision 17); accepting gives each side
// a hand-off record, and taking a hand-off to a partner app is being built. Run from the repository
// root: pnpm exec vitest run --dir scripts
//
// It reads every page source, README and document in the tree. Left out: tests (they quote the old
// sentences to show they are caught), the hand-off itself (part 12 quotes the sentence it takes
// out), and the reading notes on Hewn in docs/reference/ (they describe Hewn, not Kalux).

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", ".next", "out", "dist", "build", ".git", ".turbo", "coverage"]);
const SKIP_PATHS = ["docs/reference/", "docs/architecture/HANDOFF.md"];
const TEXT = /\.(md|ts|tsx|mjs|json|leo|py)$/;

/** Words that say paying for the work happens somewhere: "paying ... happens", "payment takes place", "paid in Hewn", "Hewn pays". */
export const PAYS_TODAY =
  /\bpa(?:y|ys|id|ying|yment)\b[^.;]*\b(?:happens|takes place|is done)\b|\b(?:happens|takes place|is done|paid|pays?|payment|payroll) (?:in|through|by) Hewn\b|\bHewn pays\b/i;

/** Every file of the tree this check reads, as a path from the root. */
function files(dir = ROOT) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const path = join(dir, e.name);
    const rel = relative(ROOT, path).split("\\").join("/");
    if (SKIP_PATHS.some((p) => rel === p || rel.startsWith(p))) continue;
    if (e.isDirectory()) out.push(...files(path));
    else if (TEXT.test(e.name) && !/\.test\.|_test\.|pnpm-lock/.test(e.name)) out.push(rel);
  }
  return out;
}

/**
 * A text as one run of words: a sentence wrapped across lines in a document, a comment or a string
 * joined with "+" reads as one line. Comment markers (//, *, #) and "> " at a line's start, and the
 * quotes and "+" between two joined strings, are dropped.
 */
export const flow = (text) =>
  text
    .replace(/["'`]\s*\+\s*\n?\s*["'`]/g, "")
    .replace(/\s*\n\s*(?:\/\/+|\*|#+|>)?\s*/g, " ")
    .replace(/\s+/g, " ");

/** The places a text says it, as "path: the words", each sentence once. */
export const sayings = (path, text) => [...flow(text).matchAll(new RegExp(PAYS_TODAY.source, "gi"))].map((m) => `${path}: ${m[0]}`);

/** The text of part 12 of the hand-off, as one run of words. */
const part12 = () => {
  const doc = readFileSync(join(ROOT, "docs/architecture/HANDOFF.md"), "utf8");
  const start = doc.indexOf("## 12. What changes in Kalux, and what stays");
  const end = doc.indexOf("## 13. The order to build");
  return flow(doc.slice(start, end));
};

/** A file as one run of words; a Leo file's comments too. */
const read = (path) => flow(readFileSync(join(ROOT, path), "utf8"));

/**
 * The sentences part 12 publishes, with the file each is in (a sentence that "becomes" another is
 * the new one). A table cell's last full stop is the cell's end, so it is left off.
 */
export const PUBLISHED = [
  ["docs/product/PRIVACY_MODEL.md", "A business sends an offer from a conversation, and the other side finds, checks and accepts it. The words of the terms go sealed in the conversation; the offer's records hold a salted hash of them, the kind, the deadline and the partner app the business picked, all private. Public is which step was taken and when (an offer made, a deadline moved later, an acceptance, an acceptance of an offer whose deadline was moved), and for an acceptance the last block it may land in, always 1,200 blocks after the block the app read. A long offer's sealed words go as pages just before it, so their number shows its size to within 7,936 bytes. Every call pays a private fee. Shield's proving service sees both accounts, the account named for the hand-off, the deadline, the terms hash and the partner, never the terms. Accepting gives each side a private hand-off record. Kalux moves no money; making the agreement and paying, from that record, in a partner app is being built (decision 17)."],
  ["docs/product/PRIVACY_MODEL.md", "A partner app can too: one the business opens its account in can read the job id beside the hand-off, and one the writer opens their Kalux account in can read their tickets. The partner contract forbids it (`docs/architecture/HANDOFF.md`, part 8); nothing in Kalux can stop it."],
  ["programs/README.md", "No mapping counts offers, extensions or accepted jobs, for a business or for anyone; the calls themselves can be counted across all of Kalux, never per account (the rows below)"],
  ["programs/README.md", "The one on-chain argument of `accept` and of `accept_extended`"],
  ["programs/README.md", "the deadline the acceptance uses, which is the slip's when a slip is used, or the end of the review window"],
  ["programs/README.md", "An offer's deadlines (`accept_by`): its first and each extension's | Nowhere on chain: a private member of the offer, its copy, each slip, the ticket and the two hand-off records | Nothing from the chain, since the app never names one as a `valid_until` | The two parties, whoever holds the onward account, a partner app either side opens its account in, and Shield's proving service"],
  ["programs/README.md", "That an `offer`, an `extend`, an `accept` or an `accept_extended` happened | The function name | That some offer was made, had its deadline moved later, or was accepted, and whether the accepted offer had been extended. Not who or to whom, when the fee is private. Anyone can count each across all of Kalux; while few accounts use it, the time of a call can point to a business known to be hiring | Everyone"],
  ["programs/README.md", "The business (it made the offer), Shield's proving service while it proves, a partner app either side opens its account in (the business's `JobAccepted` holds the onward account, the acceptor's own unless it names another, beside the job id), and whoever holds the onward account: the network seals the signer's address into every record for its owner. Someone who knows when the customer hired the business may match the review's height"],
  ["programs/README.md", "The business, Shield's proving service, and a partner app either side opens its account in: the business's `JobAccepted` pairs each job id with an onward account, and the acceptor's tickets carry their job ids"],
  ["programs/README.md", "Offers, copies, slips, tickets, hand-off records, authored records | Private records | Nothing | Their owners, through their view keys, and any app an owner connects with a grant on this program's records, a partner app included"],
  ["programs/README.md", "The business knows it, Shield's proving service sees it when it proves, a partner app either side opens its account in can work it out from the records"],
  ["programs/README.md", 'Nobody else can test "was this review written by account X": that takes the offer id and the acceptor\'s salt. The offer id is also in the hand-off records, so a partner app may hold it; the salt is in no record.'],
  ["programs/kalux_reviews_v1/src/main.leo", "`accept` and `accept_extended` publish only the height they are good until; which of the two was called says whether the offer had been extended."],
  ["programs/kalux_reviews_v1/src/main.leo", "a hash of everything the offer says but its deadline"],
  ["app/src/reviews/README.md", "For an offer and for an extension, only that the function was called. For an acceptance, `valid_until` and which of the two acceptances it was."],
];

/** The documents that speak of the partner side, each saying it is being built. */
const BEING_BUILT = [
  "README.md",
  "docs/product/PRIVACY_MODEL.md",
  "docs/product/PRODUCT.md",
  "docs/architecture/ARCHITECTURE.md",
  "app/src/reviews/README.md",
  "programs/README.md",
  "programs/kalux_reviews_v1/README.md",
];
const SAYS_BEING_BUILT = /\b(?:taking a hand-off to [A-Za-z ,]+|the partner side|in a partner app) is being built\b/;

describe("no page or document says paying happens anywhere today (slice H10)", () => {
  it("catches each sentence slice H10 took out, and not the words that replaced them", () => {
    const before = [
      "Kalux never moves the money for a job. Once the offer is accepted, paying for the work happens in Hewn, not here.",
      "  accepted, paying for the work happens in Hewn. No Kalux program or page has a payment path.",
      "Kalux moves no money: once an offer is accepted, paying for the work happens in Hewn (decision 17).",
      "You sent a job offer. It can be accepted for 14 days. Paying for the work happens in Hewn once it is accepted, not here.",
      "Once an offer is accepted, the payment happens in a partner app.",
      "Once an offer is accepted, the work is paid in Hewn.",
      "Payment for the work takes place in the partner app.",
    ];
    for (const s of before) expect(sayings("x", s), s).toHaveLength(1);
    const after = [
      "Accepting gives each side a private hand-off record. Kalux moves no money. The agreement and the payment are for a partner app to make from that record; taking a hand-off to Hewn is being built.",
      "Kalux moves no money; making the agreement and paying, from that record, in a partner app is being built (decision 17).",
      "You sent a job offer. It can be accepted for 14 days. Accepting gives each side a private hand-off record; this app moves no money.",
      "no page, note or document says the work is paid for anywhere today",
      "the agreement, payment and the channels after it are made in a partner app (Hewn is the first) from that record.",
    ];
    for (const s of after) expect(sayings("x", s), s).toEqual([]);
  });

  it("catches a sentence wrapped across lines, in a document, a comment or joined strings, and not its twin that says nothing of the kind", () => {
    const wrapped = [
      "Kalux never moves money for a job. Once a job offer is accepted, paying for the work\nhappens in a partner app. No Kalux program or page has a payment path.\n",
      "// Once a job offer is accepted, paying for the\n// work happens in a partner app.\n",
      ' * Once a job offer is accepted, paying for the\n * work happens in a partner app.\n',
      'const s = "Once a job offer is accepted, paying for the " +\n  "work happens in a partner app.";\n',
    ];
    for (const s of wrapped) expect(sayings("x", s), s).toHaveLength(1);
    // Each line alone says nothing the check takes: only the flow catches it.
    for (const s of wrapped) for (const line of s.split("\n")) expect(PAYS_TODAY.test(line), line).toBe(false);
    const twins = wrapped.map((s) => s.replace(/happens in a partner app/, "is for a partner app to make; it is being built"));
    for (const s of twins) expect(sayings("x", s), s).toEqual([]);
  });

  it("holds across the tree: pages, notes, READMEs and documents", () => {
    const read = files();
    // The check reads what it is about: the pages' words, the notes and the documents part 12 names.
    for (const f of [
      "README.md",
      "app/src/components/reviews/copy.ts",
      "app/src/reviews/service.ts",
      "app/src/reviews/README.md",
      "docs/product/PRIVACY_MODEL.md",
      "docs/product/PRODUCT.md",
      "docs/architecture/ARCHITECTURE.md",
      "docs/plan/PLAN.md",
      "programs/kalux_reviews_v1/program.json",
    ])
      expect(read, f).toContain(f);
    expect(read.some((f) => f.startsWith("docs/reference/"))).toBe(false);
    const found = read.flatMap((f) => sayings(f, readFileSync(join(ROOT, f), "utf8")));
    expect(found).toEqual([]);
  });
});

describe("the published sentences of part 12 read as written there (slice H10)", () => {
  it("each is in part 12 of the hand-off and, word for word, in its file", () => {
    const spec = part12();
    expect(spec.length).toBeGreaterThan(1000);
    for (const [file, sentence] of PUBLISHED) {
      expect(spec.includes(sentence), `part 12: ${sentence}`).toBe(true);
      expect(read(file).includes(sentence), `${file}: ${sentence}`).toBe(true);
    }
  });

  it("a word changed in a file, or a sentence part 12 does not publish, is caught", () => {
    const [file, sentence] = PUBLISHED[0];
    const changed = read(file).replace("is being built (decision 17)", "is built (decision 17)");
    expect(changed.includes(sentence)).toBe(false);
    expect(read(file).includes(sentence)).toBe(true);
    expect(part12().includes(sentence.replace("is being built", "is built"))).toBe(false);
  });
});

describe("the documents say the partner side is being built (slice H10)", () => {
  it("each document that speaks of the hand-off says so", () => {
    for (const f of BEING_BUILT) expect(SAYS_BEING_BUILT.test(read(f)), f).toBe(true);
  });

  it("a document that only says it is built is caught", () => {
    expect(SAYS_BEING_BUILT.test("taking a hand-off to Hewn is being built.")).toBe(true);
    expect(SAYS_BEING_BUILT.test("the partner side is being built")).toBe(true);
    expect(SAYS_BEING_BUILT.test("taking a hand-off to Hewn is built.")).toBe(false);
    expect(SAYS_BEING_BUILT.test("the partner side is built")).toBe(false);
  });
});
