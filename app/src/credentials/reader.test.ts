// The reader's check over chain's own readers and a scripted explorer (test_support.ts): every
// report in work-history.md section 4.4, every refusal, chain's address check on the issuer and
// the bound subject, and the two ways nothing can be said (not live, unreadable).

import { describe, expect, it } from "vitest";
import { CREDENTIALS_PROGRAM, NAMES_PROGRAM, buildProgramTable } from "@kalux/chain";
import {
  type CredentialPresentation,
  type ReaderContext,
  credentialOpening,
  holderLock,
  parseCredentialOpening,
  prepareCredential,
  presentCredential,
  presentationText,
  validateCredentialFacts,
} from "@kalux/core";
import { ADDRESS_A, ADDRESS_B } from "../account/test_support";
import { ADMIN_ACCOUNT } from "./admin";
import { type ReaderOutcome, checkPresentation, checkPresentationText, monthOf } from "./reader";
import { type FakeCredentials, fakeCredentials } from "./test_support";

const run = (start: number, length: number) => Uint8Array.from({ length }, (_, i) => (start + i) & 0xff);
const WORKER = ADDRESS_A;
const BUSINESS = ADDRESS_B;
const NAME = "ridge-homes";
const PASTED: ReaderContext = { where: "pasted", sender: null, today: "2026-12", known: [] };

/** An address of the right shape whose checksum is wrong: core's shape check takes it, chain's refuses it. */
function badChecksum(address: string): string {
  const last = address.at(-1) === "q" ? "p" : "q";
  return address.slice(0, -1) + last;
}

const EMPLOYMENT = { kind: "employment", expires: "", fields: { role: "Site lead", from: "2024-03", to: "", place: "Yakima", hours: "full-time", summary: "" } };
const LICENCE = { kind: "licence", expires: "2026-06", fields: { name: "Journeyman electrician", number: "EL-2231", issued: "2022-06", summary: "" } };

type Made = { presentation: CredentialPresentation; text: string; id: bigint };

/** A credential `issuer` issued as `name` for `subject`, with the fields at `chosen` shown. */
function made({ issuer = BUSINESS, name = NAME, subject = WORKER, raw = EMPLOYMENT as unknown, chosen = [1, 2, 3], bind = false } = {}): Made {
  const facts = validateCredentialFacts(raw);
  const lock = holderLock(run(1, 32));
  if (!facts.ok || !lock.ok) throw new Error("fixture");
  const prepared = prepareCredential({ issuer, issuerName: name, subject, lock: lock.value, facts: facts.value, seed: run(100, 32) });
  if (!prepared.ok) throw new Error(prepared.reason);
  const opened = parseCredentialOpening(credentialOpening({ ...prepared.value, secret: run(1, 32) }));
  if (!opened.ok) throw new Error(opened.reason);
  const p = presentCredential(opened.value, chosen, bind);
  if (!p.ok) throw new Error(p.reason);
  return { presentation: p.value, text: presentationText(p.value), id: prepared.value.id };
}

/** The business holds its name; the credential is on chain under it at block 6,000,000. */
function world(opts: Parameters<typeof made>[0] = {}): { creds: FakeCredentials; m: Made } {
  const creds = fakeCredentials();
  const issuer = opts?.issuer ?? BUSINESS;
  const name = opts?.name ?? NAME;
  creds.register(name, issuer, "business");
  creds.register("ana-k", WORKER, "person");
  const m = made(opts);
  creds.put(issuer, m.id, name);
  return { creds, m };
}

function words(o: ReaderOutcome): string[] {
  if (o.state !== "checked") throw new Error(`${o.state}: ${o.reason}`);
  const w = o.words;
  return [...w.warnings, w.heading, ...w.facts.map((f) => `${f.label}: ${f.value}`), ...w.notes];
}

