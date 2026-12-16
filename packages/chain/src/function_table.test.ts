// The function table against the programs themselves: every entry function in each
// programs/<name>/src/main.leo is in the table with the same inputs, no more and no fewer, the
// admin flag matches the program's owner check, each input's visibility matches, and every
// other program the function reads is in its touches.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FUNCTIONS, type FunctionSpec, functionNames, functionSpec, inputSpecs, isRecordShape, leoType } from "./function_table";
import { PROGRAM_NAMES, type ProgramName } from "./program_names";

const PROGRAMS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "programs");

type LeoFunction = { name: string; params: [string, string][]; visibilities: string[]; body: string };

function source(program: ProgramName): string | null {
  const path = join(PROGRAMS, program, "src", "main.leo");
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

/** The entry functions: `fn` at the program block's own level, with their parameters and body. */
function entryFunctions(text: string): LeoFunction[] {
  const code = text.replace(/\/\/[^\n]*/g, "");
  const out: LeoFunction[] = [];
  const re = /^ {4}fn (\w+)\(([^)]*)\)/gm;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    const raw = m[2]!
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    const params = raw.map((p) => {
      const [lhs, type] = p.split(/:\s*/) as [string, string];
      return [lhs.replace(/^(public|private|constant)\s+/, "").trim(), type.trim()] as [string, string];
    });
    const visibilities = raw.map((p) => (/^public\s/.test(p) ? "public" : "private"));
    const start = m.index;
    const next = code.slice(start + 1).search(/^ {4}(fn |constructor)/m);
    out.push({ name: m[1]!, params, visibilities, body: next === -1 ? code.slice(start) : code.slice(start, start + 1 + next) });
  }
  return out;
}

function structs(text: string): Map<string, [string, string][]> {
  const code = text.replace(/\/\/[^\n]*/g, "");
  const found = new Map<string, [string, string][]>();
  for (const m of code.matchAll(/struct (\w+) \{([^}]*)\}/g)) {
    const members = m[2]!
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.split(/:\s*/).map((x) => x.trim()) as [string, string]);
    found.set(m[1]!, members);
  }
  return found;
}

/** Each record a program declares: its members as written, a visibility word included, so a member declared public never matches a record shape. */
function records(text: string): Map<string, [string, string][]> {
  const code = text.replace(/\/\/[^\n]*/g, "");
  const found = new Map<string, [string, string][]>();
  for (const m of code.matchAll(/record (\w+) \{([^}]*)\}/g)) {
    const members = m[2]!
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.split(/:\s*/).map((x) => x.trim()) as [string, string]);
    found.set(m[1]!, members);
  }
  return found;
}

