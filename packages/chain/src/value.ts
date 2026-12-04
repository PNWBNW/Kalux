// Aleo plaintext values: literals, arrays and structs with named members, as the explorer returns
// a mapping value and as the wallet returns a record's plaintext (where each literal carries a
// visibility, `100u64.private`).
//
//   value   := literal visibility? | "[" value ("," value)* "]" | "{" member ("," member)* "}"
//   member  := name ":" value
//   visibility := ".private" | ".public" | ".constant"
//
// Spaces, tabs and line breaks may sit between any two parts. Strict: no trailing comma, no empty
// array or struct (Aleo has neither), no repeated member, nothing after the value. `formatValue`
// writes the one-line form, which the wallet accepts as an input; `parseValue(formatValue(v))`
// gives `v` back.

import { type Literal, type LiteralFailure, formatLiteral, parseLiteral } from "./literal";
import { type Result, fail, ok } from "./result";

export type Visibility = "private" | "public" | "constant";

export type AleoValue =
  | { readonly kind: "literal"; readonly literal: Literal; readonly visibility?: Visibility }
  | { readonly kind: "array"; readonly items: readonly AleoValue[] }
  | { readonly kind: "struct"; readonly members: readonly (readonly [string, AleoValue])[] };

export type ValueFailure = LiteralFailure | "malformed" | "too_deep" | "too_large" | "duplicate_member";

/** Aleo's own limits: 32 levels of nesting, 2048 array elements, 32 members of a struct. */
export const MAX_VALUE_DEPTH = 32;
export const MAX_ARRAY_ITEMS = 2048;
export const MAX_STRUCT_MEMBERS = 32;
/** The longest text this parses: well above an array of 2048 fields with a visibility each. */
export const MAX_VALUE_CHARS = 1 << 20;

const MEMBER_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,30}$/;
const TOKEN_CHAR = /[A-Za-z0-9_\-.]/;

class Fault {
  constructor(readonly reason: ValueFailure) {}
}

class Reader {
  at = 0;
  constructor(readonly text: string) {}

  space(): void {
    while (this.at < this.text.length && " \t\n\r".includes(this.text[this.at]!)) this.at++;
  }

  peek(): string | undefined {
    return this.text[this.at];
  }

  expect(c: string): void {
    this.space();
    if (this.text[this.at] !== c) throw new Fault("malformed");
    this.at++;
  }

  token(): string {
    this.space();
    const start = this.at;
    while (this.at < this.text.length && TOKEN_CHAR.test(this.text[this.at]!)) this.at++;
    if (this.at === start) throw new Fault("malformed");
    return this.text.slice(start, this.at);
  }

  value(depth: number): AleoValue {
    if (depth > MAX_VALUE_DEPTH) throw new Fault("too_deep");
    this.space();
    const c = this.peek();
    if (c === "[") return this.array(depth);
    if (c === "{") return this.struct(depth);
    return this.literal();
  }

  literal(): AleoValue {
    const token = this.token();
    let text = token;
    let visibility: Visibility | undefined;
    const dot = token.lastIndexOf(".");
    if (dot !== -1) {
      const suffix = token.slice(dot + 1);
      if (suffix !== "private" && suffix !== "public" && suffix !== "constant") throw new Fault("malformed");
      visibility = suffix;
      text = token.slice(0, dot);
    }
    const parsed = parseLiteral(text);
    if (!parsed.ok) throw new Fault(parsed.reason);
    return visibility ? { kind: "literal", literal: parsed.value, visibility } : { kind: "literal", literal: parsed.value };
  }

  array(depth: number): AleoValue {
    this.expect("[");
    const items: AleoValue[] = [];
    for (;;) {
      if (items.length === MAX_ARRAY_ITEMS) throw new Fault("too_large");
      items.push(this.value(depth + 1));
      this.space();
      if (this.peek() === ",") {
        this.at++;
        continue;
      }
      this.expect("]");
      return { kind: "array", items };
    }
  }

  struct(depth: number): AleoValue {
    this.expect("{");
    const members: [string, AleoValue][] = [];
    const seen = new Set<string>();
    for (;;) {
      if (members.length === MAX_STRUCT_MEMBERS) throw new Fault("too_large");
      const name = this.token();
      if (!MEMBER_NAME.test(name)) throw new Fault("malformed");
      if (seen.has(name)) throw new Fault("duplicate_member");
      seen.add(name);
      this.expect(":");
      members.push([name, this.value(depth + 1)]);
      this.space();
      if (this.peek() === ",") {
        this.at++;
        continue;
      }
      this.expect("}");
      return { kind: "struct", members };
    }
  }
}

/** A value from its text. Never throws. */
export function parseValue(text: string): Result<AleoValue, ValueFailure> {
  if (typeof text !== "string") return fail("malformed");
  if (text.length > MAX_VALUE_CHARS) return fail("too_large");
  const reader = new Reader(text);
  try {
    const value = reader.value(1);
    reader.space();
    if (reader.at !== text.length) return fail("malformed");
    return ok(value);
  } catch (e) {
    if (e instanceof Fault) return fail(e.reason);
    throw e;
  }
}

/** A value's one-line text, checking every literal and name on the way. */
export function formatValue(value: AleoValue): Result<string, ValueFailure> {
  try {
    return ok(write(value, 1));
  } catch (e) {
    if (e instanceof Fault) return fail(e.reason);
    throw e;
  }
}

function write(value: AleoValue, depth: number): string {
  if (depth > MAX_VALUE_DEPTH) throw new Fault("too_deep");
  switch (value.kind) {
    case "literal": {
      const text = formatLiteral(value.literal);
      if (!text.ok) throw new Fault(text.reason);
      if (value.visibility === undefined) return text.value;
      if (value.visibility !== "private" && value.visibility !== "public" && value.visibility !== "constant") throw new Fault("malformed");
      return `${text.value}.${value.visibility}`;
    }
    case "array":
      if (value.items.length === 0) throw new Fault("malformed");
      if (value.items.length > MAX_ARRAY_ITEMS) throw new Fault("too_large");
      return `[${value.items.map((v) => write(v, depth + 1)).join(", ")}]`;
    case "struct": {
      if (value.members.length === 0) throw new Fault("malformed");
      if (value.members.length > MAX_STRUCT_MEMBERS) throw new Fault("too_large");
      const names = new Set<string>();
      const parts = value.members.map(([name, v]) => {
        if (!MEMBER_NAME.test(name)) throw new Fault("malformed");
        if (names.has(name)) throw new Fault("duplicate_member");
        names.add(name);
        return `${name}: ${write(v, depth + 1)}`;
      });
      return `{ ${parts.join(", ")} }`;
    }
    default:
      throw new Fault("malformed");
  }
}
