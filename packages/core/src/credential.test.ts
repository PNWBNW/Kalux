import { type FactRecord, commitFacts, decodeRecord, encodeRecord, toBase64Url, toHex } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import {
  CREDENTIAL_FIELDS,
  CREDENTIAL_KINDS,
  CREDENTIAL_PLACES,
  type CredentialFacts,
  credentialFactsOf,
  credentialIdText,
  credentialRecords,
  fieldAt,
  parseCredentialIdText,
  placeOf,
  readCredentialPlace,
  validateCredentialFacts,
} from "./credential";
import {
  CREDENTIAL_ID_BYTES,
  credentialId,
  credentialIdBytes,
  credentialOpening,
  holderCommitment,
  holderFromLock,
  holderLock,
  isAsksHolder,
  lockOfAsk,
  openDelivery,
  parseCredentialOpening,
  prepareCredential,
} from "./credential_id";

const run = (start: number, length: number) => Uint8Array.from({ length }, (_, i) => (start + i) & 0xff);
const SUBJECT = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const ISSUER = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z";
/** A third account's address in shape only (no checksum), for another person in the same story. */
const OTHER = `aleo1${"q".repeat(57)}z`;

const EMPLOYMENT = { kind: "employment", fields: { role: "Site lead", from: "2024-03", to: "", place: "Yakima", hours: "full-time", summary: "" } };

function facts(raw: unknown = EMPLOYMENT): CredentialFacts {
  const v = validateCredentialFacts(raw);
  if (!v.ok) throw new Error(JSON.stringify(v.problems));
  return v.value;
}

/** The lock of the worker's secret (the bytes 1 to 32): all of it the business is given. */
function lockOf(secret = run(1, 32)): Uint8Array {
  const lock = holderLock(secret);
  if (!lock.ok) throw new Error("lock");
  return lock.value;
}

function prepared(seed = run(100, 32), subject = SUBJECT) {
  const made = prepareCredential({ issuer: ISSUER, issuerName: "ridge-homes", subject, lock: lockOf(), facts: facts(), seed });
  if (!made.ok) throw new Error(made.reason);
  return made.value;
}

describe("known answers", () => {
  // Derived without this package or any other, by scripts/credential_known_answers.py: the two
  // READMEs' constructions over a BLAKE3 written out from its specification. `--check` compares
  // its values with this file.
  it("the lock of a fixed secret, and the holder commitment of a fixed account and that lock", () => {
    const lock = holderLock(run(1, 32));
    expect(lock.ok && toHex(lock.value)).toBe("800d0d4188e06836ed2faa24198ca7b87b600e2c78af4627001dac93bb5b0bda");
    const wc = holderCommitment(SUBJECT, run(1, 32));
    expect(wc.ok && toHex(wc.value)).toBe("c1b8a34cf7ace88cc860a7d20d5731e1ac1c40740dd0301f9e56ec64140fe2ac");
    // The business's step, from the lock alone, reaches the same commitment.
    expect(lock.ok && holderFromLock(SUBJECT, lock.value)).toEqual(wc);
  });

  it("the id of a fixed issuer, holder commitment and root", () => {
    const wc = holderCommitment(SUBJECT, run(1, 32));
    if (!wc.ok) throw new Error("holder");
    const bytes = credentialIdBytes(ISSUER, wc.value, run(64, 32));
    expect(bytes.ok && toHex(bytes.value)).toBe("a64c159c0ac8131efa31224097e4654d9ea1a0e4e992a287ac5c0204dd470f");
    const id = credentialId(ISSUER, wc.value, run(64, 32));
    expect(id.ok && credentialIdText(id.value)).toBe("26998688532732175504273467556788044075039221049272413765700634529733364902");
  });

  it("a whole credential: its header's bytes, its root and its id", () => {
    const made = prepared();
    expect(toHex(made.records[0] as Uint8Array)).toBe(
      "010000001163726564656e7469616c5f6865616465720000000200000007657870697265730100000000000000046b696e64010000000a656d706c6f796d656e74",
    );
    expect(toHex(made.root)).toBe("3eb9d1c5b139cf08f963edab621b402683e127d4076beb9c02ed1cbfcfad86b5");
    expect(credentialIdText(made.id)).toBe("260804718491710358007781259159046121349778299601042399081963488669818368344");
  });
});

