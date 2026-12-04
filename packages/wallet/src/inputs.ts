// Checking a write's inputs against the function's spec, before the wallet is asked.
//
// Each input must be an Aleo value in the one-line form @kalux/chain's formatValue writes, with
// no visibility suffix, and of exactly the shape the function takes: the right literal type, an
// array of the right length, a struct with the right members in the right order. Anything else is
// refused, so the wallet never proves a call the program would reject for its shape, and no input
// the app did not build through chain's codecs reaches the wallet.

import { type AleoValue, type ValueFailure, formatValue, parseValue } from "@kalux/chain";
import type { FunctionSpec, InputShape } from "./functions";

export type InputProblem = ValueFailure | "not_text" | "visibility" | "not_canonical" | "wrong_shape";

export type InputCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "wrong_input_count"; readonly expected: number; readonly found: number }
  | { readonly ok: false; readonly reason: "bad_input"; readonly index: number; readonly name: string; readonly problem: InputProblem };

function hasVisibility(value: AleoValue): boolean {
  switch (value.kind) {
    case "literal":
      return value.visibility !== undefined;
    case "array":
      return value.items.some(hasVisibility);
    case "struct":
      return value.members.some(([, v]) => hasVisibility(v));
  }
}

/** True when `value` has exactly the shape `shape`. */
export function fitsShape(value: AleoValue, shape: InputShape): boolean {
  if (typeof shape === "string") return value.kind === "literal" && value.literal.type === shape;
  if ("array" in shape) {
    return value.kind === "array" && value.items.length === shape.length && value.items.every((item) => fitsShape(item, shape.array));
  }
  if (value.kind !== "struct" || value.members.length !== shape.members.length) return false;
  return shape.members.every(([name, member], i) => {
    const found = value.members[i];
    return found !== undefined && found[0] === name && fitsShape(found[1], member);
  });
}

/** Checks every input of a call against its function's spec. Never throws. */
export function checkInputs(spec: FunctionSpec, inputs: unknown): InputCheck {
  if (!Array.isArray(inputs)) return { ok: false, reason: "wrong_input_count", expected: spec.inputs.length, found: 0 };
  if (inputs.length !== spec.inputs.length) return { ok: false, reason: "wrong_input_count", expected: spec.inputs.length, found: inputs.length };
  for (let index = 0; index < inputs.length; index++) {
    const [name, shape] = spec.inputs[index]!;
    const bad = (problem: InputProblem): InputCheck => ({ ok: false, reason: "bad_input", index, name, problem });
    const text: unknown = inputs[index];
    if (typeof text !== "string") return bad("not_text");
    const parsed = parseValue(text);
    if (!parsed.ok) return bad(parsed.reason);
    if (hasVisibility(parsed.value)) return bad("visibility");
    const canonical = formatValue(parsed.value);
    if (!canonical.ok || canonical.value !== text) return bad("not_canonical");
    if (!fitsShape(parsed.value, shape)) return bad("wrong_shape");
  }
  return { ok: true };
}
