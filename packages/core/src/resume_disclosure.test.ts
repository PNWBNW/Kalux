import { type FactRecord, commitFacts, discloseFacts, encodeRecord, fromBase64Url, toBase64Url } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { MAX_RESUME_FACTS, MAX_RESUME_TEXT_BYTES, type Resume, type ResumeFact, factTextBytes, validateResume } from "./resume";
import {
  MAX_DISCLOSURE_CHARS,
  RESUME_DISCLOSURE_FORMAT,
  RESUME_PATH_STEPS,
  RESUME_PLACES,
  type ResumeCommitment,
  type ResumeDisclosure,
  checkResumeDisclosure,
  discloseResume,
  disclosureText,
  drawPlaces,
  factKey,
  isPlaces,
  newResumeCommitment,
  resumeRoot,
  parseRootText,
  rootText,
} from "./resume_disclosure";

// A counter-mode stand-in for the browser's generator, so a test can repeat itself.
function counter(start = 1): (n: number) => Uint8Array {
  let x = start;
  return (n) => Uint8Array.from({ length: n }, () => (x = (x * 1103515245 + 12345) >>> 0) >>> 24);
}
const real = (n: number) => crypto.getRandomValues(new Uint8Array(n));

function resumeOf(facts: unknown[]): Resume {
  const r = validateResume({ facts });
  if (!r.ok) throw new Error(JSON.stringify(r.problems));
  return r.value;
}

const RESUME = resumeOf([
  { kind: "headline", fields: { text: "Framing carpenter, ten years." } },
  { kind: "experience", fields: { role: "Lead framer", employer: "Ridge Homes", from: "2019-04", place: "Boise" } },
  { kind: "education", fields: { course: "Carpentry", school: "Valley College", year: "2015" } },
  { kind: "licence", fields: { name: "OSHA 30", expires: "2027-01" } },
  { kind: "skill", fields: { name: "Blueprint reading" } },
  { kind: "language", fields: { name: "Spanish", level: "fluent" } },
  { kind: "availability", fields: { job_kind: "full-time" } },
  { kind: "contact", fields: { method: "email", value: "sam@example.com" } },
]);

const made = (resume: Resume, commitment: ResumeCommitment, chosen: number[]): ResumeDisclosure => {
  const d = discloseResume(resume, commitment, chosen);
  if (!d.ok) throw new Error(d.reason);
  return d.value;
};

/** A copy of a disclosure with one shown fact changed by `edit`. */
const withFact = (d: ResumeDisclosure, at: number, edit: (f: ResumeDisclosure["facts"][number]) => object): unknown => ({
  ...d,
  facts: d.facts.map((f, i) => (i === at ? edit(f) : f)),
});

const flip = (b64: string, byte = 0): string => {
  const b = fromBase64Url(b64) as Uint8Array;
  b[byte] = (b[byte] as number) ^ 1;
  return toBase64Url(b);
};

describe("places", () => {
  it("draws distinct places, each one of the 64, for any number of facts a resume holds", () => {
    for (const count of [0, 1, 8, MAX_RESUME_FACTS]) {
      const places = drawPlaces(count, real);
      expect(places).toHaveLength(count);
      expect(isPlaces(places, count)).toBe(true);
    }
    expect(() => drawPlaces(MAX_RESUME_FACTS + 1, real)).toThrow();
    expect(() => drawPlaces(-1, real)).toThrow();
  });

  it("spreads facts over all 64 places, not only the first ones", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) for (const p of drawPlaces(1, real)) seen.add(p);
    expect(seen.size).toBeGreaterThan(48);
  });

  it("refuses places that cannot place the facts", () => {
    expect(isPlaces([0, 0], 2)).toBe(false);
    expect(isPlaces([0], 2)).toBe(false);
    expect(isPlaces([64], 1)).toBe(false);
    expect(isPlaces([-1], 1)).toBe(false);
    expect(isPlaces([0.5], 1)).toBe(false);
    expect(isPlaces("0", 1)).toBe(false);
    expect(isPlaces(Array(61).fill(0).map((_, i) => i), 61)).toBe(false);
  });

  it("refuses a random source that gives the wrong number of bytes", () => {
    expect(() => newResumeCommitment(2, () => new Uint8Array(3))).toThrow();
  });
});

