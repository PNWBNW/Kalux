// Usernames, vault ids and the rule for which accounts one username may hold.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ROLES, type Role, isUsername, mayCreateRole, normalizeUsername, roleConflict, unlockSecret, vaultIdFor } from "./account_id";
import { createAccount, rolesHeld } from "./accounts";
import { ALICE, anotherTab, makeDevice, mustCreate } from "./test_support";

describe("username normalisation", () => {
  it.each([
    ["alice", "alice"],
    ["  Alice\t", "alice"],
    ["ALICE", "alice"],
    ["Ａｌｉｃｅ", "alice"], // full-width letters
    ["Jo.Smith-99_x", "jo.smith-99_x"],
    ["Zoë", "zoë"], // e with diaeresis, one code point
    ["Zoë", "zoë"], // the same letter typed as e plus a combining mark
    ["ﬁona", "fiona"], // the "fi" ligature
    ["राम", "राम"], // a name in Devanagari: letters and a vowel sign
    ["Jo@Example.COM", "jo@example.com"],
    [" first.last+tag@mail.example.org ", "first.last+tag@mail.example.org"],
  ])("%j becomes %j", (typed, expected) => {
    expect(normalizeUsername(typed)).toBe(expected);
    expect(isUsername(typed)).toBe(true);
  });

  it.each([
    ["", "empty"],
    ["ab", "shorter than three"],
    ["a".repeat(33), "longer than thirty-two"],
    ["two words", "a space inside"],
    ["semi;colon", "a symbol that is not a dot, dash or underscore"],
    ["line\nbreak", "a line break"],
    ["al​ice", "a zero-width space"],
    ["al‮ice", "a text-direction mark"],
    ["a@b", "an email with no dot in its host"],
    ["a b@example.com", "an email with a space"],
    [`${"x".repeat(250)}@example.com`, "an email longer than 254 characters"],
    ["jo‍@example.com", "an email with an unseen character"],
  ])("refuses %j (%s)", (typed) => {
    expect(normalizeUsername(typed)).toBeNull();
    expect(isUsername(typed)).toBe(false);
  });

  // Characters that draw nothing, each of which the shape of a username or an email would otherwise let through.
  const unseen: [string, string][] = [
    ["FE0F", "a variation selector"],
    ["FE00", "the first variation selector"],
    ["E0100", "a variation selector from the supplement"],
    ["034F", "the combining grapheme joiner"],
    ["3164", "the Hangul filler"],
    ["115F", "the Hangul choseong filler"],
    ["1160", "the Hangul jungseong filler"],
    ["FFA0", "the half-width Hangul filler"],
    ["17B4", "a Khmer vowel that is not drawn"],
    ["17B5", "the other Khmer vowel that is not drawn"],
    ["180B", "a Mongolian variation selector"],
    ["00AD", "a soft hyphen"],
    ["200B", "a zero-width space"],
    ["200D", "a zero-width joiner"],
    ["2060", "a word joiner"],
    ["E0001", "a language tag"],
    ["E000", "a private-use character"],
    ["F0000", "a private-use character from the supplement"],
    ["0378", "a code point that is no character yet"],
    ["FFFF", "a code point that is never a character"],
    ["D800", "half of a surrogate pair"],
    ["DFFF", "the other half of a surrogate pair"],
  ];
  it.each(unseen)("refuses U+%s inside a username or an email (%s)", (hex) => {
    const c = String.fromCodePoint(Number.parseInt(hex, 16));
    for (const typed of [`alice${c}`, `al${c}ice`, `${c}alice`, `alice${c}@example.com`, `alice@exa${c}mple.com`, `alice@example.com${c}`]) {
      expect(normalizeUsername(typed), JSON.stringify(typed)).toBeNull();
      expect(isUsername(typed)).toBe(false);
    }
  });

  it("refuses a byte order mark inside a name, and trims one at either end as it trims a space", () => {
    expect(normalizeUsername("al\uFEFFice")).toBeNull();
    expect(normalizeUsername("al\uFEFFice@example.com")).toBeNull();
    expect(normalizeUsername("\uFEFFalice\uFEFF")).toBe("alice");
  });

  it("gives no two accepted usernames the same vault id: half a surrogate pair cannot stand in for another", async () => {
    // Were half a pair accepted, these three would hash as one: text is turned into bytes by
    // writing the replacement character where half a pair stands.
    expect(normalizeUsername("a\uD800@b.cc")).toBeNull();
    expect(normalizeUsername("a\uD801@b.cc")).toBeNull();
    // The replacement character itself is an ordinary symbol, and now the only way to those bytes.
    const kept = normalizeUsername("a\uFFFD@b.cc");
    expect(kept).toBe("a\uFFFD@b.cc");
    expect(await vaultIdFor("worker", kept!)).not.toBe(await vaultIdFor("worker", "a@b.cc"));
    // A whole pair is one character and stays one.
    expect(normalizeUsername("a\u{1F600}@b.cc")).toBe("a\u{1F600}@b.cc");
    expect(normalizeUsername("\u{20000}\u{20001}\u{20002}")).toBe("\u{20000}\u{20001}\u{20002}");
  });

  it("over every code point: what is accepted is seen, is a character, and normalises to itself", () => {
    const unseenOrNone = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Variation_Selector}]/u;
    let accepted = 0;
    const wrong: string[] = [];
    for (let code = 0; code <= 0x10ffff; code++) {
      const c = String.fromCodePoint(code);
      for (const typed of [`ab${c}cd`, `ab${c}@example.com`]) {
        const once = normalizeUsername(typed);
        if (once === null) continue;
        accepted += 1;
        if (unseenOrNone.test(once) || normalizeUsername(once) !== once || /[\uD800-\uDFFF]/.test(once.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ""))) wrong.push(code.toString(16));
      }
    }
    expect(wrong).toEqual([]);
    expect(accepted).toBeGreaterThan(100_000);
  }, 120_000);

  it("keeps different names different", () => {
    expect(normalizeUsername("alice")).not.toBe(normalizeUsername("alice1"));
    expect(normalizeUsername("alice")).not.toBe(normalizeUsername("alice@example.com"));
    // A Cyrillic "a" looks like a Latin one and is another letter: another username.
    expect(normalizeUsername("аlice")).not.toBe(normalizeUsername("alice"));
  });

  it("is the same when applied twice", () => {
    for (const typed of ["  Alice ", "Zoë", "İpek", "ﬁona", "Jo@Example.COM", "STRASSE", "Straße"]) {
      const once = normalizeUsername(typed);
      expect(once, typed).not.toBeNull();
      expect(normalizeUsername(once!), typed).toBe(once);
    }
  });
});

