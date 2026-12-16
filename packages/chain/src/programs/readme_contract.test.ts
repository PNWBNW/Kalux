// The reviews and credentials bindings against programs/README.md, the contract they are written
// from: every function its interface table lists, with each input's name, visibility and type
// where the table gives one, and every struct, record and mapping its code block declares. The
// bindings are held against the Leo source in their own tests; this file closes the triangle.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type FunctionSpec, inputSpecs } from "../function_table";
import { CREDENTIALS_PROGRAM, REVIEWS_PROGRAM } from "../program_names";
import { CREDENTIAL_KEY_STRUCT, CREDENTIAL_STRUCT, CREDENTIALS_FUNCTIONS, CREDENTIALS_MAPPINGS } from "./credentials";
import {
  HANDOFF_SEED_STRUCT,
  JOB_SEED_STRUCT,
  OFFER_SEED_STRUCT,
  REVIEW_REPLY_STRUCT,
  REVIEW_SLOT_STRUCT,
  REVIEW_STRUCT,
  REVIEW_TEXT_STRUCT,
  REVIEWS_FUNCTIONS,
  REVIEWS_MAPPINGS,
  REVIEWS_RECORDS,
} from "./reviews";

const README = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "programs", "README.md"), "utf8");

/** A program's section: from its `## <name>` heading to the next heading of that level. */
function section(program: string): string {
  const start = README.indexOf(`\n## ${program}\n`);
  expect(start, program).toBeGreaterThan(-1);
  const end = README.indexOf("\n## ", start + 1);
  return README.slice(start, end === -1 ? undefined : end);
}

type Input = { name: string; visibility: "public" | "private"; type: string | null };