describe("commit and disclose", () => {
  const commitment = newResumeCommitment(RESUME.facts.length, real);

  it("round-trips: the reader gets exactly the facts chosen, in the resume's order, under the worker's root", () => {
    const root = resumeRoot(RESUME, commitment) as Uint8Array;
    expect(root).toHaveLength(32);
    for (const chosen of [[0], [1, 4], [7, 2, 5], RESUME.facts.map((_, i) => i)]) {
      const d = made(RESUME, commitment, chosen);
      expect(d.format).toBe(RESUME_DISCLOSURE_FORMAT);
      expect(d.places).toBe(RESUME_PLACES);
      const checked = checkResumeDisclosure(disclosureText(d));
      expect(checked.ok, String(chosen)).toBe(true);
      if (!checked.ok) continue;
      const order = [...chosen].sort((a, b) => a - b);
      expect(checked.value.shown.map((s) => s.fact)).toEqual(order.map((i) => RESUME.facts[i]));
      expect(checked.value.shown.map((s) => s.place)).toEqual(order.map((i) => commitment.places[i]));
      expect(checked.value.root).toEqual(root);
      expect(checked.value.placesNotShown).toBe(RESUME_PLACES - chosen.length);
    }
  });

  it("takes the parsed object as well as the text", () => {
    const d = made(RESUME, commitment, [3]);
    expect(checkResumeDisclosure(d).ok).toBe(true);
    expect(checkResumeDisclosure(JSON.parse(disclosureText(d))).ok).toBe(true);
  });

  it("gives the same root, and the same fact the same salt and place, until the commitment is made again", () => {
    const a = made(RESUME, commitment, [0, 1]);
    const b = made(RESUME, commitment, [1, 5]);
    expect(a.root).toBe(b.root);
    expect(a.facts[1]).toEqual(b.facts[0]);
    const fresh = newResumeCommitment(RESUME.facts.length, real);
    const c = made(RESUME, fresh, [1]);
    expect(c.root).not.toBe(a.root);
    expect(c.facts[0]!.salt).not.toBe(a.facts[1]!.salt);
  });

  it("gives every resume the same shape: 64 places and paths of 6 steps, whether it holds 1 fact or 60", () => {
    const one = resumeOf([{ kind: "skill", fields: { name: "Roofing" } }]);
    const many = resumeOf(Array.from({ length: MAX_RESUME_FACTS }, (_, i) => ({ kind: "skill", fields: { name: `Skill ${i}` } })));
    const a = made(one, newResumeCommitment(1, real), [0]);
    const b = made(many, newResumeCommitment(MAX_RESUME_FACTS, real), [0]);
    expect(a.places).toBe(b.places);
    for (const d of [a, b]) for (const f of d.facts) expect(f.path).toHaveLength(RESUME_PATH_STEPS);
    expect(Object.keys(a.facts[0]!).sort()).toEqual(Object.keys(b.facts[0]!).sort());
  });

  it("an empty resume has no root, and a commitment for another number of facts fits nothing", () => {
    expect(resumeRoot({ facts: [] }, newResumeCommitment(0, real))).toBeNull();
    expect(resumeRoot(RESUME, newResumeCommitment(3, real))).toBeNull();
    expect(discloseResume(RESUME, newResumeCommitment(3, real), [0])).toEqual({ ok: false, reason: "no_commitment" });
    expect(discloseResume(RESUME, { seed: new Uint8Array(31), places: commitment.places }, [0])).toEqual({ ok: false, reason: "no_commitment" });
  });

  it("a disclosure of zero facts is never made, and a reader refuses one", () => {
    expect(discloseResume(RESUME, commitment, [])).toEqual({ ok: false, reason: "nothing_chosen" });
    const d = made(RESUME, commitment, [0]);
    expect(checkResumeDisclosure({ ...d, facts: [] })).toEqual({ ok: false, reason: "empty" });
  });

  it("refuses a choice that is not one of the facts, or a fact chosen twice", () => {
    for (const chosen of [[8], [-1], [0.5], [0, 0], [Number.NaN]]) expect(discloseResume(RESUME, commitment, chosen), String(chosen)).toEqual({ ok: false, reason: "bad_choice" });
  });

  it("never makes a disclosure that shows the same fact twice", () => {
    const twice = resumeOf([
      { kind: "skill", fields: { name: "Roofing" } },
      { kind: "skill", fields: { name: "Roofing" } },
    ]);
    expect(factKey(twice.facts[0]!)).toBe(factKey(twice.facts[1]!));
    expect(discloseResume(twice, newResumeCommitment(2, real), [0, 1])).toEqual({ ok: false, reason: "repeated_fact" });
  });

  it("the same resume, commitment and choice give the same text", () => {
    const fixed = newResumeCommitment(RESUME.facts.length, counter(7));
    expect(disclosureText(made(RESUME, fixed, [2, 4]))).toBe(disclosureText(made(RESUME, newResumeCommitment(RESUME.facts.length, counter(7)), [2, 4])));
  });
});

