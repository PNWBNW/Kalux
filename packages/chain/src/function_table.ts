// The function table: every function of this app's programs that a write may call, with the shape
// of each input, whether only the admin may run it, and which other programs it reads or calls.
// With program_names.ts, deployments.ts and program_table.ts, the only place a function is named
// (rule K-09). The wallet checks every write against it; the bindings in programs/ build their
// calls from it.
//
// It is a copy of the programs' signatures (programs/README.md and each program's src/main.leo):
// function_table.test.ts reads each main.leo and fails if the two disagree. A program with no
// functions listed could not be written to; all ten programs have theirs.

import type { LiteralType } from "./literal";
import type { ProgramName } from "./program_names";

/** The shape of one input: a literal type, an array of a fixed length, or a struct's members in order. */
export type InputShape =
  | LiteralType
  | { readonly array: InputShape; readonly length: number }
  | { readonly struct: string; readonly members: readonly (readonly [string, InputShape])[] };

/**
 * A record input: one of the called program's own records, which the call spends. `program` is the
 * program that defines the record and must be the function's own; `members` are the record's
 * members after `owner`, in the order the program declares them, every one private (Leo's
 * default). A function takes two record inputs at most (`accept_extended` takes a `JobOffer` and
 * an `Extension`); the wallet sends up to two in one call and refuses a function listed with
 * more. The wallet takes each record's plaintext for its input and sends such a call with a
 * private fee only.
 */
export type RecordShape = {
  readonly record: string;
  readonly program: ProgramName;
  readonly members: readonly (readonly [string, InputShape])[];
};

/** True for a record input's shape. */
export const isRecordShape = (shape: InputShape | RecordShape): shape is RecordShape => typeof shape === "object" && shape !== null && "record" in shape;

/** One input: its name and shape, and its visibility when it differs from the function's; or a record input. */
export type InputEntry = readonly [string, InputShape] | readonly [string, InputShape, "public" | "private"] | readonly [string, RecordShape];

export type FunctionSpec = {
  /** Each input's name and shape, in the order the function takes them. */
  readonly inputs: readonly InputEntry[];
  /**
   * Whether the inputs are public or private. An input that names its own visibility (a third
   * element) overrides it: `register` and `claim_reserved` take the name privately and the kind
   * and field of work publicly.
   */
  readonly visibility: "public" | "private";
  /** Only the program's admin, calling directly, may run it; anyone else's call fails on chain. */
  readonly admin: boolean;
  /** Other programs whose state this function reads or calls, so their editions are checked too. */
  readonly touches: readonly ProgramName[];
  /**
   * The wallet sends it with a private fee only, though it takes no record: a public fee would
   * name the signer beside the call. A function that takes a record is sent with a private fee
   * only whether or not it is marked. Left out, either fee may be chosen.
   */
  readonly privateFeeOnly?: true;
};

/** One input of a function as the program writes it: its name, its Leo type, and whether it is public. */
export type InputSpec = { readonly name: string; readonly type: string; readonly visibility: "public" | "private" };

const field2 = { array: "field", length: 2 } as const;

const FACTS = {
  struct: "Facts",
  members: [
    ["work_kind", "u8"],
    ["place", "u8"],
    ["pay_type", "u8"],
    ["currency", "u8"],
    ["pay_min", "u64"],
    ["pay_max", "u64"],
    ["field_of_work", "u8"],
  ],
} as const satisfies InputShape;

const BODY = {
  struct: "Body",
  members: [
    ["length", "u16"],
    ["words", { array: "field", length: 48 }],
  ],
} as const satisfies InputShape;

/** The ML-KEM half of a posting's hiring key: algorithm id, packed length, 51 fields (room for ML-KEM-1024's 1,568 bytes). */
const HIRING_KEM = {
  struct: "HiringKem",
  members: [
    ["alg", "u8"],
    ["length", "u16"],
    ["words", { array: "field", length: 51 }],
  ],
} as const satisfies InputShape;

/** How many keys `reserve_many` takes; a zero key is an empty slot. */
export const RESERVE_BATCH = 16;

