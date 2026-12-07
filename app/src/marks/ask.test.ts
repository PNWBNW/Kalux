import { describe, expect, it } from "vitest";
import { NETWORKS, createExplorer } from "@kalux/chain";
import { type Name, parseMarkToken } from "@kalux/core";
import { MemoryStore, createAccount, exportAccount, importAccount, unlockAccount, vaultContext } from "@kalux/vault";
import { ADDRESS_A, ADDRESS_B, PASSPHRASE, memoryVault } from "../account/test_support";
import { ASKS_COLLECTION, type Asker, MAX_ASKS, type MarkAsk, askToken, checkHeld, domainAsTyped, keepAsk, loadAsks, parseAsks, planAsk, removeAsk } from "./ask";
import { keepPending, loadPending } from "./pending";
import { fakeMarks } from "./test_support";

// Asking for a name or a mark (business-mark.md, slice M5): the token built from the connected
// account, the name and the network; the marking rule applied before anything is kept; the request
// kept in the vault and read back; nothing signed or sent.

const business = (name: string | null, wallet: string | null = ADDRESS_A): Asker => ({ role: "business", name: name as Name | null, wallet });
const AT = 1_800_000_000_000;
const plan = (kind: "name" | "mark", typedName: string, typedDomain: string, asker: Asker = business(kind === "mark" ? "cedar-roofing" : null)) =>
  planAsk({ kind, typedName, typedDomain }, asker, "testnet", AT);

describe("asking for a name kept for the business it names", () => {
  it("an exact name on the business list with a domain of its own line: the token names the account, the name and the network", () => {
    const r = plan("name", "PayPal", " PayPal.com ");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ask).toEqual({ kind: "name", name: "paypal", domain: "paypal.com", account: ADDRESS_A, network: "testnet", official: true, at: AT });
    expect(askToken(r.ask)).toBe(`kalux-mark v1 network=testnet name=paypal account=${ADDRESS_A}`);
    expect(parseMarkToken(askToken(r.ask))).toEqual({ ok: true, value: { network: "testnet", name: "paypal", account: ADDRESS_A } });
    // Another form of the same organisation's line as the domain.
    const bofa = plan("name", "bank-of-america", "bofa.com");
    expect(bofa.ok && bofa.ask.official).toBe(true);
  });

  it("refuses what no marker may mark, and what needs no asking", () => {
    expect(plan("name", "cedar-roofing", "cedar-roofing.com")).toEqual({ ok: false, refusal: { reason: "not_kept" } });
    expect(plan("name", "paypa1", "paypa1.com")).toMatchObject({ ok: false, refusal: { reason: "look_alike", entry: "paypal" } });
    expect(plan("name", "paypal-help", "paypal.com")).toEqual({ ok: false, refusal: { reason: "not_own_name" } });
    expect(plan("name", "support", "support.com")).toMatchObject({ ok: false, refusal: { reason: "app_word", word: "support" } });
    expect(plan("name", "ab", "paypal.com")).toEqual({ ok: false, refusal: { reason: "bad_name" } });
    // The domain is not one of the organisation's own forms: the rule refuses it.
    expect(plan("name", "paypal", "paypal-help.com")).toEqual({ ok: false, refusal: { reason: "domain_not_listed" } });
    expect(plan("name", "paypal", "acme.com")).toEqual({ ok: false, refusal: { reason: "domain_not_listed" } });
    // An account that holds a name already, a person's account, no linked Shield account.
    expect(plan("name", "paypal", "paypal.com", business("cedar-roofing"))).toEqual({ ok: false, refusal: { reason: "has_name", name: "cedar-roofing" } });
    expect(plan("name", "paypal", "paypal.com", { role: "worker", name: null, wallet: ADDRESS_A })).toEqual({ ok: false, refusal: { reason: "not_business" } });
    expect(plan("name", "paypal", "paypal.com", business(null, null))).toEqual({ ok: false, refusal: { reason: "no_wallet" } });
  });
});