describe("a reader refuses anything changed", () => {
  const commitment = newResumeCommitment(RESUME.facts.length, real);
  const d = made(RESUME, commitment, [1, 3, 4]);
  const otherFact = toBase64Url(encodeRecord({ kind: "skill", fields: { name: "Blueprint readinG" } }));
  // Places are random: a moved fact, or one taken from another resume, must land on a place this
  // disclosure does not show, or the reader refuses it as repeated_place first (also right, but
  // not what these cases test).
  const shown = new Set(d.facts.map((f) => f.place));
  const freePlace = (from: number) => {
    let p = (from + 1) % RESUME_PLACES;
    while (shown.has(p)) p = (p + 1) % RESUME_PLACES;
    return p;
  };
  const foreign = (() => {
    for (;;) {
      const f = made(RESUME, newResumeCommitment(RESUME.facts.length, real), [4]).facts[0]!;
      if (!d.facts.slice(0, 2).some((g) => g.place === f.place)) return f;
    }
  })();

  it.each<[string, unknown, string]>([
    ["a fact's words", withFact(d, 2, (f) => ({ ...f, fact: otherFact })), "not_in_root"],
    ["one byte of a fact's words", withFact(d, 0, (f) => ({ ...f, fact: flip(f.fact, 40) })), "not_in_root"],
    ["a fact's first byte, so it is no record", withFact(d, 0, (f) => ({ ...f, fact: flip(f.fact, 0) })), "not_a_fact"],
    ["a fact's salt", withFact(d, 1, (f) => ({ ...f, salt: flip(f.salt) })), "not_in_root"],
    ["a step of a path", withFact(d, 0, (f) => ({ ...f, path: f.path.map((p, i) => (i === 3 ? flip(p) : p)) })), "not_in_root"],
    ["a path with a step missing", withFact(d, 0, (f) => ({ ...f, path: f.path.slice(1) })), "not_in_root"],
    ["two steps of a path swapped", withFact(d, 0, (f) => ({ ...f, path: [f.path[1], f.path[0], ...f.path.slice(2)] })), "not_in_root"],
    ["a fact moved to another place", withFact(d, 0, (f) => ({ ...f, place: freePlace(f.place) })), "not_in_root"],
    ["the root", { ...d, root: flip(d.root) }, "not_in_root"],
    ["a place shown twice", { ...d, facts: [d.facts[0], d.facts[0]] }, "repeated_place"],
    ["a fact from another resume's disclosure", { ...d, facts: [...d.facts.slice(0, 2), foreign] }, "not_in_root"],
  ])("%s", (_, changed, reason) => {
    expect(checkResumeDisclosure(changed)).toEqual({ ok: false, reason });
    if (typeof changed === "object") expect(checkResumeDisclosure(JSON.stringify(changed))).toEqual({ ok: false, reason });
  });

  it("the unchanged disclosure still checks", () => {
    expect(checkResumeDisclosure(disclosureText(d)).ok).toBe(true);
  });

  it("as text, takes one spelling only: what disclosureText writes", () => {
    const text = disclosureText(d);
    expect(checkResumeDisclosure(`\n  ${text}\n`).ok).toBe(true);
    const first = d.facts[0]!;
    const looksAlike: [string, string][] = [
      ["the format name with an escaped letter", text.replace(`"${RESUME_DISCLOSURE_FORMAT}"`, `"${RESUME_DISCLOSURE_FORMAT.slice(0, -1)}\\u0073"`)],
      ["a member name with an escaped letter", text.replace('"root":', '"\\u0072oot":')],
      ["a member given twice, the first another root", text.replace('"root":', `"root":"${flip(d.root)}","root":`)],
      ["the version as 1.0", text.replace('"v":1,', '"v":1.0,')],
      ["the places as 64e0", text.replace(`"places":${RESUME_PLACES},`, `"places":64e0,`)],
      ["a place written another way", text.replace(`"place":${first.place},`, `"place":${first.place}.0,`)],
      ["a space inside", text.replace('"v":1,', '"v": 1,')],
      ["a byte order mark before it", `\ufeff${text}`],
    ];
    for (const [what, changed] of looksAlike) {
      expect(changed, what).not.toBe(text);
      expect(checkResumeDisclosure(changed), what).toEqual({ ok: false, reason: "malformed" });
    }
    // The first six read, as JSON, to the very disclosure that passes: only the text differs.
    for (const [what, changed] of looksAlike.slice(0, 6)) expect(JSON.stringify(JSON.parse(changed)), what).toBe(text);
    // The same disclosure as an object, not text, is checked as it is.
    expect(checkResumeDisclosure(JSON.parse(text)).ok).toBe(true);
  });

  it("refuses the same fact shown at two places, even when both lead to the root", () => {
    const twice = resumeOf([
      { kind: "skill", fields: { name: "Roofing" } },
      { kind: "headline", fields: { text: "Roofer." } },
      { kind: "skill", fields: { name: "Roofing" } },
    ]);
    const c = newResumeCommitment(3, real);
    const a = made(twice, c, [0]);
    const b = made(twice, c, [2]);
    expect(a.root).toBe(b.root);
    expect(checkResumeDisclosure({ ...a, facts: [a.facts[0], b.facts[0]] })).toEqual({ ok: false, reason: "repeated_fact" });
  });

  it("refuses a blank or a record that is not a resume fact, even under a good root", () => {
    for (const record of [{ kind: "blank", fields: { blank: "" } }, { kind: "salary", fields: { amount: "90000" } }, { kind: "skill", fields: { name: " padded " } }] as FactRecord[]) {
      const records: FactRecord[] = Array.from({ length: RESUME_PLACES }, () => ({ kind: "blank", fields: { blank: "" } }));
      records[9] = record;
      const seed = real(32);
      const root = commitFacts(records, seed).root;
      const shown = discloseFacts(records, seed, [9]).facts[0]!;
      const disclosure = { format: RESUME_DISCLOSURE_FORMAT, v: 1, root: toBase64Url(root), places: 64, facts: [{ place: 9, salt: toBase64Url(shown.salt), fact: toBase64Url(shown.record), path: shown.path.map((p) => toBase64Url(p)) }] };
      expect(checkResumeDisclosure(disclosure), record.kind).toEqual({ ok: false, reason: "not_a_fact" });
    }
  });

  it("refuses a root it did not expect", () => {
    const root = resumeRoot(RESUME, commitment) as Uint8Array;
    expect(checkResumeDisclosure(d, { root }).ok).toBe(true);
    expect(checkResumeDisclosure(d, { root: resumeRoot(RESUME, newResumeCommitment(RESUME.facts.length, real)) as Uint8Array })).toEqual({ ok: false, reason: "other_root" });
  });

  it.each<[string, unknown, string]>([
    ["not JSON", "{", "malformed"],
    ["JSON that is not an object", "[1]", "malformed"],
    ["nothing", undefined, "malformed"],
    ["an extra part", { ...d, from: "me" }, "malformed"],
    ["a missing part", { ...d, root: undefined }, "malformed"],
    ["another format", { ...d, format: "kalux-resume" }, "malformed"],
    ["a version this app never wrote", { ...d, v: 2 }, "malformed"],
    ["another number of places", { ...d, places: 32 }, "malformed"],
    ["a short root", { ...d, root: toBase64Url(new Uint8Array(31)) }, "malformed"],
    ["a short salt", withFact(d, 0, (f) => ({ ...f, salt: toBase64Url(new Uint8Array(31)) })), "malformed"],
    ["a path of 7 steps", withFact(d, 0, (f) => ({ ...f, path: [...f.path, f.path[0]] })), "malformed"],
    ["a place past the last", withFact(d, 0, (f) => ({ ...f, place: 64 })), "malformed"],
    ["a place that is not whole", withFact(d, 0, (f) => ({ ...f, place: 1.5 })), "malformed"],
    ["a place as text", withFact(d, 0, (f) => ({ ...f, place: "3" })), "malformed"],
    ["an empty fact", withFact(d, 0, (f) => ({ ...f, fact: "" })), "malformed"],
    ["a fact that is not base64url", withFact(d, 0, (f) => ({ ...f, fact: "a+b/" })), "malformed"],
    ["an extra part in a fact", withFact(d, 0, (f) => ({ ...f, note: "x" })), "malformed"],
    ["a hole in the list", { ...d, facts: [d.facts[0], , d.facts[2]] }, "malformed"],
    ["more facts than a resume holds", { ...d, facts: Array(MAX_RESUME_FACTS + 1).fill(d.facts[0]) }, "too_many"],
    ["too much text", " ".repeat(MAX_DISCLOSURE_CHARS + 1), "too_long"],
  ])("refuses %s", (_, changed, reason) => {
    expect(checkResumeDisclosure(changed)).toEqual({ ok: false, reason });
  });

  it("never throws, whatever it is given", () => {
    for (const odd of [null, 0, true, Symbol.for("x"), () => 1, new Uint8Array(4), { facts: { length: 2 } }, Object.create(null)]) expect(checkResumeDisclosure(odd).ok).toBe(false);
    const looped: Record<string, unknown> = { ...d };
    looped.facts = [looped];
    expect(checkResumeDisclosure(looped).ok).toBe(false);
  });
});