describe("the id", () => {
  it("is the first 31 bytes of the hash read little-endian, so it is below 2^248", () => {
    for (let i = 0; i < 50; i++) {
      const bytes = credentialIdBytes(ISSUER, run(i, 32), run(i * 3, 32));
      const id = credentialId(ISSUER, run(i, 32), run(i * 3, 32));
      if (!bytes.ok || !id.ok) throw new Error("id");
      expect(bytes.value.length).toBe(CREDENTIAL_ID_BYTES);
      expect(id.value < 1n << 248n).toBe(true);
      let n = 0n;
      for (let b = bytes.value.length - 1; b >= 0; b--) n = n * 256n + BigInt(bytes.value[b] as number);
      expect(id.value).toBe(n);
    }
  });

  it("changes with the issuer, the holder commitment and the root", () => {
    const base = credentialId(ISSUER, run(1, 32), run(2, 32));
    expect(credentialId(SUBJECT, run(1, 32), run(2, 32))).not.toEqual(base);
    expect(credentialId(ISSUER, run(3, 32), run(2, 32))).not.toEqual(base);
    expect(credentialId(ISSUER, run(1, 32), run(4, 32))).not.toEqual(base);
  });

  it.each([
    ["an upper-case address", ISSUER.toUpperCase()],
    ["an address with one capital letter", `aleo1Z${ISSUER.slice(6)}`],
    ["an address one character short", ISSUER.slice(0, -1)],
    ["an address with b, which bech32 never uses", `${ISSUER.slice(0, -1)}b`],
    ["an address with a space", ` ${ISSUER}`],
    ["not text", 7],
  ])("refuses %s before hashing, for the id and the holder commitment", (_, address) => {
    expect(credentialId(address, run(1, 32), run(2, 32))).toEqual({ ok: false, reason: "bad_address" });
    expect(holderCommitment(address, run(1, 32))).toEqual({ ok: false, reason: "bad_address" });
    expect(holderFromLock(address, run(1, 32))).toEqual({ ok: false, reason: "bad_address" });
  });

  it("checks an address's shape only: one of the right shape and a wrong checksum is hashed, so the app runs chain's check first", () => {
    // ISSUER with its last character changed is no account (bech32m's checksum fails), and core,
    // which has no bech32m, cannot tell. See the README's known limits.
    const wrong = `${ISSUER.slice(0, -1)}q`;
    expect(wrong).not.toBe(ISSUER);
    expect(credentialId(wrong, run(1, 32), run(2, 32)).ok).toBe(true);
  });

  it("refuses a holder, a root, a secret or a lock of the wrong length", () => {
    expect(credentialId(ISSUER, run(1, 31), run(2, 32))).toEqual({ ok: false, reason: "bad_holder" });
    expect(credentialId(ISSUER, run(1, 32), run(2, 33))).toEqual({ ok: false, reason: "bad_root" });
    expect(holderCommitment(SUBJECT, run(1, 16))).toEqual({ ok: false, reason: "bad_secret" });
    expect(holderLock(run(1, 33))).toEqual({ ok: false, reason: "bad_secret" });
    expect(holderLock("secret")).toEqual({ ok: false, reason: "bad_secret" });
    expect(holderFromLock(SUBJECT, run(1, 31))).toEqual({ ok: false, reason: "bad_lock" });
  });

  it("as text: decimal, no leading zero, 1 to 2^248 - 1", () => {
    expect(parseCredentialIdText("1")).toBe(1n);
    expect(parseCredentialIdText(((1n << 248n) - 1n).toString())).toBe((1n << 248n) - 1n);
    for (const bad of ["0", "01", (1n << 248n).toString(), "-1", "1e3", " 1", "", 5, null]) expect(parseCredentialIdText(bad), String(bad)).toBeNull();
  });
});