describe("asking for a mark on the name this business holds", () => {
  it("builds the token for the held name; no judged domain needed for a name off the list", () => {
    const r = plan("mark", "ignored", "cedar-roofing.com");
    expect(r.ok && r.ask).toEqual({ kind: "mark", name: "cedar-roofing", domain: "cedar-roofing.com", account: ADDRESS_A, network: "testnet", official: false, at: AT });
    // A name on the list, held through the reserved path, needs the judged domain.
    const listed = plan("mark", "", "paypal.com", business("paypal"));
    expect(listed.ok && listed.ask.official).toBe(true);
  });

  it("the domain rule: refusals the marker's page would make, before anything is kept", () => {
    const cases: [string, object][] = [
      ["", { reason: "bad_domain", failure: "empty" }],
      ["https://cedar-roofing.com/", { reason: "bad_domain", failure: "bad_characters" }],
      ["cedar_roofing.com", { reason: "bad_domain", failure: "bad_characters" }],
      ["cédar.com", { reason: "bad_domain", failure: "bad_characters" }],
      ["localhost", { reason: "bad_domain", failure: "one_label" }],
      ["shop.cedar-roofing.com", { reason: "subdomain" }],
      ["cedar-roofing.github.io", { reason: "private_suffix" }],
      ["co.uk", { reason: "is_suffix" }],
      ["cedar-roofing.notatld", { reason: "unlisted_suffix" }],
      ["paypa1.com", { reason: "domain_look_alike", entry: "paypal" }],
      ["kalux-support.com", { reason: "domain_app_word" }],
    ];
    for (const [domain, refusal] of cases) expect(plan("mark", "", domain), domain).toMatchObject({ ok: false, refusal });
    expect(plan("mark", "", "xn--cdar-roofing-9ib.com")).toMatchObject({ ok: true, ask: { domain: "xn--cdar-roofing-9ib.com" } });
    expect(plan("mark", "", "cedar-roofing.com", business(null))).toEqual({ ok: false, refusal: { reason: "no_name" } });
    // A held name that reads like a listed one: no marker may mark it.
    expect(plan("mark", "", "paypa1-shop.com", business("paypa1"))).toEqual({ ok: false, refusal: { reason: "name_refused" } });
  });

  it("domainAsTyped lowers A to Z only and trims; nothing else is folded", () => {
    expect(domainAsTyped("  Cedar-Roofing.COM ")).toBe("cedar-roofing.com");
    expect(domainAsTyped("CÉDAR.com")).toBe("cÉdar.com");
  });

  it("checkHeld reads the names program only when it is in the table, and refuses a name not held as a business's", async () => {
    const ok = plan("mark", "", "cedar-roofing.com");
    if (!ok.ok) throw new Error("plan");
    const asked: string[] = [];
    const real = { explorer: createExplorer({ network: NETWORKS.testnet, fetch: async (u) => (asked.push(u), new Response("null")) }) };
    expect(await checkHeld(real, ok.ask)).toBeNull();
    expect(await checkHeld(null, ok.ask)).toBeNull();
    expect(asked).toEqual([]);
    const f = fakeMarks();
    expect(await checkHeld(f.chain, ok.ask)).toEqual({ reason: "name_not_held" });
    f.register("cedar-roofing", ADDRESS_B, "business");
    expect(await checkHeld(f.chain, ok.ask)).toEqual({ reason: "name_not_held" });
    f.register("cedar-roofing", ADDRESS_A, "person");
    expect(await checkHeld(f.chain, ok.ask)).toEqual({ reason: "name_not_held" });
    f.register("cedar-roofing", ADDRESS_A, "business");
    expect(await checkHeld(f.chain, ok.ask)).toBeNull();
    // A "name" request reads nothing.
    const name = plan("name", "paypal", "paypal.com");
    if (!name.ok) throw new Error("plan");
    const before = f.asked.length;
    expect(await checkHeld(f.chain, name.ask)).toBeNull();
    expect(f.asked.length).toBe(before);
  });
});