describe("a large resume", () => {
  // 60 facts of 200 bytes of text each: the resume's whole limit of 12,000 bytes.
  const big = resumeOf(
    Array.from({ length: MAX_RESUME_FACTS }, (_, i) => ({ kind: "experience", fields: { role: `${String(i).padStart(2, "0")}${"r".repeat(118)}`, employer: "e".repeat(73), from: "2020-01" } })),
  );

  it("is at the limits", () => {
    expect(big.facts).toHaveLength(MAX_RESUME_FACTS);
    expect(factTextBytes(big.facts)).toBe(MAX_RESUME_TEXT_BYTES);
  });

  it("commits, shows every fact and checks in well under a second, and its text fits what a reader takes", () => {
    const started = performance.now();
    const c = newResumeCommitment(big.facts.length, real);
    const d = made(big, c, big.facts.map((_, i) => i));
    const text = disclosureText(d);
    const checked = checkResumeDisclosure(text);
    const took = performance.now() - started;
    expect(checked.ok && checked.value.shown.length).toBe(MAX_RESUME_FACTS);
    expect(took).toBeLessThan(1_000);
    expect(text.length).toBeLessThan(60_000);
    expect(text.length).toBeLessThan(MAX_DISCLOSURE_CHARS);
  });

  it("shows one fact of sixty just as fast", () => {
    const c = newResumeCommitment(big.facts.length, real);
    const started = performance.now();
    for (let i = 0; i < 20; i++) expect(checkResumeDisclosure(made(big, c, [i])).ok).toBe(true);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe("the root as text", () => {
  const root = Uint8Array.from({ length: 32 }, (_, i) => i * 7);

  it("is the whole root, all 64 hex characters in sixteen groups of four", () => {
    const t = rootText(root);
    expect(t).toBe("0007 0e15 1c23 2a31 383f 464d 545b 6269 7077 7e85 8c93 9aa1 a8af b6bd c4cb d2d9");
    expect(t.replace(/ /g, "")).toHaveLength(64);
  });

  it("tells apart two roots that share their first 80 bits (a prefix a worker can match by trying)", () => {
    const other = Uint8Array.from(root);
    other[31] = (other[31] ?? 0) ^ 1;
    expect(rootText(other).slice(0, 24)).toBe(rootText(root).slice(0, 24));
    expect(rootText(other)).not.toBe(rootText(root));
  });

  it("reads back as typed or pasted: groups, line breaks, upper case", () => {
    expect(parseRootText(rootText(root))).toEqual(root);
    expect(parseRootText(rootText(root).toUpperCase())).toEqual(root);
    expect(parseRootText(rootText(root).replace(/ /g, "\n"))).toEqual(root);
    expect(parseRootText(rootText(root).replace(/ /g, ""))).toEqual(root);
  });

  it.each([
    ["a short prefix", "0007 0e15 1c23 2a31 383f"],
    ["one character short", rootText(root).slice(0, -1)],
    ["one character more", `${rootText(root)}0`],
    ["a letter outside hex", rootText(root).replace("0007", "000g")],
    ["base64url", "AAcOFRwjKjE4P0ZNVFtiaXB3foWMk5qhqK-2vcTL0tk"],
    ["empty", ""],
    ["too long to read", " ".repeat(300)],
  ])("refuses %s", (_name, text) => {
    expect(parseRootText(text)).toBeNull();
  });

  it("refuses what is not text", () => {
    expect(parseRootText(null)).toBeNull();
    expect(parseRootText(root)).toBeNull();
  });

  it("lets a reader hold the full root they were given before, and refuses another", () => {
    const c = newResumeCommitment(RESUME.facts.length, real);
    const text = made(RESUME, c, [0]);
    const checked = checkResumeDisclosure(text);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    const typed = parseRootText(rootText(checked.value.root));
    expect(typed).not.toBeNull();
    expect(checkResumeDisclosure(text, { root: typed! }).ok).toBe(true);
    const near = Uint8Array.from(typed!);
    near[31] = (near[31] ?? 0) ^ 1;
    expect(checkResumeDisclosure(text, { root: near })).toEqual({ ok: false, reason: "other_root" });
  });
});

// Keep the type import used: a fact is a resume fact.
const _typed: ResumeFact = RESUME.facts[0]!;
void _typed;