describe("vault ids", () => {
  it("are the kalux prefix and 32 hex characters of a hash of the role and the username", async () => {
    const id = await vaultIdFor("worker", "alice");
    const expected = createHash("sha256").update("kalux:acct:v1:worker:alice").digest("hex").slice(0, 32);
    expect(id).toBe(`kalux:acct:v1:${expected}`);
    expect(id).toMatch(/^kalux:acct:v1:[0-9a-f]{32}$/);
  });

  it("differ by role and by username, and say neither", async () => {
    const ids = new Set<string>();
    for (const role of ROLES) for (const name of ["alice", "bob"]) ids.add(await vaultIdFor(role, name));
    expect(ids.size).toBe(6);
    for (const id of ids) {
      expect(id).not.toContain("alice");
      for (const role of ROLES) expect(id).not.toContain(role);
    }
  });

  it("are the same however the username was typed", async () => {
    expect(await vaultIdFor("worker", normalizeUsername("  ALICE ")!)).toBe(await vaultIdFor("worker", "alice"));
  });
});

describe("the unlock secret", () => {
  it("holds the username, so one passphrase under two usernames is two secrets", () => {
    expect(unlockSecret("alice", "copper lantern river ninth")).not.toBe(unlockSecret("bob", "copper lantern river ninth"));
  });

  it("treats passphrases that look the same as the same, and keeps their spaces", () => {
    expect(unlockSecret("alice", "café lantern river")).toBe(unlockSecret("alice", "café lantern river"));
    expect(unlockSecret("alice", "copper lantern river ")).not.toBe(unlockSecret("alice", "copper lantern river"));
  });

  it("cannot be shifted between the username and the passphrase", () => {
    // The two are joined by a line break. A username never holds one, so the first always ends the username.
    expect(normalizeUsername("alice\nx")).toBeNull();
    expect(unlockSecret("alice", "x\ny").split("\n")[1]).toBe("alice");
  });
});