const NAMES = {
  register: { inputs: [["name", "field", "private"], ["kind", "u8"], ["field_of_work", "u8"]], visibility: "public", admin: false, touches: [] },
  release: { inputs: [], visibility: "public", admin: false, touches: [] },
  open_registration: { inputs: [], visibility: "public", admin: true, touches: [] },
  reserve: { inputs: [["key", "field"]], visibility: "public", admin: true, touches: [] },
  reserve_many: { inputs: [["keys", { array: "field", length: RESERVE_BATCH }]], visibility: "public", admin: true, touches: [] },
  reserve_for: { inputs: [["key", "field"], ["account", "address"]], visibility: "public", admin: true, touches: [] },
  unreserve: { inputs: [["key", "field"]], visibility: "public", admin: true, touches: [] },
  claim_reserved: { inputs: [["name", "field", "private"], ["kind", "u8"], ["field_of_work", "u8"]], visibility: "public", admin: true, touches: [] },
  assert_business: { inputs: [["key", "field"], ["account", "address"]], visibility: "public", admin: false, touches: [] },
  assert_person: { inputs: [["key", "field"], ["account", "address"]], visibility: "public", admin: false, touches: [] },
} as const satisfies Record<string, FunctionSpec>;

const LETTERS = {
  send: {
    inputs: [["to", "address"], ["lookup", field2], ["length", "u16"], ["body", { array: "field", length: 32 }]],
    visibility: "private",
    admin: false,
    touches: [],
  },
  send_page: {
    inputs: [["to", "address"], ["lookup", field2], ["page", "u8"], ["pages", "u8"], ["length", "u16"], ["body", { array: "field", length: 256 }]],
    visibility: "private",
    admin: false,
    touches: [],
  },
  send_many: {
    inputs: [["to", { array: "address", length: 8 }], ["lookup", field2], ["length", "u16"], ["body", { array: "field", length: 32 }]],
    visibility: "private",
    admin: false,
    touches: [],
  },
  hello: {
    inputs: [["to", "address"], ["lookup", field2], ["length", "u16"], ["body", { array: "field", length: 256 }]],
    visibility: "private",
    admin: false,
    touches: [],
  },
} as const satisfies Record<string, FunctionSpec>;

const JOBS = {
  post: {
    inputs: [["posting_id", "field"], ["business", "field"], ["facts", FACTS], ["hiring_key", field2], ["hiring_kem", HIRING_KEM], ["days", "u8"], ["body", BODY], ["valid_until", "u32"]],
    visibility: "public",
    admin: false,
    touches: ["kalux_names_v1"],
  },
  update: {
    inputs: [["posting_id", "field"], ["facts", FACTS], ["hiring_key", field2], ["hiring_kem", HIRING_KEM], ["days", "u8"], ["body", BODY]],
    visibility: "public",
    admin: false,
    touches: ["kalux_names_v1"],
  },
  close: { inputs: [["posting_id", "field"]], visibility: "public", admin: false, touches: [] },
  remove: { inputs: [["poster", "address"], ["posting_id", "field"]], visibility: "public", admin: true, touches: [] },
  set_open_cap: { inputs: [["cap", "u64"]], visibility: "public", admin: true, touches: [] },
  set_posting_fee: { inputs: [["fee", "u64"]], visibility: "public", admin: true, touches: [] },
} as const satisfies Record<string, FunctionSpec>;

const LISTING_BODY = {
  struct: "Body",
  members: [
    ["length", "u16"],
    ["words", { array: "field", length: 48 }],
  ],
} as const satisfies InputShape;

const LISTINGS = {
  publish: {
    inputs: [["listing_id", "field"], ["business", "field"], ["taking_clients", "bool"], ["body", LISTING_BODY]],
    visibility: "public",
    admin: false,
    touches: ["kalux_names_v1"],
  },
  update: {
    inputs: [["listing_id", "field"], ["taking_clients", "bool"], ["body", LISTING_BODY]],
    visibility: "public",
    admin: false,
    touches: ["kalux_names_v1"],
  },
  withdraw: { inputs: [["listing_id", "field"]], visibility: "public", admin: false, touches: [] },
  remove: { inputs: [["poster", "address"], ["listing_id", "field"]], visibility: "public", admin: true, touches: [] },
  set_open_cap: { inputs: [["cap", "u64"]], visibility: "public", admin: true, touches: [] },
  set_listing_fee: { inputs: [["fee", "u64"]], visibility: "public", admin: true, touches: [] },
} as const satisfies Record<string, FunctionSpec>;