describe("the reader's check, reported", () => {
  it("reads every kind as its issuer's word, and the open end of an employment as still employed when issued", async () => {
    const { creds, m } = world();
    const o = await checkPresentation(creds.chain, m.text, PASTED);
    expect(o.state).toBe("checked");
    const all = words(o);
    expect(all).toContain(`${NAME} says:`);
    expect(all).toContain("Role: Site lead");
    expect(all).toContain("To: Still employed when issued, at block 6000000");
    expect(all).toContain("Issued at block 6000000.");
    expect(all).toContain("Its issuer has not replaced or withdrawn it.");
    expect(all).toContain(`${NAME} is still held by the account that issued this.`);
    expect(all).toContain("Issued to someone; this page cannot tell who.");
    expect(all).toContain(`This is ${NAME}'s word, no more.`);
    expect(all.join(" ").toLowerCase()).not.toContain("verified");
    expect(o.state === "checked" && o.words.setApart).toBe(false);
  });

  it("reads every mapping the report needs, and nothing it does not", async () => {
    const { creds, m } = world({ bind: true });
    await checkPresentation(creds.chain, m.text, PASTED);
    const mappings = creds.asked.map((p) => p.split("/")[3]).filter(Boolean);
    expect(new Set(mappings)).toEqual(new Set(["credentials", "owner_of", "released", "reserved", "reserved_for", "account_kind"]));
    expect(creds.asked.every((p) => p.startsWith(`program/`))).toBe(true);
  });

  it("names the account when bound and pasted, and says it cannot tell who gave it", async () => {
    const { creds, m } = world({ bind: true });
    const all = words(await checkPresentation(creds.chain, m.text, PASTED));
    expect(all).toContain(`Issued to account ${WORKER}; this page cannot tell who gave it to you, or whether that account asked for it.`);
  });

  it("warns of an issuer name that looks like a reserved word or a name the reader knows", async () => {
    const reserved = world({ name: "supp0rt" });
    expect(words(await checkPresentation(reserved.creds.chain, reserved.m.text, PASTED))[0]).toBe('"supp0rt" looks like "support".');
    const known = world({ name: "ridge-hornes" });
    expect(words(await checkPresentation(known.creds.chain, known.m.text, { ...PASTED, known: ["ridge-homes"] }))[0]).toBe('"ridge-hornes" looks like "ridge-homes".');
  });

  it("says when the issuer is this app's admin account", async () => {
    const { creds, m } = world({ issuer: ADMIN_ACCOUNT });
    expect(words(await checkPresentation(creds.chain, m.text, PASTED))).toContain("Issued by this app's admin account.");
  });

  it("says when the name is reserved and the issuer holds it, and when the admin kept it for the issuer", async () => {
    const a = world();
    a.creds.reserve(NAME);
    expect(words(await checkPresentation(a.creds.chain, a.m.text, PASTED))).toContain("A reserved name, claimed by this app's admin.");
    const b = world();
    b.creds.reserveFor(NAME, BUSINESS);
    const all = words(await checkPresentation(b.creds.chain, b.m.text, PASTED));
    expect(all).toContain("The admin kept this name for this account.");
    expect(all).not.toContain("A reserved name, claimed by this app's admin.");
  });

  it("says when the bound account is a business account", async () => {
    const { creds, m } = world({ bind: true, subject: ADMIN_ACCOUNT });
    creds.register("other-works", ADMIN_ACCOUNT, "business");
    expect(words(await checkPresentation(creds.chain, m.text, PASTED))).toContain("Issued to a business account.");
  });

  it("reports replaced and withdrawn with their heights", async () => {
    const a = world();
    a.creds.put(BUSINESS, a.m.id, NAME, { status: 2, issuedAt: 6_000_000, changedAt: 6_000_500 });
    expect(words(await checkPresentation(a.creds.chain, a.m.text, PASTED))).toContain("Replaced by the issuer at block 6000500: ask for the newer one.");
    const b = world();
    b.creds.put(BUSINESS, b.m.id, NAME, { status: 3, issuedAt: 6_000_000, changedAt: 6_000_700 });
    expect(words(await checkPresentation(b.creds.chain, b.m.text, PASTED))).toContain("Withdrawn by the issuer at block 6000700.");
  });

  it("reports the name released by the issuer, then held by another account, and the credential stays what it was", async () => {
    const { creds, m } = world();
    creds.release(NAME);
    let all = words(await checkPresentation(creds.chain, m.text, PASTED));
    expect(all).toContain(`The account that issued this has since released ${NAME}.`);
    expect(all).toContain(`The program checked at issue that the issuing account held ${NAME}; this stays so whoever holds the name now.`);
    creds.register(NAME, ADMIN_ACCOUNT, "business");
    all = words(await checkPresentation(creds.chain, m.text, PASTED));
    expect(all).toContain(`${NAME} is now held by another account.`);
  });

  it("reports an expiry, and one past", async () => {
    const { creds, m } = world({ raw: LICENCE, chosen: [1, 2] });
    expect(words(await checkPresentation(creds.chain, m.text, { ...PASTED, today: "2026-05" }))).toContain(`Expires 2026-06, as ${NAME} wrote it.`);
    expect(words(await checkPresentation(creds.chain, m.text, PASTED))).toContain("Past the expiry its issuer wrote, 2026-06.");
    expect(words(await checkPresentation(creds.chain, m.text, { ...PASTED, today: null }))).toContain(
      "Its issuer wrote an expiry of 2026-06; this page cannot tell whether it has passed.",
    );
  });

  it("sets apart one bound to another account than the sender's, and one not tied to the sender, in a conversation", async () => {
    const { creds, m } = world({ bind: true });
    const other = await checkPresentation(creds.chain, m.text, { ...PASTED, where: "conversation", sender: ADMIN_ACCOUNT });
    expect(other.state === "checked" && other.words.setApart).toBe(true);
    expect(words(other)[0]).toBe("Issued to another account, not the one that sent it.");
    const unbound = world();
    const loose = await checkPresentation(unbound.creds.chain, unbound.m.text, { ...PASTED, where: "application", sender: WORKER });
    expect(loose.state === "checked" && loose.words.setApart).toBe(true);
    expect(words(loose)[0]).toBe("Not tied to this sender.");
    const sender = await checkPresentation(creds.chain, m.text, { ...PASTED, where: "conversation", sender: WORKER });
    expect(words(sender)).toContain("Issued to the account that sent it.");
  });
});