describe("which accounts one username may hold", () => {
  const cases: [Role, Role[], ReturnType<typeof roleConflict>][] = [
    ["worker", [], null],
    ["customer", [], null],
    ["business", [], null],
    ["customer", ["worker"], null],
    ["worker", ["customer"], null],
    ["business", ["worker"], "PERSON_USERNAME"],
    ["business", ["customer"], "PERSON_USERNAME"],
    ["business", ["worker", "customer"], "PERSON_USERNAME"],
    ["worker", ["business"], "BUSINESS_USERNAME"],
    ["customer", ["business"], "BUSINESS_USERNAME"],
    ["worker", ["worker"], "EXISTS"],
    ["business", ["business"], "EXISTS"],
    ["customer", ["worker", "customer"], "EXISTS"],
  ];
  it.each(cases)("a new %s account when the username holds %j: %j", (role, held, conflict) => {
    expect(roleConflict(role, held)).toBe(conflict);
    expect(mayCreateRole(role, held)).toBe(conflict === null);
  });

  it("is checked on this device when an account is made", async () => {
    const { ctx } = makeDevice();
    await mustCreate(ctx, ALICE);
    expect(await rolesHeld(ctx, " ALICE ")).toEqual(["worker"]);

    // A person's second account under the same username is fine.
    expect((await createAccount(ctx, { ...ALICE, role: "customer" })).ok).toBe(true);
    expect(await rolesHeld(ctx, "alice")).toEqual(["worker", "customer"]);

    // A business needs a username of its own.
    expect(await createAccount(ctx, { ...ALICE, role: "business" })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "PERSON_USERNAME" });
    expect(await rolesHeld(ctx, "alice")).toEqual(["worker", "customer"]);

    // And a business's username takes no person's account.
    const shop = { username: "corner-shop", role: "business" as const, passphrase: "velvet anchor museum thirty" };
    await mustCreate(ctx, shop);
    expect(await createAccount(ctx, { ...shop, role: "worker" })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "BUSINESS_USERNAME" });
    expect(await createAccount(ctx, { ...shop, role: "customer" })).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: "BUSINESS_USERNAME" });
    expect(await rolesHeld(ctx, "corner-shop")).toEqual(["business"]);
  });

  it("holds when two accounts that rule each other out are made at the same moment, in one tab or two", async () => {
    const pairs: [Role, Role][] = [
      ["business", "worker"],
      ["business", "customer"],
      ["worker", "business"],
      ["customer", "business"],
    ];
    for (const tabs of ["one tab", "two tabs"]) {
      for (const [first, second] of pairs) {
        const device = makeDevice();
        const other = tabs === "one tab" ? device.ctx : anotherTab(device);
        const made = await Promise.all([createAccount(device.ctx, { ...ALICE, role: first }), createAccount(other, { ...ALICE, role: second })]);
        const what = `${tabs}: ${first} and ${second}`;
        expect(made.filter((m) => m.ok), what).toHaveLength(1);
        const held = await rolesHeld(device.ctx, "alice");
        expect(held, what).toHaveLength(1);
        const refused = made.find((m) => !m.ok);
        expect(refused, what).toEqual({ ok: false, reason: "ROLE_CONFLICT", conflict: held[0] === "business" ? "BUSINESS_USERNAME" : "PERSON_USERNAME" });
      }
    }
  });

  it("lets all three be tried at once and keeps either the business or the person's accounts", async () => {
    for (let round = 0; round < 4; round++) {
      const device = makeDevice();
      const tabs = [device.ctx, anotherTab(device), anotherTab(device)];
      const made = await Promise.all(ROLES.map((role, i) => createAccount(tabs[(i + round) % 3]!, { ...ALICE, role })));
      const held = await rolesHeld(device.ctx, "alice");
      expect(held.length).toBeGreaterThan(0);
      if (held.includes("business")) expect(held).toEqual(["business"]);
      expect(made.filter((m) => m.ok)).toHaveLength(held.length);
    }
  });

  it("still lets a person's two accounts be made at the same moment", async () => {
    const device = makeDevice();
    const made = await Promise.all([createAccount(device.ctx, { ...ALICE, role: "worker" }), createAccount(anotherTab(device), { ...ALICE, role: "customer" })]);
    expect(made.map((m) => m.ok)).toEqual([true, true]);
    expect(await rolesHeld(device.ctx, "alice")).toEqual(["worker", "customer"]);
  });

  it("knows nothing of another device", async () => {
    const first = makeDevice();
    const second = makeDevice();
    await mustCreate(first.ctx, ALICE);
    // The rule is a check against this device's storage, not something enforced anywhere else.
    expect(await rolesHeld(second.ctx, "alice")).toEqual([]);
    expect((await createAccount(second.ctx, { ...ALICE, role: "business" })).ok).toBe(true);
  });
});