const REQUEST_BODY = LISTING_BODY;

const ANSWER_KEY = {
  struct: "AnswerKey",
  members: [
    ["length", "u16"],
    ["words", { array: "field", length: 52 }],
  ],
} as const satisfies InputShape;

const REPLY = {
  struct: "Reply",
  members: [
    ["length", "u16"],
    ["words", { array: "field", length: 96 }],
  ],
} as const satisfies InputShape;

const REQUESTS = {
  post: {
    inputs: [["secret", "field", "private"], ["field_of_work", "u8"], ["answer_key", ANSWER_KEY], ["days", "u8"], ["body", REQUEST_BODY]],
    visibility: "public",
    admin: false,
    touches: [],
  },
  close: { inputs: [["secret", "field"]], visibility: "private", admin: false, touches: [] },
  answer: { inputs: [["request", "field"], ["reply", REPLY]], visibility: "public", admin: false, touches: ["kalux_names_v1"] },
  remove: { inputs: [["request", "field"]], visibility: "public", admin: true, touches: [] },
  set_request_fee: { inputs: [["fee", "u64"]], visibility: "public", admin: true, touches: [] },
} as const satisfies Record<string, FunctionSpec>;

const CARDS = {
  issue: { inputs: [["shown", "bool"]], visibility: "public", admin: false, touches: ["kalux_names_v1"] },
  set_shown: { inputs: [["shown", "bool"]], visibility: "public", admin: false, touches: ["kalux_names_v1"] },
} as const satisfies Record<string, FunctionSpec>;

/** The words of a review or a reply, as the reviews program takes them: a length and 32 fields (992 bytes). */
const REVIEW_TEXT = {
  struct: "Text",
  members: [
    ["length", "u16"],
    ["words", { array: "field", length: 32 }],
  ],
} as const satisfies InputShape;

/** The reviews program's records a function spends: each one's members after `owner`, in order. */
export const JOB_OFFER_RECORD = {
  record: "JobOffer",
  program: "kalux_reviews_v1",
  members: [
    ["business", "address"],
    ["offer_id", "field"],
    ["accept_by", "u32"],
    ["about", field2],
    ["kind", "u8"],
    ["terms", "field"],
    ["partner", "u16"],
    ["ext", "field"],
  ],
} as const satisfies RecordShape;

export const OFFER_COPY_RECORD = {
  record: "OfferCopy",
  program: "kalux_reviews_v1",
  members: [
    ["to", "address"],
    ["offer_id", "field"],
    ["accept_by", "u32"],
    ["about", field2],
    ["kind", "u8"],
    ["terms", "field"],
    ["partner", "u16"],
    ["ext", "field"],
  ],
} as const satisfies RecordShape;

export const EXTENSION_RECORD = {
  record: "Extension",
  program: "kalux_reviews_v1",
  members: [
    ["business", "address"],
    ["offer_id", "field"],
    ["accept_by", "u32"],
  ],
} as const satisfies RecordShape;

export const REVIEW_TICKET_RECORD = {
  record: "ReviewTicket",
  program: "kalux_reviews_v1",
  members: [
    ["business", "address"],
    ["offer_id", "field"],
    ["job", "field"],
    ["accept_by", "u32"],
  ],
} as const satisfies RecordShape;

export const AUTHORED_RECORD = {
  record: "Authored",
  program: "kalux_reviews_v1",
  members: [
    ["job", "field"],
    ["revision", "u8"],
  ],
} as const satisfies RecordShape;