describe("the reader's check, standing and the issuer's name", () => {
  it("never reads a replaced, withdrawn or expired credential as a plain pass: the standing is the first warning", async () => {
    const active = world();
    const a = await checkPresentation(active.creds.chain, active.m.text, PASTED);
    expect(a.state === "checked" && [a.words.standing, a.words.expired, a.words.warnings]).toEqual(["active", false, []]);

    const replaced = world();
    replaced.creds.put(BUSINESS, replaced.m.id, NAME, { status: 2, issuedAt: 6_000_000, changedAt: 6_000_500 });
    const r = await checkPresentation(replaced.creds.chain, replaced.m.text, PASTED);
    expect(r.state === "checked" && r.words.standing).toBe("replaced");
    expect(r.state === "checked" && r.words.warnings[0]).toBe("Replaced by its issuer at block 6000500: ask for the newer one.");

    // Withdrawn and past its expiry: both warnings, before anything else.
    const withdrawn = world({ raw: { ...LICENCE, expires: "2025-01" }, chosen: [1, 2] });
    withdrawn.creds.put(BUSINESS, withdrawn.m.id, NAME, { status: 3, issuedAt: 6_000_000, changedAt: 6_000_100 });
    const wd = await checkPresentation(withdrawn.creds.chain, withdrawn.m.text, PASTED);
    expect(wd.state === "checked" && [wd.words.standing, wd.words.expired, wd.words.setApart]).toEqual(["withdrawn", true, false]);
    expect(wd.state === "checked" && wd.words.warnings.slice(0, 2)).toEqual(["Withdrawn by its issuer at block 6000100.", "Past the expiry its issuer wrote, 2025-01."]);

    const expired = world({ raw: LICENCE, chosen: [1, 2] });
    const ex = await checkPresentation(expired.creds.chain, expired.m.text, PASTED);
    expect(ex.state === "checked" && [ex.words.standing, ex.words.expired, ex.words.warnings[0]]).toEqual(["active", true, "Past the expiry its issuer wrote, 2026-06."]);
    const notYet = await checkPresentation(expired.creds.chain, expired.m.text, { ...PASTED, today: null });
    expect(notYet.state === "checked" && notYet.words.expired).toBe(false);
  });

  it("names the issuing account in every report", async () => {
    const { creds, m } = world();
    const o = await checkPresentation(creds.chain, m.text, PASTED);
    expect(words(o)).toContain(`Issued by account ${BUSINESS}.`);
    expect(o.state === "checked" && [o.words.issuer, o.words.named]).toEqual([BUSINESS, "name"]);
  });

  it("never heads a report with a name this app keeps back: the account stands in its place, and the name is only quoted in the look-alike warning", async () => {
    const { creds, m } = world({ name: "supp0rt" });
    const o = await checkPresentation(creds.chain, m.text, PASTED);
    if (o.state !== "checked") throw new Error(o.state);
    expect(o.words.named).toBe("account");
    expect(o.words.heading).toBe(`${BUSINESS} says:`);
    expect(o.words.warnings).toContain('"supp0rt" looks like "support".');
    const rest = [o.words.heading, ...o.words.notes, ...o.words.facts.map((f) => f.value)].join(" ");
    expect(rest).not.toContain("supp0rt");
    expect(o.words.notes).toContain(`Issued by account ${BUSINESS}.`);
    expect(o.words.notes).toContain("The name it gives is still held by the account that issued this.");
    expect(o.words.notes).toContain("This is its issuer's word, no more.");
    expect(rest).not.toContain("\u0000");
  });

  it("shows a kept-back name that the admin kept for this issuer, while the issuer holds it", async () => {
    const { creds, m } = world({ name: "supp0rt" });
    creds.reserveFor("supp0rt", BUSINESS);
    const o = await checkPresentation(creds.chain, m.text, PASTED);
    expect(o.state === "checked" && [o.words.named, o.words.heading]).toEqual(["name", "supp0rt says:"]);
    creds.release("supp0rt");
    const released = await checkPresentation(creds.chain, m.text, PASTED);
    expect(released.state === "checked" && released.words.named).toBe("account");
  });
});

