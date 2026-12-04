// The function table against the programs themselves: every entry function in each
// programs/<name>/src/main.leo is in the table with the same inputs, no more and no fewer, the
// admin flag matches the program's owner check, each input's visibility matches, and every
// other program the function reads is in its touches.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FUNCTIONS, functionNames, functionSpec, leoType } from "./function_table";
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
        }
        expect(fn.visibilities).toEqual(spec.inputs.map(([, , v]) => v ?? spec.visibility));
        expect(spec.admin).toBe(/std::ctx::program_owner\(\)/.test(fn.body));
        const others = PROGRAM_NAMES.filter((p) => p !== program && fn.body.includes(`${p}.aleo`));
        expect([...spec.touches].sort()).toEqual(others.sort());
      });
    }
  }

  it("refuses a name that is not a function of the program, inherited names included", () => {
    expect(functionSpec("kalux_names_v1", "transfer")).toBeNull();
    expect(functionSpec("kalux_names_v1", "toString")).toBeNull();
    expect(functionSpec("kalux_names_v1", "__proto__")).toBeNull();
    expect(functionSpec("nope" as ProgramName, "register")).toBeNull();
  });

  it("has an entry for every program in the program table", () => {
    expect(Object.keys(FUNCTIONS).sort()).toEqual([...PROGRAM_NAMES].sort());
  });
});