const REVIEWS = {
  offer: {
    inputs: [["to", "address"], ["nonce", "field"], ["accept_by", "u32"], ["about", field2], ["kind", "u8"], ["terms", "field"], ["partner", "u16"], ["ext", "field"]],
    visibility: "private",
    admin: false,
    touches: [],
    // A public fee would name the business beside each offer (docs/architecture/HANDOFF.md, part 3, "Fees").
    privateFeeOnly: true,
  },
  extend: { inputs: [["copy", OFFER_COPY_RECORD], ["accept_by", "u32"]], visibility: "private", admin: false, touches: [] },
  accept: { inputs: [["offer", JOB_OFFER_RECORD], ["salt", "field"], ["onward", "address"], ["valid_until", "u32", "public"]], visibility: "private", admin: false, touches: [] },
  accept_extended: {
    inputs: [["offer", JOB_OFFER_RECORD], ["slip", EXTENSION_RECORD], ["salt", "field"], ["onward", "address"], ["valid_until", "u32", "public"]],
    visibility: "private",
    admin: false,
    touches: [],
  },
  review: {
    inputs: [["ticket", REVIEW_TICKET_RECORD], ["stars", "u8", "public"], ["tags", "u8", "public"], ["text", REVIEW_TEXT, "public"], ["valid_until", "u32", "public"]],
    visibility: "private",
    admin: false,
    touches: ["kalux_names_v1"],
  },
  revise: { inputs: [["authored", AUTHORED_RECORD], ["stars", "u8", "public"], ["tags", "u8", "public"], ["text", REVIEW_TEXT, "public"]], visibility: "private", admin: false, touches: [] },
  withdraw: { inputs: [["authored", AUTHORED_RECORD]], visibility: "private", admin: false, touches: [] },
  reply: { inputs: [["job", "field"], ["text", REVIEW_TEXT]], visibility: "public", admin: false, touches: [] },
  remove: { inputs: [["job", "field"]], visibility: "public", admin: true, touches: [] },
  remove_reply: { inputs: [["job", "field"]], visibility: "public", admin: true, touches: [] },
  set_offer_fee: { inputs: [["fee", "u64"]], visibility: "public", admin: true, touches: [] },
  add_partner: { inputs: [["id", "u16"]], visibility: "public", admin: true, touches: [] },
  retire_partner: { inputs: [["id", "u16"]], visibility: "public", admin: true, touches: [] },
} as const satisfies Record<string, FunctionSpec>;

const CREDENTIALS = {
  issue: { inputs: [["id", "field"]], visibility: "public", admin: false, touches: ["kalux_names_v1"] },
  revoke: { inputs: [["id", "field"], ["why", "u8"]], visibility: "public", admin: false, touches: [] },
} as const satisfies Record<string, FunctionSpec>;

/** A mark's domain: lowercase ASCII, packed into 9 fields (279 bytes of room for at most 253). */
const MARK_DOMAIN = { array: "field", length: 9 } as const;

const MARKS = {
  add_marker: { inputs: [["marker", "address"]], visibility: "public", admin: true, touches: [] },
  retire_marker: { inputs: [["marker", "address"], ["void_from", "u32"]], visibility: "public", admin: true, touches: [] },
  mark: {
    inputs: [["key", "field"], ["account", "address"], ["checks", "u8"], ["domain_len", "u16"], ["domain", MARK_DOMAIN], ["evidence", "field"], ["days", "u16"]],
    visibility: "public",
    admin: false,
    touches: ["kalux_names_v1"],
  },
  unmark: { inputs: [["key", "field"]], visibility: "public", admin: false, touches: [] },
  accept_mark: {
    inputs: [["checks", "u8"], ["domain_len", "u16"], ["domain", MARK_DOMAIN], ["evidence", "field"]],
    visibility: "public",
    admin: false,
    touches: ["kalux_names_v1"],
  },
  drop_mark: { inputs: [], visibility: "public", admin: false, touches: ["kalux_names_v1"] },
} as const satisfies Record<string, FunctionSpec>;

const OPPORTUNITY_FACTS = {
  struct: "Facts",
  members: [
    ["kind", "u8"],
    ["direction", "u8"],
    ["place", "u8"],
    ["value_type", "u8"],
    ["currency", "u8"],
    ["value_min", "u64"],
    ["value_max", "u64"],
  ],
} as const satisfies InputShape;

