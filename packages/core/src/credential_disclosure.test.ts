import { type FactRecord, commitFacts, discloseFacts, encodeRecord, fromBase64Url, toBase64Url } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import { credentialRecords, validateCredentialFacts } from "./credential";
import {
  type CheckedPresentation,
  type CredentialChainView,
  type CredentialPresentation,
  type CredentialReport,
  CREDENTIAL_REFUSAL_TEXT,
  MAX_PRESENTATION_CHARS,
  type ReaderContext,
  checkCredentialPresentation,
  credentialWords,
  issuerLooksLike,
  judgeCredential,
  presentCredential,
  presentationText,
} from "./credential_disclosure";
import { type OpenedCredential, credentialId, credentialOpening, holderCommitment, holderLock, parseCredentialOpening, prepareCredential } from "./credential_id";

const run = (start: number, length: number) => Uint8Array.from({ length }, (_, i) => (start + i) & 0xff);
const SUBJECT = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const ISSUER = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z";
const OTHER = `aleo1${"q".repeat(57)}z`;
const ADMIN = `aleo1${"l".repeat(57)}a`;
const NAME = "ridge-homes";
const NAME_KEY = 12345n;

const EMPLOYMENT = { kind: "employment", fields: { role: "Site lead", from: "2024-03", to: "", place: "Yakima", hours: "full-time", summary: "Ran a crew of six." } };

/** The worker's secret is the bytes 1 to 32; the business is given its lock and makes the commitment for `subject`. */
function opened(raw: unknown = EMPLOYMENT, name = NAME, subject = SUBJECT): OpenedCredential {
  const facts = validateCredentialFacts(raw);
  const lock = holderLock(run(1, 32));
  if (!facts.ok || !lock.ok) throw new Error("fixture");
  const made = prepareCredential({ issuer: ISSUER, issuerName: name, subject, lock: lock.value, facts: facts.value, seed: run(100, 32) });
  if (!made.ok) throw new Error(made.reason);
  const back = parseCredentialOpening(credentialOpening({ ...made.value, secret: run(1, 32) }));
  if (!back.ok) throw new Error(back.reason);
  return back.value;
}

function shown(chosen: number[] = [1, 3, 4], bind = false, raw: unknown = EMPLOYMENT): CredentialPresentation {
  const p = presentCredential(opened(raw), chosen, bind);
  if (!p.ok) throw new Error(p.reason);
  return p.value;
}

/** A presentation as plain JSON, to change by hand. */
const plain = (p: CredentialPresentation) => JSON.parse(presentationText(p)) as Record<string, any>;

function checked(p: unknown = shown()): CheckedPresentation {
  const c = checkCredentialPresentation(p);
  if (!c.ok) throw new Error(c.reason);
  return c.value;
}

const CHAIN: CredentialChainView = {
  entry: { issuerKey: NAME_KEY, status: 1, issuedAt: 1_200, changedAt: 1_200 },
  issuerNameKey: NAME_KEY,
  nameOwner: ISSUER,
  releasedBy: null,
  reserved: false,
  reservedFor: null,
  subjectIsBusiness: false,
  admin: ADMIN,
};
const PASTED: ReaderContext = { where: "pasted", sender: null, today: "2026-12", known: [] };