describe("the words", () => {
  it("every kind has at most 7 fields, each a record name, none named twice", () => {
    for (const kind of CREDENTIAL_KINDS) {
      const names = CREDENTIAL_FIELDS[kind].map((f) => f.name);
      expect(names.length).toBeLessThanOrEqual(CREDENTIAL_PLACES - 1);
      expect(new Set(names).size).toBe(names.length);
      for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9_]*$/);
      names.forEach((n, i) => {
        expect(placeOf(kind, n)).toBe(i + 1);
        expect(fieldAt(kind, i + 1)?.name).toBe(n);
      });
      expect(fieldAt(kind, 0)).toBeNull();
      expect(fieldAt(kind, names.length + 1)).toBeNull();
    }
  });

  it("no kind has a field for pay", () => {
    for (const kind of CREDENTIAL_KINDS) for (const f of CREDENTIAL_FIELDS[kind]) expect(f.name).not.toMatch(/pay|wage|salary|rate/);
  });

  it("cleans the form's text and fills a missing optional field with an empty value", () => {
    const v = validateCredentialFacts({ kind: "skill", expires: " 2027-06 ", fields: { skill: "  Slate roofing ", level: "expert" } });
    expect(v).toEqual({ ok: true, value: { kind: "skill", expires: "2027-06", fields: { skill: "Slate roofing", level: "expert", summary: "" } } });
  });

  it.each([
    ["no kind", { fields: {} }, "kind"],
    ["an unknown kind", { kind: "reference", fields: {} }, "kind"],
    ["a missing role", { kind: "employment", fields: { from: "2024-01" } }, "fields.role"],
    ["a field of another kind", { ...EMPLOYMENT, fields: { ...EMPLOYMENT.fields, skill: "x" } }, "fields.skill"],
    ["an end before the start", { ...EMPLOYMENT, fields: { ...EMPLOYMENT.fields, to: "2023-01" } }, "fields.to"],
    ["a month out of shape", { ...EMPLOYMENT, fields: { ...EMPLOYMENT.fields, from: "2024-3" } }, "fields.from"],
    ["hours not in the list", { ...EMPLOYMENT, fields: { ...EMPLOYMENT.fields, hours: "sometimes" } }, "fields.hours"],
    ["a level not in the list", { kind: "skill", fields: { skill: "x", level: "wizard" } }, "fields.level"],
    ["an expiry out of shape", { ...EMPLOYMENT, expires: "soon" }, "expires"],
    ["a summary past 1,000 bytes", { ...EMPLOYMENT, fields: { ...EMPLOYMENT.fields, summary: "a".repeat(1_001) } }, "fields.summary"],
  ])("the form refuses %s", (_, raw, field) => {
    const v = validateCredentialFacts(raw);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.problems.map((p) => p.field)).toContain(field);
  });

  it("8 records: the header, the kind's fields in order (empty ones too), then blanks", () => {
    const records = credentialRecords(facts());
    expect(records.length).toBe(CREDENTIAL_PLACES);
    expect(records[0]).toEqual({ kind: "credential_header", fields: { kind: "employment", expires: "" } });
    expect(records[3]).toEqual({ kind: "credential_field", fields: { name: "to", value: "" } });
    expect(records[7]).toEqual({ kind: "blank", fields: { blank: "" } });
    expect(credentialFactsOf(records)).toEqual({ ok: true, value: facts() });
    for (const kind of ["contract", "licence", "skill"] as const) {
      const f = CREDENTIAL_FIELDS[kind];
      const r = credentialRecords({ kind, expires: "", fields: Object.fromEntries(f.map((x) => [x.name, ""])) });
      expect(r.slice(f.length + 1).every((x) => x.kind === "blank")).toBe(true);
    }
  });

  it.each([
    ["7 records", (r: FactRecord[]) => r.slice(0, 7)],
    ["9 records", (r: FactRecord[]) => [...r, r[7] as FactRecord]],
    ["a header not at place 0", (r: FactRecord[]) => [r[1], r[0], ...r.slice(2)] as FactRecord[]],
    ["a field of the wrong kind at a place", (r: FactRecord[]) => [r[0], r[2], r[1], ...r.slice(3)] as FactRecord[]],
    ["a field past the kind's last", (r: FactRecord[]) => [...r.slice(0, 7), r[6] as FactRecord]],
    ["a blank where a field sits", (r: FactRecord[]) => [r[0], r[7], ...r.slice(2)] as FactRecord[]],
    ["a value not in its kept form", (r: FactRecord[]) => [r[0], { kind: "credential_field", fields: { name: "role", value: " Site lead" } }, ...r.slice(2)] as FactRecord[]],
    ["a header of no kind", (r: FactRecord[]) => [{ kind: "credential_header", fields: { kind: "reference", expires: "" } }, ...r.slice(1)]],
    ["a header with an extra field", (r: FactRecord[]) => [{ kind: "credential_header", fields: { kind: "employment", expires: "", pay: "x" } }, ...r.slice(1)]],
    ["an end before the start", (r: FactRecord[]) => [...r.slice(0, 3), { kind: "credential_field", fields: { name: "to", value: "2024-02" } }, ...r.slice(4)] as FactRecord[]],
  ])("reading records back refuses %s", (_, change) => {
    expect(credentialFactsOf(change(credentialRecords(facts())))).toEqual({ ok: false, reason: "malformed" });
  });

  it("reading records back takes an end in the start's month, an end after it, and an empty end", () => {
    for (const to of ["2024-03", "2024-04", ""]) {
      const r = credentialRecords(facts());
      r[3] = { kind: "credential_field", fields: { name: "to", value: to } };
      expect(credentialFactsOf(r).ok, to).toBe(true);
    }
  });

  it("reads one place without throwing on anything", () => {
    for (const bad of [null, 5, "x", { kind: 1 }, { kind: "blank" }, { kind: "blank", fields: [] }]) expect(readCredentialPlace("employment", 1, bad as never)).toBeNull();
    expect(readCredentialPlace(null, 1, credentialRecords(facts())[1] as FactRecord)).toBeNull();
  });
});