/** The rows of the section's function table: `| \`name\` | \`input\`, ... | ...`, each input as the table writes it. */
function functionRows(text: string, names: readonly string[]): Record<string, Input[]> {
  const header = /^\| Function \| Inputs([^|]*)\|/m.exec(text);
  expect(header).not.toBeNull();
  const fallback = /all public/.test(header![1]!) ? "public" : "private";
  const out: Record<string, Input[]> = {};
  for (const line of text.split("\n")) {
    const row = /^\| `(\w+)` \| ([^|]*) \|/.exec(line);
    if (!row || !names.includes(row[1]!)) continue;
    out[row[1]!] = [...row[2]!.matchAll(/`([^`]+)`/g)].map((m) => {
      const item = /^(public |private )?(\w+)(?:: (.+))?$/.exec(m[1]!.trim())!;
      return { name: item[2]!, visibility: item[1] ? (item[1].trim() as "public" | "private") : fallback, type: item[3]?.trim() ?? null };
    });
  }
  return out;
}

/** The structs, records and mappings of the section's code blocks. A member written without a type has type null. */
function declarations(text: string) {
  const code = [...text.matchAll(/```\n([\s\S]*?)```/g)].map((m) => m[1]!.replace(/\/\/[^\n]*/g, "")).join("\n");
  const shapes: Record<string, [string, string | null][]> = {};
  for (const m of code.matchAll(/(?:struct|record) (\w+)\s*\{([^}]*)\}/g)) {
    shapes[m[1]!] = m[2]!
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const [n, t] = s.split(":").map((x) => x.trim());
        return [n!, t ?? null];
      });
  }
  const mappings: Record<string, { key: string; value: string }> = {};
  for (const m of code.matchAll(/mapping (\w+):\s*(\S+)\s*=>\s*(\w+)/g)) mappings[m[1]!] = { key: m[2]!, value: m[3]! };
  return { shapes, mappings };
}

function expectTable(functions: Record<string, FunctionSpec>, rows: Record<string, Input[]>) {
  expect(Object.keys(rows).sort()).toEqual(Object.keys(functions).sort());
  for (const [name, spec] of Object.entries(functions)) {
    const ours = inputSpecs(spec);
    const theirs = rows[name]!;
    expect(theirs.map((i) => i.name), name).toEqual(ours.map((i) => i.name));
    expect(theirs.map((i) => i.visibility), name).toEqual(ours.map((i) => i.visibility));
    theirs.forEach((input, i) => {
      if (input.type !== null) expect(input.type, `${name}/${input.name}`).toBe(ours[i]!.type);
    });
  }
}

/** A table such as REVIEW_STRUCT against a declaration whose members may leave out their types. */
function expectShape(declared: [string, string | null][] | undefined, ours: object, what: string) {
  expect(declared, what).toBeDefined();
  const pairs = Object.entries(ours);
  expect(declared!.map(([n]) => n), what).toEqual(pairs.map(([n]) => n));
  declared!.forEach(([n, t], i) => {
    if (t !== null) expect(t, `${what}.${n}`).toBe(pairs[i]![1]);
  });
}

describe("programs/README.md: kalux_reviews_v1", () => {
  const text = section(REVIEWS_PROGRAM);

  it("lists every function with the inputs the binding sends", () => {
    expectTable(REVIEWS_FUNCTIONS as Record<string, FunctionSpec>, functionRows(text, Object.keys(REVIEWS_FUNCTIONS)));
    // The records spent are the ones the table names: an offer and a slip in accept_extended.
    const rows = functionRows(text, Object.keys(REVIEWS_FUNCTIONS));
    expect([rows.extend![0], rows.accept![0], rows.accept_extended![0], rows.accept_extended![1], rows.review![0], rows.revise![0], rows.withdraw![0]]).toEqual([
      { name: "copy", visibility: "private", type: "OfferCopy" },
      { name: "offer", visibility: "private", type: "JobOffer" },
      { name: "offer", visibility: "private", type: "JobOffer" },
      { name: "slip", visibility: "private", type: "Extension" },
      { name: "ticket", visibility: "private", type: "ReviewTicket" },
      { name: "authored", visibility: "private", type: "Authored" },
      { name: "authored", visibility: "private", type: "Authored" },
    ]);
  });

  it("holds the published sentences of the hand-off (docs/architecture/HANDOFF.md, part 12), word for word", () => {
    const flat = README.replace(/\s+/g, " ");
    for (const sentence of [
      "No mapping counts offers, extensions or accepted jobs, for a business or for anyone; the calls themselves can be counted across all of Kalux, never per account (the rows below)",
      "The one on-chain argument of `accept` and of `accept_extended`",
      "the deadline the acceptance uses, which is the slip's when a slip is used, or the end of the review window",
      "| An offer's deadlines (`accept_by`): its first and each extension's | Nowhere on chain: a private member of the offer, its copy, each slip, the ticket and the two hand-off records | Nothing from the chain, since the app never names one as a `valid_until` | The two parties, whoever holds the onward account, a partner app either side opens its account in, and Shield's proving service |",
      "| That an `offer`, an `extend`, an `accept` or an `accept_extended` happened | The function name | That some offer was made, had its deadline moved later, or was accepted, and whether the accepted offer had been extended. Not who or to whom, when the fee is private. Anyone can count each across all of Kalux; while few accounts use it, the time of a call can point to a business known to be hiring | Everyone |",
      "and whoever holds the onward account: the network seals the signer's address into every record for its owner",
      "| The customer's account | Nowhere on chain: the records' owners are encrypted; the offer id is a hash with a secret nonce and is never public; the job id is a hash of it with the customer's salt | Nothing from the chain | The business (it made the offer), Shield's proving service while it proves, a partner app either side opens its account in (the business's `JobAccepted` holds the onward account, the acceptor's own unless it names another, beside the job id), and whoever holds the onward account: the network seals the signer's address into every record for its owner. Someone who knows when the customer hired the business may match the review's height |",
      "| That two reviews share a customer | Nowhere | Nothing from the chain | The business, Shield's proving service, and a partner app either side opens its account in: the business's `JobAccepted` pairs each job id with an onward account, and the acceptor's tickets carry their job ids |",
      "| Offers, copies, slips, tickets, hand-off records, authored records | Private records | Nothing | Their owners, through their view keys, and any app an owner connects with a grant on this program's records, a partner app included |",
      "The business knows it, Shield's proving service sees it when it proves, a partner app either side opens its account in can work it out from the records",
      'Nobody else can test "was this review written by account X": that takes the offer id and the acceptor\'s salt. The offer id is also in the hand-off records, so a partner app may hold it; the salt is in no record.',
    ]) {
      expect(flat.includes(sentence), sentence).toBe(true);
    }
  });

  it("declares the structs, records and mappings the binding reads", () => {
    const { shapes, mappings } = declarations(text);
    expectShape(shapes.Review, REVIEW_STRUCT, "Review");
    expectShape(shapes.Text, REVIEW_TEXT_STRUCT, "Text");
    expectShape(shapes.Reply, REVIEW_REPLY_STRUCT, "Reply");
    expectShape(shapes.Slot, REVIEW_SLOT_STRUCT, "Slot");
    // The seeds of the three hashes: their member order is the hash order, so a change to it in
    // the README would document a different id.
    expectShape(shapes.OfferSeed, OFFER_SEED_STRUCT, "OfferSeed");
    expectShape(shapes.JobSeed, JOB_SEED_STRUCT, "JobSeed");
    expectShape(shapes.HandoffSeed, HANDOFF_SEED_STRUCT, "HandoffSeed");
    for (const [name, fields] of Object.entries(REVIEWS_RECORDS)) expectShape(shapes[name], fields, name);
    expect(mappings).toEqual(REVIEWS_MAPPINGS);
  });
});

describe("programs/README.md: kalux_credentials_v1", () => {
  const text = section(CREDENTIALS_PROGRAM);

  it("lists both functions with the inputs the binding sends", () => {
    expectTable(CREDENTIALS_FUNCTIONS as Record<string, FunctionSpec>, functionRows(text, Object.keys(CREDENTIALS_FUNCTIONS)));
  });

  it("declares the structs and the mapping the binding reads", () => {
    const { shapes, mappings } = declarations(text);
    expectShape(shapes.CredentialKey, CREDENTIAL_KEY_STRUCT, "CredentialKey");
    expectShape(shapes.Credential, CREDENTIAL_STRUCT, "Credential");
    expect(mappings).toEqual(CREDENTIALS_MAPPINGS);
  });

  it("writes the id and the holder commitment as core makes them: two steps, lock then holder", () => {
    const flat = text.replace(/\s+/g, " ");
    expect(flat).toContain("first 31 bytes of `taggedHash(KALUX::CREDENTIAL_ID::v1, the issuer's address text, the holder commitment, the facts' root)`");
    expect(flat).toContain("`taggedHash(KALUX::CREDENTIAL_HOLDER::v1, the worker's address text, lock)`");
    expect(flat).toContain("`lock = taggedHash(KALUX::CREDENTIAL_SECRET::v1, the worker's 32-byte secret)`");
  });
});