function report(p: unknown = shown(), chain: Partial<CredentialChainView> = {}, context: Partial<ReaderContext> = {}): CredentialReport {
  const r = judgeCredential(checked(p), { ...CHAIN, ...chain }, { ...PASTED, ...context });
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

const allWords = (r: CredentialReport) => {
  const w = credentialWords(r);
  return [...w.warnings, w.heading, ...w.facts.map((f) => `${f.label}: ${f.value}`), ...w.notes];
};

describe("making a presentation", () => {
  it("shows place 0 and the places chosen, in place order, and never the seed", () => {
    const p = shown([4, 1]);
    expect(p.facts.map((f) => f.place)).toEqual([0, 1, 4]);
    expect(p.facts.every((f) => f.path.length === 3)).toBe(true);
    expect(presentationText(p)).not.toContain(toBase64Url(run(100, 32)));
    expect(p.bound).toBeUndefined();
  });

  it("binds only when asked, with the worker's account and secret", () => {
    expect(shown([1], true).bound).toEqual({ subject: SUBJECT, secret: toBase64Url(run(1, 32)) });
  });

  it("is the same every time for the same choice", () => {
    expect(presentationText(shown([1, 2]))).toBe(presentationText(shown([2, 1])));
  });

  it("refuses an empty choice, place 0, a blank place, a place past 7, a repeat", () => {
    const o = opened();
    expect(presentCredential(o, [], false)).toEqual({ ok: false, reason: "nothing_chosen" });
    for (const bad of [[0], [7], [8], [1, 1], [1.5], [-1]]) expect(presentCredential(o, bad, false), String(bad)).toEqual({ ok: false, reason: "bad_choice" });
  });
});

describe("the reader's pure check", () => {
  it("passes a presentation and gives the id the issuer stored it under", () => {
    const o = opened();
    const c = checked(presentationText(shown()));
    expect(c.id).toBe(o.id);
    expect(c.kind).toBe("employment");
    expect(c.shown.map((f) => [f.place, f.name, f.value])).toEqual([
      [1, "role", "Site lead"],
      [3, "to", ""],
      [4, "place", "Yakima"],
    ]);
    expect(c.subject).toBeNull();
    expect(checked(shown([1], true)).subject).toBe(SUBJECT);
  });

  /** Moves one shown fact to another, still in the same tree. */
  const swapFact = (p: Record<string, any>, from: number, to: number) => ({ ...p, facts: p.facts.map((f: any, i: number) => (i === to ? { ...f, fact: p.facts[from].fact } : f)) });
  const flip = (b64: string) => {
    const b = fromBase64Url(b64) as Uint8Array;
    b[b.length - 1] = (b[b.length - 1] as number) ^ 1;
    return toBase64Url(b);
  };

  it.each<[string, () => unknown, string]>([
    ["place 0 hidden", () => ({ ...plain(shown()), facts: plain(shown()).facts.slice(1) }), "no_header"],
    ["only place 0 shown", () => ({ ...plain(shown()), facts: plain(shown()).facts.slice(0, 1) }), "empty"],
    ["nothing shown", () => ({ ...plain(shown()), facts: [] }), "no_header"],
    ["a fact changed", () => swapFact(plain(shown()), 1, 2), "repeated_fact"],
    ["a fact's bytes changed", () => ({ ...plain(shown()), facts: plain(shown()).facts.map((f: any, i: number) => (i === 1 ? { ...f, fact: flip(f.fact) } : f)) }), "not_in_root"],
    ["a salt changed", () => ({ ...plain(shown()), facts: plain(shown()).facts.map((f: any, i: number) => (i === 1 ? { ...f, salt: flip(f.salt) } : f)) }), "not_in_root"],
    ["a path changed", () => ({ ...plain(shown()), facts: plain(shown()).facts.map((f: any, i: number) => (i === 1 ? { ...f, path: [flip(f.path[0]), ...f.path.slice(1)] } : f)) }), "not_in_root"],
    ["a fact moved to another place", () => ({ ...plain(shown()), facts: plain(shown()).facts.map((f: any, i: number) => (i === 1 ? { ...f, place: 2 } : f)) }), "not_in_root"],
    ["a place repeated", () => ({ ...plain(shown()), facts: [...plain(shown()).facts, plain(shown()).facts[1]] }), "repeated_place"],
    ["a root the facts do not lead to", () => ({ ...plain(shown()), root: toBase64Url(run(7, 32)) }), "not_in_root"],
    ["a seed included", () => ({ ...plain(shown()), seed: toBase64Url(run(100, 32)) }), "malformed"],
    ["another format", () => ({ ...plain(shown()), format: "kalux-resume-facts" }), "malformed"],
    ["another version", () => ({ ...plain(shown()), v: 2 }), "malformed"],
    ["another count of places", () => ({ ...plain(shown()), places: 64 }), "malformed"],
    ["an issuer name that is not valid", () => ({ ...plain(shown()), issuerName: "Ridge Homes" }), "malformed"],
    ["an issuer that is not an address", () => ({ ...plain(shown()), issuer: ISSUER.toUpperCase() }), "malformed"],
    ["a path of four steps", () => ({ ...plain(shown()), facts: plain(shown()).facts.map((f: any) => ({ ...f, path: [...f.path, f.path[0]] })) }), "malformed"],
    ["bound with only a subject", () => ({ ...plain(shown()), bound: { subject: SUBJECT } }), "malformed"],
    ["text that is not JSON", () => "{", "malformed"],
    ["text past the maximum", () => " ".repeat(MAX_PRESENTATION_CHARS + 1), "too_long"],
  ])("refuses %s", (_, make, reason) => {
    expect(checkCredentialPresentation(make())).toEqual({ ok: false, reason });
  });

  it("refuses bound whose account and secret do not make the holder commitment", () => {
    const p = plain(shown([1], true));
    expect(checkCredentialPresentation({ ...p, bound: { ...p.bound, subject: OTHER } })).toEqual({ ok: false, reason: "other_holder" });
    expect(checkCredentialPresentation({ ...p, bound: { ...p.bound, secret: toBase64Url(run(2, 32)) } })).toEqual({ ok: false, reason: "other_holder" });
    // The lock is no secret: the business holds it, and it does not open the commitment.
    const lock = holderLock(run(1, 32));
    if (!lock.ok) throw new Error("lock");
    expect(checkCredentialPresentation({ ...p, bound: { ...p.bound, secret: toBase64Url(lock.value) } })).toEqual({ ok: false, reason: "other_holder" });
  });

  it("an ask made with another account's secret cannot be bound by that account", () => {
    // Bob (OTHER) holds the secret; Alice (SUBJECT), who did the work, sends its lock from her
    // own account. The business's app makes the commitment for the account in the conversation,
    // Alice's, so Bob cannot show the credential as issued to him: the reader refuses it before
    // any chain read, and nothing reaches "Issued to the account that sent it."
    const made = opened();
    const asBob = { ...plain(shown([1], true)), bound: { subject: OTHER, secret: toBase64Url(run(1, 32)) } };
    expect(checkCredentialPresentation(asBob)).toEqual({ ok: false, reason: "other_holder" });
    // Putting in the commitment Bob's account and secret do make gives another id: nothing was issued under it.
    const bobs = holderCommitment(OTHER, run(1, 32));
    if (!bobs.ok) throw new Error("holder");
    const swapped = checkCredentialPresentation({ ...asBob, holder: toBase64Url(bobs.value) });
    expect(swapped.ok && swapped.value.id).not.toBe(made.id);
    expect(swapped.ok && judgeCredential(swapped.value, { ...CHAIN, entry: null }, { where: "application", sender: OTHER, today: "2026-12", known: [] })).toEqual({
      ok: false,
      reason: "not_issued",
    });
    // Sent by Bob but bound, truthfully, to Alice's account, it is set apart.
    const truthful = report(shown([1], true), {}, { where: "application", sender: OTHER });
    expect(truthful.holder).toEqual({ state: "other_account", subject: SUBJECT });
    expect(truthful.setApart).toBe(true);
    // And Alice's own stays hers.
    expect(report(shown([1], true), {}, { where: "application", sender: SUBJECT }).holder.state).toBe("sender");
  });

  it("refuses an end shown before the start shown, even in a tree where both lead to the root", () => {
    // The opening refuses such words, so the tree is built by hand, as a changed app would.
    const records = credentialRecords(opened().facts);
    records[3] = { kind: "credential_field", fields: { name: "to", value: "2020-01" } };
    const seed = run(50, 32);
    const root = commitFacts(records, seed).root;
    const present = (places: number[]) => {
      const d = discloseFacts(records, seed, places);
      return {
        ...plain(shown()),
        root: toBase64Url(root),
        facts: d.facts.map((f) => ({ place: f.index, salt: toBase64Url(f.salt), fact: toBase64Url(f.record), path: f.path.map((x) => toBase64Url(x)) })),
      };
    };
    expect(checkCredentialPresentation(present([0, 2, 3]))).toEqual({ ok: false, reason: "not_a_fact" });
    // Shown one at a time there is nothing to compare: each alone is a month.
    expect(checkCredentialPresentation(present([0, 2])).ok).toBe(true);
    expect(checkCredentialPresentation(present([0, 3])).ok).toBe(true);
    // An end in the start's month, or left empty, is fine beside the start.
    expect(checkCredentialPresentation(shown([2, 3])).ok).toBe(true);
    expect(checkCredentialPresentation(shown([2, 3], false, { ...EMPLOYMENT, fields: { ...EMPLOYMENT.fields, to: "2024-03" } })).ok).toBe(true);
  });

  it("as text, takes one spelling only: what presentationText writes", () => {
    const text = presentationText(shown([1], true));
    expect(checkCredentialPresentation(text).ok).toBe(true);
    expect(checkCredentialPresentation(`\n  ${text}\n`).ok).toBe(true);
    const p = plain(shown([1], true));
    const seed = toBase64Url(run(100, 32));
    const looksAlike: [string, string][] = [
      ["a member given twice, the first holding the seed", text.replace(`"holder":"${p.holder}"`, `"holder":"${seed}","holder":"${p.holder}"`)],
      ["the version as 1.0", text.replace('"v":1,', '"v":1.0,')],
      ["the places as 8e0", text.replace('"places":8,', '"places":8e0,')],
      ["a place as -0", text.replace('"place":0,', '"place":-0,')],
      ["an escaped letter in the format", text.replace("kalux-credential-shown", "kalux-credential-show\\u006e")],
      ["a space inside", text.replace('"v":1,', '"v": 1,')],
      ["a byte order mark before it", `\ufeff${text}`],
      ["more after it", `${text}{}`],
    ];
    for (const [what, changed] of looksAlike) {
      expect(changed, what).not.toBe(text);
      expect(checkCredentialPresentation(changed), what).toEqual({ ok: false, reason: "malformed" });
    }
    // The first five read, as JSON, to the very presentation that passes: only the text differs.
    for (const [what, changed] of looksAlike.slice(0, 5)) expect(JSON.stringify(JSON.parse(changed)), what).toBe(text);
    // The same presentation as an object, not text, is checked as it is.
    expect(checkCredentialPresentation(p).ok).toBe(true);
  });

  it("refuses a blank shown, a fact shown at two places, and a field at the wrong place, even when each leads to its root", () => {
    // Trees an honest app never makes, built by hand so every path is good.
    const o = opened();
    const records = credentialRecords(o.facts);
    const forged = (list: FactRecord[], places: number[]) => {
      const seed = run(50, 32);
      const root = commitFacts(list, seed).root;
      const d = discloseFacts(list, seed, places);
      return {
        ...plain(shown()),
        root: toBase64Url(root),
        facts: d.facts.map((f) => ({ place: f.index, salt: toBase64Url(f.salt), fact: toBase64Url(f.record), path: f.path.map((x) => toBase64Url(x)) })),
      };
    };
    expect(checkCredentialPresentation(forged(records, [0, 7]))).toEqual({ ok: false, reason: "not_a_fact" });
    expect(checkCredentialPresentation(forged([...records.slice(0, 2), records[1] as FactRecord, ...records.slice(3)], [0, 1, 2]))).toEqual({ ok: false, reason: "repeated_fact" });
    expect(checkCredentialPresentation(forged([records[0], records[2], records[1], ...records.slice(3)] as FactRecord[], [0, 1]))).toEqual({ ok: false, reason: "not_a_fact" });
    expect(checkCredentialPresentation(forged([records[1], records[0], ...records.slice(2)] as FactRecord[], [0, 1]))).toEqual({ ok: false, reason: "not_a_fact" });
    expect(checkCredentialPresentation(forged([records[0], { kind: "credential_field", fields: { name: "role", value: "" } }, ...records.slice(2)] as FactRecord[], [0, 1]))).toEqual({
      ok: false,
      reason: "not_a_fact",
    });
  });

  it("never throws, whatever it is given", () => {
    for (const bad of [null, undefined, 5, [], {}, "null", { facts: [null] }, Object.create(null)]) expect(checkCredentialPresentation(bad).ok).toBe(false);
  });

  it("the largest presentation, every place shown at its longest and bound, is under the maximum", () => {
    const long = { kind: "employment", expires: "2030-01", fields: { role: "é".repeat(60), from: "2024-03", to: "2025-01", place: "é".repeat(60), hours: "apprenticeship", summary: "é".repeat(500) } };
    const text = presentationText(shown([1, 2, 3, 4, 5, 6], true, long));
    expect(text.length).toBeLessThan(MAX_PRESENTATION_CHARS / 2);
    expect(checkCredentialPresentation(text).ok).toBe(true);
  });
});

describe("the chain's part", () => {
  it("refuses a credential with no entry under its issuer and id", () => {
    expect(judgeCredential(checked(), { ...CHAIN, entry: null }, PASTED)).toEqual({ ok: false, reason: "not_issued" });
  });

  it("refuses an entry issued under another name's key", () => {
    expect(judgeCredential(checked(), { ...CHAIN, issuerNameKey: NAME_KEY + 1n }, PASTED)).toEqual({ ok: false, reason: "other_name" });
  });

  it("an entry under another issuer with the same id is not this credential's: the id is read under the presentation's issuer", () => {
    // The same id under another issuer is another key in the mapping; the app reads { issuer, id } with this
    // presentation's issuer and finds nothing, and a presentation that names the other issuer gives another id.
    const p = plain(shown());
    const c = checkCredentialPresentation({ ...p, issuer: OTHER });
    expect(c.ok && c.value.id).not.toBe(checked(p).id);
  });

  it("refuses an entry the program cannot store", () => {
    for (const status of [0, 4]) expect(judgeCredential(checked(), { ...CHAIN, entry: { issuerKey: NAME_KEY, issuedAt: 1_200, changedAt: 1_200, status } }, PASTED)).toEqual({ ok: false, reason: "bad_entry" });
    const bad: [string, { status: number; issuedAt: number; changedAt: number }][] = [
      ["a height below 0", { status: 1, issuedAt: -5, changedAt: -5 }],
      ["a height past a u32", { status: 1, issuedAt: 2 ** 32, changedAt: 2 ** 32 }],
      ["a height that is no whole number", { status: 1, issuedAt: 1.5, changedAt: 1.5 }],
      ["a change before the issue", { status: 3, issuedAt: 100, changedAt: 50 }],
      ["an active entry whose heights differ", { status: 1, issuedAt: 100, changedAt: 101 }],
    ];
    for (const [what, entry] of bad) expect(judgeCredential(checked(), { ...CHAIN, entry: { issuerKey: NAME_KEY, ...entry } }, PASTED), what).toEqual({ ok: false, reason: "bad_entry" });
    // What the program does store: issued and untouched, or revoked later (even in the issue's own block).
    const good = [
      { status: 1, issuedAt: 0, changedAt: 0 },
      { status: 1, issuedAt: 2 ** 32 - 1, changedAt: 2 ** 32 - 1 },
      { status: 2, issuedAt: 100, changedAt: 100 },
      { status: 3, issuedAt: 100, changedAt: 101 },
    ];
    for (const entry of good) expect(judgeCredential(checked(), { ...CHAIN, entry: { issuerKey: NAME_KEY, ...entry } }, PASTED).ok, JSON.stringify(entry)).toBe(true);
  });

  it("a name owner that was not read is not another account", () => {
    // `nameOwner` missing (a read that never ran) must not read as "held by another account".
    const r = judgeCredential(checked(), { ...CHAIN, nameOwner: undefined as never }, PASTED);
    expect(r.ok && r.value.nameNow).toBe("not_held");
  });
});

describe("the report and its words", () => {
  it("every kind reads as the issuer's word, never as a bare kind", () => {
    const kinds = [
      EMPLOYMENT,
      { kind: "contract", fields: { work: "Reroofed a barn", from: "2024-01", to: "2024-03" } },
      { kind: "licence", fields: { name: "Boom lift operator", issued: "2023-05" } },
      { kind: "skill", fields: { skill: "Slate roofing", level: "expert" } },
    ];
    for (const raw of kinds) {
      const w = credentialWords(report(shown([1, 2], false, raw)));
      expect(w.heading).toBe(`${NAME} says:`);
      expect(w.notes).toContain(`This is ${NAME}'s word, no more.`);
    }
  });

  it("an employment with an empty end reads as still employed when issued, with the block, never as current", () => {
    const words = allWords(report());
    expect(words).toContain("To: Still employed when issued, at block 1200");
    expect(words).toContain("Issued at block 1200.");
    expect(words.join(" ")).not.toMatch(/currently|still employed(?! when issued)/i);
    expect(report(shown([1])).openAtIssue).toBe(false);
  });

  it("replaced and withdrawn, with the block, as the first warning and said once", () => {
    const replaced = credentialWords(report(shown(), { entry: { issuerKey: NAME_KEY, status: 2, issuedAt: 1_200, changedAt: 1_500 } }));
    expect(replaced.warnings[0]).toBe("Replaced by its issuer at block 1500: ask for the newer one.");
    expect([replaced.standing, replaced.checked]).toEqual(["replaced", false]);
    expect(replaced.notes.join(" ")).not.toMatch(/Replaced|not replaced/);
    const withdrawn = credentialWords(report(shown(), { entry: { issuerKey: NAME_KEY, status: 3, issuedAt: 1_200, changedAt: 1_600 } }));
    expect(withdrawn.warnings[0]).toBe("Withdrawn by its issuer at block 1600.");
    expect([withdrawn.standing, withdrawn.checked]).toEqual(["withdrawn", false]);
    const active = credentialWords(report());
    expect(active.notes).toContain("Its issuer has not replaced or withdrawn it.");
    expect([active.standing, active.expired, active.checked, active.warnings]).toEqual(["active", false, true, []]);
  });

  it("checked only for an active credential within its expiry, and never one set apart", () => {
    const raw = { ...EMPLOYMENT, expires: "2026-06" };
    // Withdrawn and past its expiry: both warnings, before anything else, in that order.
    const both = credentialWords(report(shown([1], false, raw), { entry: { issuerKey: NAME_KEY, status: 3, issuedAt: 1_200, changedAt: 1_300 } }, { today: "2026-12" }));
    expect(both.warnings.slice(0, 2)).toEqual(["Withdrawn by its issuer at block 1300.", "Past the expiry its issuer wrote, 2026-06."]);
    expect([both.standing, both.expired, both.checked]).toEqual(["withdrawn", true, false]);
    // Past the expiry while active: the expiry leads, ahead of a look-alike or any other warning.
    const past = credentialWords(report(shown([1], false, raw), { admin: ISSUER }, { today: "2026-12" }));
    expect(past.warnings).toEqual(["Past the expiry its issuer wrote, 2026-06.", "Issued by this app's admin account."]);
    expect([past.standing, past.expired, past.checked]).toEqual(["active", true, false]);
    expect(past.notes.join(" ")).not.toContain("Past the expiry");
    // Within it, and when the month is unknown: checked, and nothing claims it has not passed.
    expect(credentialWords(report(shown([1], false, raw), {}, { today: "2026-06" })).checked).toBe(true);
    const unknown = credentialWords(report(shown([1], false, raw), {}, { today: null }));
    expect([unknown.expired, unknown.checked]).toEqual([false, true]);
    // Set apart (bound to another account than the sender): never checked.
    const other = credentialWords(report(shown([1], true), {}, { where: "application", sender: OTHER }));
    expect([other.setApart, other.checked]).toEqual([true, false]);
    const sender = credentialWords(report(shown([1], true), {}, { where: "application", sender: SUBJECT }));
    expect([sender.setApart, sender.checked]).toEqual([false, true]);
  });

  it("the name now: released by the issuer, or held by another account, and the credential stays what it was", () => {
    const released = report(shown(), { nameOwner: null, releasedBy: ISSUER });
    expect(released.nameNow).toBe("released_by_issuer");
    expect(allWords(released)).toContain(`The account that issued this has since released ${NAME}.`);
    const other = report(shown(), { nameOwner: OTHER, releasedBy: ISSUER });
    expect(other.nameNow).toBe("held_by_other");
    expect(allWords(other)).toContain(`${NAME} is now held by another account.`);
    expect(allWords(other).some((s) => s.startsWith("The program checked at issue that the issuing account held"))).toBe(true);
    expect(report().nameNow).toBe("held_by_issuer");
  });

  it("an expiry in the past, and one still ahead", () => {
    const raw = { ...EMPLOYMENT, expires: "2026-06" };
    expect(allWords(report(shown([1], false, raw), {}, { today: "2026-12" }))).toContain("Past the expiry its issuer wrote, 2026-06.");
    expect(allWords(report(shown([1], false, raw), {}, { today: "2026-01" }))).toContain(`Expires 2026-06, as ${NAME} wrote it.`);
  });

  it("an expiry when this month is unknown: nothing is said either way, never that it has not passed", () => {
    // 2020-01 is years gone; without the reader's month the page must not say "Expires 2020-01".
    const raw = { kind: "licence", expires: "2020-01", fields: { name: "Boom lift operator", issued: "2018-05" } };
    for (const today of [null, "2026-12-05", "2101-01", "1899-12", "2026-13", "", "soon", 202612, undefined]) {
      const r = report(shown([1], false, raw), {}, { today: today as never });
      expect(r.expiry, String(today)).toEqual({ month: "2020-01", passed: null });
      const words = allWords(r);
      expect(words, String(today)).toContain("Its issuer wrote an expiry of 2020-01; this page cannot tell whether it has passed.");
      expect(words.join(" "), String(today)).not.toMatch(/Expires 2020-01|Past the expiry/);
    }
    // With the month known it reads as passed, and the month itself is not yet past.
    expect(report(shown([1], false, raw), {}, { today: "2026-12" }).expiry).toEqual({ month: "2020-01", passed: true });
    expect(report(shown([1], false, raw), {}, { today: "2020-01" }).expiry).toEqual({ month: "2020-01", passed: false });
    expect(report(shown([1], false, raw), {}, { today: "2020-02" }).expiry).toEqual({ month: "2020-01", passed: true });
  });

  it("an issuer name one step from a reserved or a known name is a look-alike", () => {
    expect(issuerLooksLike("ridge-homes", [])).toBeNull();
    expect(issuerLooksLike("ridge-homes", ["ridge-hornes"])).toBe("ridge-hornes");
    expect(issuerLooksLike("supp0rt", [])).toBe("support");
    const p = presentCredential(opened(EMPLOYMENT, "ridge-hornes"), [1], false);
    if (!p.ok) throw new Error(p.reason);
    const looks = report(p.value, {}, { known: [NAME] });
    expect(looks.looksLike).toBe(NAME);
    expect(credentialWords(looks).warnings).toContain(`"ridge-hornes" looks like "${NAME}".`);
  });

  it("the admin's account as issuer, a reserved name it holds, and a name kept for it", () => {
    expect(credentialWords(report(shown(), { admin: ISSUER })).warnings).toContain("Issued by this app's admin account.");
    expect(credentialWords(report(shown(), { reserved: true })).warnings).toContain("A reserved name, claimed by this app's admin.");
    expect(report(shown(), { reserved: true, nameOwner: OTHER }).reservedHeld).toBe(false);
    expect(credentialWords(report(shown(), { reservedFor: ISSUER })).warnings).toContain("The admin kept this name for this account.");
    expect(credentialWords(report()).warnings).toEqual([]);
  });

  it("a bound subject that is a business account", () => {
    expect(credentialWords(report(shown([1], true), { subjectIsBusiness: true })).warnings).toContain("Issued to a business account.");
    // Unbound, the subject is unknown, so nothing is said about it.
    expect(report(shown([1]), { subjectIsBusiness: true }).subjectIsBusiness).toBe(false);
  });

  it("who holds it: in an application or a conversation, and pasted", () => {
    const inApp = { where: "application" as const, sender: SUBJECT };
    const same = report(shown([1], true), {}, inApp);
    expect(same.holder).toEqual({ state: "sender", subject: SUBJECT });
    expect(same.setApart).toBe(false);
    expect(allWords(same)).toContain("Issued to the account that sent it.");

    const other = report(shown([1], true), {}, { where: "conversation", sender: OTHER });
    expect(other.holder.state).toBe("other_account");
    expect(other.setApart).toBe(true);
    expect(credentialWords(other).warnings).toContain("Issued to another account, not the one that sent it.");

    const unbound = report(shown([1]), {}, inApp);
    expect(unbound.holder.state).toBe("not_tied");
    expect(unbound.setApart).toBe(true);
    expect(credentialWords(unbound).warnings).toContain("Not tied to this sender.");

    const pastedBound = report(shown([1], true));
    expect(pastedBound.setApart).toBe(false);
    expect(allWords(pastedBound)).toContain(`Issued to account ${SUBJECT}; this page cannot tell who gave it to you, or whether that account asked for it.`);
    expect(allWords(report(shown([1])))).toContain("Issued to someone; this page cannot tell who.");
  });

  it("never says verified, or that a business or a fact is checked as true", () => {
    const variants = [
      report(),
      report(shown([1, 2, 3, 4, 5, 6], true), { admin: ISSUER, reserved: true, reservedFor: ISSUER, subjectIsBusiness: true }),
      report(shown(), { entry: { issuerKey: NAME_KEY, status: 3, issuedAt: 1, changedAt: 2 }, nameOwner: null }),
    ];
    for (const r of variants) for (const s of allWords(r)) expect(s).not.toMatch(/verif|genuine|authentic|trusted|guarantee/i);
    for (const s of Object.values(CREDENTIAL_REFUSAL_TEXT)) expect(s).not.toMatch(/verif/i);
  });

  it("shows a skill's level by its label and an empty optional field as not given", () => {
    const w = credentialWords(report(shown([1, 2, 3], false, { kind: "skill", fields: { skill: "Slate roofing", level: "expert" } })));
    expect(w.facts).toEqual([
      { label: "Kind", value: "Skill" },
      { label: "Skill", value: "Slate roofing" },
      { label: "Level", value: "Expert" },
      { label: "Summary", value: "Not given" },
    ]);
  });

  it("shows an employment's hours by their label, as the rest of the app does", () => {
    const w = credentialWords(report(shown([5])));
    expect(w.facts).toEqual([
      { label: "Kind", value: "Employment" },
      { label: "Hours", value: "Full-time" },
    ]);
    const none = credentialWords(report(shown([5], false, { ...EMPLOYMENT, fields: { ...EMPLOYMENT.fields, hours: "" } })));
    expect(none.facts[1]).toEqual({ label: "Hours", value: "Not given" });
  });

  it("encodeRecord is what a presentation's fact holds", () => {
    const p = shown([1]);
    expect(p.facts[1]?.fact).toBe(toBase64Url(encodeRecord(credentialRecords(opened().facts)[1] as FactRecord)));
  });
});