describe("the reader's check, refused", () => {
  it("refuses one the chain does not show, or shows under another name's key", async () => {
    const { creds, m } = world();
    const none = fakeCredentials();
    none.register(NAME, BUSINESS, "business");
    expect(await checkPresentation(none.chain, m.text, PASTED)).toEqual({ state: "refused", reason: "not_issued" });
    creds.put(BUSINESS, m.id, "other-name");
    expect(await checkPresentation(creds.chain, m.text, PASTED)).toEqual({ state: "refused", reason: "other_name" });
  });

  it("runs chain's address check on the issuer and on the bound subject, before anything is read", async () => {
    const { creds, m } = world();
    const forged = presentationText({ ...m.presentation, issuer: badChecksum(BUSINESS) });
    expect(checkPresentationText(forged)).toEqual({ ok: false, reason: "bad_address" });
    expect(await checkPresentation(creds.chain, forged, PASTED)).toEqual({ state: "refused", reason: "bad_address" });

    const subject = badChecksum(WORKER);
    const bound = made({ bind: true, subject });
    expect(bound.presentation.bound?.subject).toBe(subject);
    const asked = creds.asked.length;
    expect(await checkPresentation(creds.chain, bound.text, PASTED)).toEqual({ state: "refused", reason: "bad_address" });
    expect(creds.asked.length).toBe(asked);
  });

  it("refuses what core's check refuses: changed facts, text that is not a credential", async () => {
    const { creds, m } = world();
    const changed = JSON.parse(m.text) as { facts: { fact: string }[] };
    changed.facts[1]!.fact = changed.facts[2]!.fact;
    expect((await checkPresentation(creds.chain, JSON.stringify(changed), PASTED)).state).toBe("refused");
    expect(await checkPresentation(creds.chain, "hello", PASTED)).toEqual({ state: "refused", reason: "malformed" });
  });
});

describe("the reader's check, unknown", () => {
  it("says nothing either way while the programs are not live, and reads nothing", async () => {
    const { creds, m } = world();
    const table = buildProgramTable("testnet", { [NAMES_PROGRAM]: { edition: 0, sha256: "1".repeat(64) } });
    expect(table[CREDENTIALS_PROGRAM].present).toBe(false);
    const asked = creds.asked.length;
    expect(await checkPresentation({ ...creds.chain, table }, m.text, PASTED)).toEqual({ state: "unknown", reason: "not_live" });
    expect(creds.asked.length).toBe(asked);
  });

  it("says nothing either way when a read fails", async () => {
    const { creds, m } = world();
    creds.broken = true;
    expect(await checkPresentation(creds.chain, m.text, PASTED)).toEqual({ state: "unknown", reason: "unreadable" });
  });
});

describe("this month", () => {
  it("is the clock's month in UTC, or unknown", () => {
    expect(monthOf(Date.UTC(2026, 11, 7))).toBe("2026-12");
    expect(monthOf(Number.NaN)).toBeNull();
  });
});
