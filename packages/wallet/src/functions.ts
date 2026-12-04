// The functions of this app's programs that a write may call, with the shape of each input, from
// programs/README.md (the programs' contract) and each program's src/main.leo.
//
// This table belongs beside the program names in @kalux/chain (rule K-09: program and function
// names come from one table). It lives here until chain carries it, and it is typed by chain's
// ProgramName, so a program chain does not know cannot be listed. A planned program that is not
// written yet has no functions, so nothing can be sent to it.
//
// The shapes let the write path refuse a malformed input before the wallet is asked. They are a
// copy of the programs' signatures: a test reads each main.leo and fails if the two disagree.

import type { LiteralType, ProgramName } from "@kalux/chain";

/** The shape of one input: a literal type, an array of a fixed length, or a struct's members in order. */
export type InputShape =
  | LiteralType
  | { readonly array: InputShape; readonly length: number }
  | { readonly struct: string; readonly members: readonly (readonly [string, InputShape])[] };

export type FunctionSpec = {
  /** Each input's name and shape, in the order the function takes them. */
  readonly inputs: readonly (readonly [string, InputShape])[];
  /** Only the program's admin, calling directly, may run it; anyone else's call fails on chain. */
  readonly admin: boolean;
  /** Other programs whose state this function reads or calls, so their editions are checked too. */
  readonly touches: readonly ProgramName[];
};

const field2 = { array: "field", length: 2 } as const;

const FACTS = {
  struct: "Facts",
  members: [
    ["work_kind", "u8"],
    ["place", "u8"],
    ["pay_type", "u8"],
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

const NAMES_FUNCTIONS = {
  register: { inputs: [["name", "field"], ["kind", "u8"], ["field_of_work", "u8"]], admin: false, touches: [] },
  release: { inputs: [], admin: false, touches: [] },
  reserve: { inputs: [["name", "field"]], admin: true, touches: [] },
  unreserve: { inputs: [["name", "field"]], admin: true, touches: [] },
  claim_reserved: { inputs: [["name", "field"], ["kind", "u8"], ["field_of_work", "u8"]], admin: true, touches: [] },
  assert_business: { inputs: [["name", "field"], ["account", "address"]], admin: false, touches: [] },
  assert_person: { inputs: [["name", "field"], ["account", "address"]], admin: false, touches: [] },
} as const satisfies Record<string, FunctionSpec>;

const LETTERS_FUNCTIONS = {
  send: {
    inputs: [["to", "address"], ["lookup", field2], ["length", "u16"], ["body", { array: "field", length: 32 }]],
    admin: false,
    touches: [],
  },
  send_page: {
    inputs: [["to", "address"], ["lookup", field2], ["page", "u8"], ["pages", "u8"], ["length", "u16"], ["body", { array: "field", length: 256 }]],
    admin: false,
    touches: [],
  },
  send_many: {
    inputs: [["to", { array: "address", length: 8 }], ["lookup", field2], ["length", "u16"], ["body", { array: "field", length: 32 }]],
    admin: false,
    touches: [],
  },
} as const satisfies Record<string, FunctionSpec>;

const JOBS_FUNCTIONS = {
  post: {
    inputs: [["posting_id", "field"], ["business", "field"], ["facts", FACTS], ["hiring_key", field2], ["days", "u8"], ["body", BODY]],
    admin: false,
    touches: ["kalux_names_v1"],
  },
  update: {
    inputs: [["posting_id", "field"], ["facts", FACTS], ["hiring_key", field2], ["days", "u8"], ["body", BODY]],
    admin: false,
    touches: ["kalux_names_v1"],
  },
  close: { inputs: [["posting_id", "field"]], admin: false, touches: [] },
  remove: { inputs: [["poster", "address"], ["posting_id", "field"]], admin: true, touches: [] },
  set_open_cap: { inputs: [["cap", "u64"]], admin: true, touches: [] },
  set_posting_fee: { inputs: [["fee", "u64"]], admin: true, touches: [] },
} as const satisfies Record<string, FunctionSpec>;

/** Every program's functions. A program with none listed cannot be written to. */
export const FUNCTIONS = {
  kalux_names_v1: NAMES_FUNCTIONS,
  kalux_letters_v1: LETTERS_FUNCTIONS,
  kalux_jobs_v1: JOBS_FUNCTIONS,
  kalux_listings_v1: {},
  kalux_requests_v1: {},
  kalux_cards_v1: {},
} as const satisfies Record<ProgramName, Record<string, FunctionSpec>>;

/** A function name of program P. */
export type FunctionName<P extends ProgramName> = keyof (typeof FUNCTIONS)[P] & string;

/** The spec of one function, or null when the program has no function of that name. */
export function functionSpec(program: ProgramName, name: string): FunctionSpec | null {
  const table = FUNCTIONS[program] as Readonly<Record<string, FunctionSpec>> | undefined;
  if (!table || typeof name !== "string" || !Object.hasOwn(table, name)) return null;
  return table[name] ?? null;
}

/** The function names of a program, in the order listed. */
export function functionNames(program: ProgramName): readonly string[] {
  const table = FUNCTIONS[program] as Readonly<Record<string, FunctionSpec>> | undefined;
  return table ? Object.keys(table) : [];
}