describe("the requests in the vault", () => {
  const session = async () => {
    const made = await createAccount(memoryVault(), { username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!made.ok) throw new Error("account");
    return made.session;
  };
  const ask = (n: number, change: Partial<MarkAsk> = {}): MarkAsk => ({ kind: "mark", name: "cedar-roofing" as Name, domain: `cedar-${n}.com`, account: ADDRESS_A, network: "testnet", official: false, at: AT + n, ...change });

  it("keeps a request, reads it back newest first, replaces one for the same name and domain, removes one", async () => {
    const s = await session();
    expect(await loadAsks(s)).toEqual({ v: 1, asks: [] });
    expect(await keepAsk(s, ask(1))).toEqual({ ok: true });
    expect(await keepAsk(s, ask(2))).toEqual({ ok: true });
    expect(await keepAsk(s, ask(1, { at: AT + 9 }))).toEqual({ ok: true });
    expect((await loadAsks(s))?.asks.map((a) => [a.domain, a.at])).toEqual([
      ["cedar-1.com", AT + 9],
      ["cedar-2.com", AT + 2],
    ]);
    expect(await removeAsk(s, ask(2))).toBe(true);
    expect(await removeAsk(s, ask(2))).toBe(false);
    expect((await loadAsks(s))?.asks).toHaveLength(1);
  });

  it("keeps at most MAX_ASKS, and never writes over a damaged collection", async () => {
    const s = await session();
    for (let i = 0; i < MAX_ASKS; i++) expect(await keepAsk(s, ask(i))).toEqual({ ok: true });
    expect(await keepAsk(s, ask(99))).toEqual({ ok: false, refusal: { reason: "too_many" } });
    // Replacing one is still allowed at the cap.
    expect(await keepAsk(s, ask(3, { at: AT + 50 }))).toEqual({ ok: true });
    await s.transaction((tx) => tx.write(ASKS_COLLECTION, { v: 1, asks: [{ nonsense: true }] }));
    expect(await loadAsks(s)).toBeNull();
    expect(await keepAsk(s, ask(1))).toEqual({ ok: false, refusal: { reason: "damaged" } });
    expect(await s.transaction((tx) => tx.read(ASKS_COLLECTION))).toEqual({ v: 1, asks: [{ nonsense: true }] });
  });

  it("the parser refuses a request that would not make its token, and a doubled one", () => {
    expect(parseAsks(undefined)).toEqual({ v: 1, asks: [] });
    expect(parseAsks({ v: 1, asks: [ask(1)] })).not.toBeNull();
    for (const bad of [{ network: "devnet" }, { account: "aleo1nope" }, { name: "Cedar" }, { domain: "shop..com" }, { kind: "other" }, { at: -1 }])
      expect(parseAsks({ v: 1, asks: [ask(1, bad as Partial<MarkAsk>)] }), JSON.stringify(bad)).toBeNull();
    expect(parseAsks({ v: 1, asks: [ask(1), ask(1)] })).toBeNull();
    expect(parseAsks({ v: 2, asks: [] })).toBeNull();
    expect(parseAsks({ v: 1, asks: [{ ...ask(1), token: "x" }] })).toBeNull();
  });

  it("a kept request, and an accept that may still land, survive a lock and reopen and travel in the account file", async () => {
    const ctx = memoryVault();
    const made = await createAccount(ctx, { username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!made.ok) throw new Error("account");
    expect(await keepAsk(made.session, ask(1))).toEqual({ ok: true });
    const f = fakeMarks();
    const mark = f.mark("cedar-roofing", { holder: ADDRESS_A, by: ADDRESS_B, checks: 1, domain: "cedar-1.com" });
    expect(await keepPending(made.session, { name: "cedar-roofing" as Name, mark, at: AT })).toBe(true);
    const file = await exportAccount(ctx, made.session);
    made.session.lock();
    const back = await unlockAccount(ctx, { username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!back.ok) throw new Error(back.reason);
    expect((await loadAsks(back.session))?.asks.map((a) => a.domain)).toEqual(["cedar-1.com"]);
    expect(await loadPending(back.session)).toEqual({ name: "cedar-roofing", mark, at: AT });
    const other = vaultContext({ store: new MemoryStore() });
    const opened = await importAccount(other, { file, username: "cedar", role: "business", passphrase: PASSPHRASE });
    if (!opened.ok) throw new Error(opened.reason);
    expect((await loadAsks(opened.session))?.asks.map((a) => a.domain)).toEqual(["cedar-1.com"]);
    expect(await loadPending(opened.session)).toEqual({ name: "cedar-roofing", mark, at: AT });
  });
});