describe("the function table matches the programs", () => {
  for (const program of PROGRAM_NAMES) {
    const text = source(program);
    if (text === null) {
      it(`${program} is not written yet, so it has no functions`, () => {
        expect(functionNames(program)).toEqual([]);
      });
      continue;
    }

    const fns = entryFunctions(text);
    const structMap = structs(text);
    const recordMap = records(text);

    it(`${program}: the same entry functions`, () => {
      expect(fns.length).toBeGreaterThan(0);
      expect([...functionNames(program)].sort()).toEqual(fns.map((f) => f.name).sort());
    });

    for (const fn of fns) {
      it(`${program}/${fn.name}: the same inputs, admin flag and touches`, () => {
        const spec = functionSpec(program, fn.name)!;
        expect(spec.inputs.map(([n, s]) => [n, leoType(s)])).toEqual(fn.params);
        for (const [, shape] of spec.inputs) {
          if (typeof shape === "object" && "struct" in shape) {
            expect(shape.members.map(([n, s]) => [n, leoType(s)])).toEqual(structMap.get(shape.struct));
          }
          // A record input is one of the program's own records, with the members the program declares after `owner`.
          if (isRecordShape(shape)) {
            expect(shape.program).toBe(program);
            expect([["owner", "address"], ...shape.members.map(([n, s]) => [n, leoType(s)])]).toEqual(recordMap.get(shape.record));
          }
        }
        // Two at most: the reviews program's `accept_extended` spends an offer and a slip.
        expect(spec.inputs.filter(([, shape]) => isRecordShape(shape)).length).toBeLessThanOrEqual(2);
        expect(fn.visibilities).toEqual(spec.inputs.map(([, , v]) => v ?? spec.visibility));
        // Admin-only means the caller must be the owner; kalux_marks_v1's `mark` and `unmark` also
        // name the owner, as one way among others to replace or end a mark, and are not admin-only.
        expect(spec.admin).toBe(/assert_eq\(admin_caller, std::ctx::program_owner\(\)\)/.test(fn.body));
        const others = PROGRAM_NAMES.filter((p) => p !== program && fn.body.includes(`${p}.aleo`));
        expect([...spec.touches].sort()).toEqual(others.sort());
      });
    }
  }

  it("marks one function private fee only, the reviews program's offer, which takes no record", () => {
    const marked = PROGRAM_NAMES.flatMap((p) => functionNames(p).filter((fn) => functionSpec(p, fn)!.privateFeeOnly !== undefined).map((fn) => `${p}/${fn}`));
    expect(marked).toEqual(["kalux_reviews_v1/offer"]);
    const offer = functionSpec("kalux_reviews_v1", "offer")!;
    expect(offer.privateFeeOnly).toBe(true);
    expect(offer.admin).toBe(false);
    expect(offer.inputs.some(([, shape]) => isRecordShape(shape))).toBe(false);
  });

  it("refuses a name that is not a function of the program, inherited names included", () => {
    expect(functionSpec("kalux_names_v1", "transfer")).toBeNull();
    expect(functionSpec("kalux_names_v1", "toString")).toBeNull();
    expect(functionSpec("kalux_names_v1", "__proto__")).toBeNull();
    expect(functionSpec("nope" as ProgramName, "register")).toBeNull();
  });

  it("reads a record input as the record's name, private whatever the function's visibility", () => {
    // A made-up record of a made-up program, so the shape is tested apart from the reviews program's records.
    const TICKET = { record: "Ticket", program: "kalux_tickets_v1" as ProgramName, members: [["job", "field"], ["seats", { array: "u8", length: 2 }]] } as const;
    const spec: FunctionSpec = { inputs: [["ticket", TICKET], ["stars", "u8"], ["note", "field", "private"]], visibility: "public", admin: false, touches: [] };
    expect(isRecordShape(TICKET)).toBe(true);
    expect(isRecordShape("field")).toBe(false);
    expect(isRecordShape({ array: "field", length: 2 })).toBe(false);
    expect(isRecordShape({ struct: "Body", members: [["record", "field"]] })).toBe(false);
    expect(leoType(TICKET)).toBe("Ticket");
    expect(inputSpecs(spec)).toEqual([
      { name: "ticket", type: "Ticket", visibility: "private" },
      { name: "stars", type: "u8", visibility: "public" },
      { name: "note", type: "field", visibility: "private" },
    ]);
  });

  it("reads each record a program declares, a visibility word kept", () => {
    const text = "program x.aleo {\n    record Ticket {\n        owner: address,\n        job: field, // the job\n        public seats: [u8; 2],\n    }\n}\n";
    expect([...records(text)]).toEqual([["Ticket", [["owner", "address"], ["job", "field"], ["public seats", "[u8; 2]"]]]]);
    expect(records(source("kalux_letters_v1")!).get("Letter")).toEqual([["owner", "address"], ["lookup", "[field; 2]"], ["length", "u16"], ["body", "[field; 32]"]]);
  });

  it("has an entry for every program in the program table", () => {
    expect(Object.keys(FUNCTIONS).sort()).toEqual([...PROGRAM_NAMES].sort());
  });
});