describe("preparing and opening", () => {
  it("the business's app and the worker's opening reach the same root and id", () => {
    const made = prepared();
    const opening = credentialOpening({ ...made, secret: run(1, 32) });
    const opened = parseCredentialOpening(JSON.parse(JSON.stringify(opening)));
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.value.id).toBe(made.id);
    expect(toHex(opened.value.root)).toBe(toHex(made.root));
    expect(toHex(opened.value.holder)).toBe(toHex(made.holder));
    expect(opened.value.facts).toEqual(facts());
    expect(toHex(commitFacts(made.records.map((r) => decodeRecord(r) as FactRecord), made.seed).root)).toBe(toHex(made.root));
  });

  it("a fresh seed gives a fresh root and id over the same words", () => {
    expect(prepared(run(100, 32)).id).not.toBe(prepared(run(101, 32)).id);
  });

  it("refuses to prepare with a bad address, name, lock or seed, or for the issuer's own account", () => {
    const base = { issuer: ISSUER, issuerName: "ridge-homes", subject: SUBJECT, lock: lockOf(), facts: facts(), seed: run(5, 32) };
    expect(prepareCredential(base).ok).toBe(true);
    expect(prepareCredential({ ...base, issuer: ISSUER.toUpperCase() })).toEqual({ ok: false, reason: "bad_address" });
    expect(prepareCredential({ ...base, subject: ISSUER })).toEqual({ ok: false, reason: "bad_address" });
    expect(prepareCredential({ ...base, issuerName: "Ridge" })).toEqual({ ok: false, reason: "bad_name" });
    expect(prepareCredential({ ...base, lock: run(1, 31) })).toEqual({ ok: false, reason: "bad_lock" });
    expect(prepareCredential({ ...base, seed: run(1, 16) })).toEqual({ ok: false, reason: "bad_seed" });
    expect(prepareCredential({ ...base, facts: { kind: "employment", expires: "", fields: { role: "" } } })).toEqual({ ok: false, reason: "bad_facts" });
  });

  it("refuses to prepare words the form refuses as a whole: an end before the start", () => {
    // A changed app that skips the form still cannot make the records.
    const backwards: CredentialFacts = { ...facts(), fields: { ...facts().fields, to: "2020-01" } };
    expect(validateCredentialFacts(backwards).ok).toBe(false);
    expect(prepareCredential({ issuer: ISSUER, issuerName: "ridge-homes", subject: SUBJECT, lock: lockOf(), facts: backwards, seed: run(5, 32) })).toEqual({
      ok: false,
      reason: "bad_facts",
    });
  });

  it("the commitment is made from the account the business is talking to, so a lock handed over by another account cannot be opened as that account's", () => {
    // Bob (OTHER) makes a secret and gives its lock to Alice (SUBJECT), who did the work and asks.
    // The business's app hashes the lock with the account in the conversation, Alice's.
    const made = prepared();
    const bobs = holderCommitment(OTHER, run(1, 32));
    const alices = holderCommitment(SUBJECT, run(1, 32));
    expect(bobs.ok && toHex(bobs.value)).not.toBe(toHex(made.holder));
    expect(alices.ok && toHex(alices.value)).toBe(toHex(made.holder));
    // Bob's app, opening what Alice forwards with his own account and the secret, reaches another
    // id than the chain holds.
    const body = { issuerName: "ridge-homes", seed: toBase64Url(made.seed), facts: made.records.map((r) => toBase64Url(r)) };
    const asBob = openDelivery({ kind: "employment", subject: OTHER, secret: toBase64Url(run(1, 32)), issuer: ISSUER }, body);
    expect(asBob.ok && asBob.value.id).not.toBe(made.id);
    // And a credential prepared for Bob's account over the same lock is another credential.
    expect(prepared(run(100, 32), OTHER).id).not.toBe(made.id);
  });

  const good = () => JSON.parse(JSON.stringify(credentialOpening({ ...prepared(), secret: run(1, 32) }))) as Record<string, unknown>;
  const facts8 = () => good().facts as string[];
  it.each([
    ["a wrong format", { format: "kalux-resume-facts" }, "malformed"],
    ["a wrong version", { v: 2 }, "malformed"],
    ["a subject that is not an address", { subject: "sam-rivera" }, "malformed"],
    ["an issuer that is not an address", { issuer: ISSUER.toUpperCase() }, "malformed"],
    ["a name that is not valid", { issuerName: "Ridge Homes" }, "malformed"],
    ["a seed of 31 bytes", { seed: toBase64Url(run(1, 31)) }, "malformed"],
    ["a secret of 33 bytes", { secret: toBase64Url(run(1, 33)) }, "malformed"],
    ["7 places", { facts: facts8().slice(0, 7) }, "malformed"],
    ["9 places", { facts: [...facts8(), facts8()[7]] }, "malformed"],
    ["a header not at place 0", { facts: [facts8()[1], facts8()[0], ...facts8().slice(2)] }, "bad_facts"],
    ["a field of the wrong kind at a place", { facts: [facts8()[0], facts8()[2], facts8()[1], ...facts8().slice(3)] }, "bad_facts"],
    ["a record that is not canonical", { facts: [...facts8().slice(0, 7), toBase64Url(new Uint8Array([2, 0]))] }, "malformed"],
    ["an extra member", { id: "5" }, "malformed"],
    ["the issuer as its own subject", { subject: ISSUER }, "malformed"],
    [
      "an end before the start",
      { facts: [...facts8().slice(0, 3), toBase64Url(encodeRecord({ kind: "credential_field", fields: { name: "to", value: "2020-01" } })), ...facts8().slice(4)] },
      "bad_facts",
    ],
  ])("an opening with %s is refused", (_, change, reason) => {
    expect(parseCredentialOpening({ ...good(), ...change })).toEqual({ ok: false, reason });
  });

  it("an opening missing a member, or not an object, is refused", () => {
    const { seed: _, ...noSeed } = good();
    for (const bad of [noSeed, null, [good()], "text"]) expect(parseCredentialOpening(bad).ok).toBe(false);
  });
});