/** The ML-KEM half of an opportunity's response key: the layout of a posting's hiring key. */
const RESPONSE_KEM = {
  struct: "ResponseKem",
  members: [
    ["alg", "u8"],
    ["length", "u16"],
    ["words", { array: "field", length: 51 }],
  ],
} as const satisfies InputShape;

const OPPORTUNITY_BODY = BODY;

const OPPORTUNITIES = {
  post: {
    inputs: [
      ["id", "field"],
      ["business", "field"],
      ["field_of_work", "u8"],
      ["facts", OPPORTUNITY_FACTS],
      ["response_key", field2],
      ["response_kem", RESPONSE_KEM],
      ["days", "u8"],
      ["body", OPPORTUNITY_BODY],
      ["valid_until", "u32"],
    ],
    visibility: "public",
    admin: false,
    touches: ["kalux_names_v1"],
  },
  update: {
    inputs: [["id", "field"], ["facts", OPPORTUNITY_FACTS], ["response_key", field2], ["response_kem", RESPONSE_KEM], ["days", "u8"], ["body", OPPORTUNITY_BODY], ["valid_until", "u32"]],
    visibility: "public",
    admin: false,
    touches: ["kalux_names_v1"],
  },
  close: { inputs: [["id", "field"], ["valid_until", "u32"]], visibility: "public", admin: false, touches: [] },
  remove: { inputs: [["poster", "address"], ["id", "field"]], visibility: "public", admin: true, touches: [] },
  set_open_cap: { inputs: [["cap", "u64"]], visibility: "public", admin: true, touches: [] },
  set_opportunity_fee: { inputs: [["fee", "u64"]], visibility: "public", admin: true, touches: [] },
} as const satisfies Record<string, FunctionSpec>;

/** Every program's functions. A program with none listed cannot be written to. */
export const FUNCTIONS = {
  kalux_names_v1: NAMES,
  kalux_letters_v1: LETTERS,
  kalux_jobs_v1: JOBS,
  kalux_listings_v1: LISTINGS,
  kalux_requests_v1: REQUESTS,
  kalux_cards_v1: CARDS,
  kalux_reviews_v1: REVIEWS,
  kalux_credentials_v1: CREDENTIALS,
  kalux_marks_v1: MARKS,
  kalux_opportunities_v1: OPPORTUNITIES,
} as const satisfies Record<ProgramName, Record<string, FunctionSpec>>;

/** A function name of program P. */
export type FunctionName<P extends ProgramName> = keyof (typeof FUNCTIONS)[P] & string;

/** The spec of one function, or null when the program has no function of that name. */
export function functionSpec(program: ProgramName, name: string): FunctionSpec | null {
  const table = Object.hasOwn(FUNCTIONS, program) ? (FUNCTIONS[program] as Readonly<Record<string, FunctionSpec>>) : undefined;
  if (!table || typeof name !== "string" || !Object.hasOwn(table, name)) return null;
  return table[name] ?? null;
}

/** The function names of a program, in the order listed. */
export function functionNames(program: ProgramName): readonly string[] {
  const table = Object.hasOwn(FUNCTIONS, program) ? (FUNCTIONS[program] as Readonly<Record<string, FunctionSpec>>) : undefined;
  return table ? Object.keys(table) : [];
}

/** The Leo type a shape stands for, as the program writes it: `field`, `[field; 2]`, `Facts`, or a record's name. */
export function leoType(shape: InputShape | RecordShape): string {
  if (typeof shape === "string") return shape;
  if ("array" in shape) return `[${leoType(shape.array)}; ${shape.length}]`;
  if ("record" in shape) return shape.record;
  return shape.struct;
}

/** A function's inputs as the program writes them: name, Leo type and visibility, in order. A record input is private whatever the function's visibility. */
export function inputSpecs(spec: FunctionSpec): InputSpec[] {
  return spec.inputs.map(([name, shape, visibility]) => ({ name, type: leoType(shape), visibility: isRecordShape(shape) ? "private" : (visibility ?? spec.visibility) }));
}