describe("receiving", () => {
  const ask = { kind: "employment" as const, subject: SUBJECT, secret: toBase64Url(run(1, 32)), issuer: ISSUER };
  const body = () => {
    const made = prepared();
    return { issuerName: "ridge-homes", seed: toBase64Url(made.seed), facts: made.records.map((r) => toBase64Url(r)) };
  };

  it("puts the opening together from the ask and the message, with the ask's holder commitment", () => {
    // What the ask sent is the lock of its secret, and that is what the business prepared over.
    expect(lockOfAsk(ask)).toBe(toBase64Url(lockOf()));
    expect(lockOfAsk({ secret: "short" })).toBeNull();
    const opened = openDelivery(ask, body());
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.value.id).toBe(prepared().id);
    expect(isAsksHolder(ask, opened.value.holder)).toBe(true);
    expect(isAsksHolder({ ...ask, secret: toBase64Url(run(2, 32)) }, opened.value.holder)).toBe(false);
  });

  it("a credential issued to another holder commitment gives another id than the chain holds", () => {
    // The worker's app computes the id from its own account and secret, so a business that issued
    // under any other commitment finds no entry: the chain read refuses it.
    const opened = openDelivery({ ...ask, secret: toBase64Url(run(9, 32)) }, body());
    expect(opened.ok && opened.value.id).not.toBe(prepared().id);
  });

  it("refuses another kind than asked, a bad seed, bad records, or an ask out of shape", () => {
    expect(openDelivery({ ...ask, kind: "skill" }, body())).toEqual({ ok: false, reason: "other_kind" });
    expect(openDelivery(ask, { ...body(), seed: "x" })).toEqual({ ok: false, reason: "malformed" });
    expect(openDelivery(ask, { ...body(), facts: body().facts.slice(1) })).toEqual({ ok: false, reason: "malformed" });
    expect(openDelivery(ask, { ...body(), facts: [...body().facts].reverse() })).toEqual({ ok: false, reason: "bad_facts" });
    expect(openDelivery({ ...ask, secret: "short" }, body())).toEqual({ ok: false, reason: "bad_ask" });
    expect(openDelivery({ ...ask, issuer: "nobody" }, body())).toEqual({ ok: false, reason: "bad_ask" });
    expect(openDelivery({ ...ask, issuer: SUBJECT }, body())).toEqual({ ok: false, reason: "bad_ask" });
  });

  it("encodeRecord gives each place's canonical bytes", () => {
    expect(credentialRecords(facts()).map((r) => toHex(encodeRecord(r)))).toEqual(prepared().records.map((r) => toHex(r)));
  });
});
