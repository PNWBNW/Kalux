import { createHash } from "node:crypto";
import { sha3_256, toHex } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import {
  MARK_ADMIN_KEPT,
  MARK_CHECKS,
  MARK_CHECK_SENTENCES,
  MARK_COULD_NOT_CHECK,
  MARK_DOES_NOT_MEAN,
  MARK_LINE_GONE,
  type MarkDomain,
  type MarkEvidence,
  checkMarkDns,
  checkMarkEvidence,
  checkMarkFile,
  digRecords,
  encodeMarkEvidence,
  evidenceCommitment,
  markCheckCommands,
  markCheckSentences,
  markChecksFailure,
  markChecksKnown,
  markDnsName,
  markFileUrl,
  markLabel,
  markToken,
  parseMarkDomain,
  parseMarkToken,
  planMark,
  publicSuffix,
  suffixRefusal,
} from "./business_mark";
import type { Name } from "./names";
import { ICANN_SUFFIX_RULES, PRIVATE_SUFFIX_RULES, PUBLIC_SUFFIX_SOURCE } from "./public_suffix_list";

// Test addresses used elsewhere in the tests. They protect nothing.
const BUSINESS = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const MARKER = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const TOKEN = `kalux-mark v1 network=testnet name=joes-plumbing account=${BUSINESS}`;
const run = (from: number, length: number) => Uint8Array.from({ length }, (_, i) => from + i);
const domain = (d: string) => {
  const p = parseMarkDomain(d);
  if (!p.ok) throw new Error(`not a domain: ${d}`);
  return p.value;
};

describe("the token", () => {
  it("is one exact line", () => {
    expect(markToken("testnet", "joes-plumbing", BUSINESS)).toEqual({ ok: true, value: TOKEN });
    expect(markToken("mainnet", "acme", BUSINESS)).toEqual({ ok: true, value: `kalux-mark v1 network=mainnet name=acme account=${BUSINESS}` });
  });

  it("is refused for an unknown network, a bad name or a bad account", () => {
    expect(markToken("canary", "acme", BUSINESS)).toEqual({ ok: false, reason: "bad_network" });
    expect(markToken("Testnet", "acme", BUSINESS)).toEqual({ ok: false, reason: "bad_network" });
    expect(markToken("testnet", "Acme", BUSINESS)).toEqual({ ok: false, reason: "bad_name" });
    expect(markToken("testnet", "a", BUSINESS)).toEqual({ ok: false, reason: "bad_name" });
    expect(markToken("testnet", "acme", "aleo1xyz")).toEqual({ ok: false, reason: "bad_account" });
    expect(markToken("testnet", "acme", BUSINESS.toUpperCase())).toEqual({ ok: false, reason: "bad_account" });
  });

  it("reads back what it wrote", () => {
    expect(parseMarkToken(TOKEN)).toEqual({ ok: true, value: { network: "testnet", name: "joes-plumbing", account: BUSINESS } });
  });

  it.each([
    ["a missing field", `kalux-mark v1 network=testnet name=joes-plumbing`, "not_a_token"],
    ["an extra field", `${TOKEN} domain=joes-plumbing.com`, "not_a_token"],
    ["fields in another order", `kalux-mark v1 name=joes-plumbing network=testnet account=${BUSINESS}`, "not_a_token"],
    ["another version", TOKEN.replace("v1", "v2"), "not_a_token"],
    ["an upper-case start", TOKEN.replace("kalux-mark", "Kalux-Mark"), "not_a_token"],
    ["an upper-case key", TOKEN.replace("network=", "NETWORK="), "not_a_token"],
    ["another network", TOKEN.replace("testnet", "canary"), "bad_network"],
    ["an upper-case network", TOKEN.replace("testnet", "TESTNET"), "bad_network"],
    ["an upper-case name", TOKEN.replace("joes-plumbing", "Joes-Plumbing"), "bad_name"],
    ["a bad address", TOKEN.replace(BUSINESS, `${BUSINESS.slice(0, -1)}b1`), "bad_account"],
    ["an upper-case address", TOKEN.replace(BUSINESS, BUSINESS.toUpperCase()), "bad_account"],
    ["a space before", ` ${TOKEN}`, "not_a_token"],
    ["a space after", `${TOKEN} `, "not_a_token"],
    ["two spaces", TOKEN.replace(" name=", "  name="), "not_a_token"],
    ["a line break after", `${TOKEN}\n`, "bad_account"],
    ["a carriage return after", `${TOKEN}\r`, "bad_account"],
    ["a tab", TOKEN.replace(" name=", "\tname="), "not_a_token"],
  ])("refuses %s", (_, line, reason) => {
    expect(parseMarkToken(line)).toEqual({ ok: false, reason });
  });

  it("refuses what is not text", () => {
    expect(parseMarkToken(null)).toEqual({ ok: false, reason: "not_a_token" });
    expect(parseMarkToken(42)).toEqual({ ok: false, reason: "not_a_token" });
  });
});

describe("the domain", () => {
  it.each(["a.io", "joes-plumbing.com", "acme.co.uk", "xn--80ak6aa92e.com", "x1.xn--p1ai", "a-b.c-d.org"])("takes %s exactly as written", (d) => {
    expect(parseMarkDomain(d)).toEqual({ ok: true, value: d });
  });

  it("takes 253 bytes and labels of 63", () => {
    const label = "a".repeat(63);
    const d = `${label}.${label}.${label}.${"b".repeat(57)}.com`;
    expect(d.length).toBe(253);
    expect(parseMarkDomain(d).ok).toBe(true);
  });

  it.each([
    ["upper case", "Acme.com", "uppercase"],
    ["upper case in punycode", "XN--80ak6aa92e.com", "uppercase"],
    ["a letter outside ASCII", "аcme.com", "bad_characters"],
    ["an underscore", "_kalux.acme.com", "bad_characters"],
    ["a space", "ac me.com", "bad_characters"],
    ["a trailing dot", "acme.com.", "empty_label"],
    ["an empty label", "acme..com", "empty_label"],
    ["three bytes", "a.b", "too_short"],
    ["one label", "localhost", "one_label"],
    ["a label of 64", `${"a".repeat(64)}.com`, "label_too_long"],
    ["254 bytes", `${"a".repeat(63)}.${"a".repeat(63)}.${"a".repeat(63)}.${"b".repeat(58)}.com`, "too_long"],
    ["a leading hyphen", "-acme.com", "bad_hyphen"],
    ["a trailing hyphen", "acme-.com", "bad_hyphen"],
    ["an ACE prefix that is not xn--", "ab--cd.com", "reserved_prefix"],
    ["a bare xn--", "xn--.com", "bad_hyphen"],
    ["an address", "192.168.0.1", "numeric_top"],
    ["no text", null, "not_text"],
  ])("refuses %s", (_, d, reason) => {
    expect(parseMarkDomain(d)).toEqual({ ok: false, reason });
  });

  it("builds the places a token is read from", () => {
    expect(markFileUrl(domain("joes-plumbing.com"))).toBe("https://joes-plumbing.com/.well-known/kalux.txt");
    expect(markDnsName(domain("joes-plumbing.com"))).toBe("_kalux.joes-plumbing.com");
  });
});

describe("the pinned public suffix list", () => {
  it("is the copy its source line names, unedited", () => {
    expect(PUBLIC_SUFFIX_SOURCE.commit).toBe("ac5bc7fb4ad642a1911190bed1d4d059e7db1ed0");
    expect(PUBLIC_SUFFIX_SOURCE.sha256).toBe("6453d03fd10fc2eff28442cb5dd72371111d173f61c2eb618d23c5a080d630a0");
    expect(PUBLIC_SUFFIX_SOURCE.url).toContain(PUBLIC_SUFFIX_SOURCE.commit);
    const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
    expect(sha(ICANN_SUFFIX_RULES)).toBe("14edd021a453a6a042d4f3caf1da15cebd7b1b174f6545945b95088a7af97672");
    expect(sha(PRIVATE_SUFFIX_RULES)).toBe("1656195fc1f5f66bb21027ca1e1eada48b8cf798690f39e61447e0f26d0b7473");
  });

  it("holds the counts it states, every rule in ASCII, none twice", () => {
    const icann = ICANN_SUFFIX_RULES.split("\n");
    const priv = PRIVATE_SUFFIX_RULES.split("\n");
    expect(icann.length).toBe(PUBLIC_SUFFIX_SOURCE.icannRules);
    expect(priv.length).toBe(PUBLIC_SUFFIX_SOURCE.privateRules);
    const rule = /^(?:!|\*\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
    for (const r of [...icann, ...priv]) expect(rule.test(r), r).toBe(true);
    expect(new Set([...icann, ...priv]).size).toBe(icann.length + priv.length);
  });

  it.each([
    ["joes-plumbing.com", "com", "icann"],
    ["acme.co.uk", "co.uk", "icann"],
    ["acme.github.io", "github.io", "private"],
    ["github.io", "github.io", "private"],
    ["acme.ck", "acme.ck", "icann"],
    ["www.ck", "ck", "icann"],
    ["city.kawasaki.jp", "kawasaki.jp", "icann"],
    ["x.city.kawasaki.jp", "kawasaki.jp", "icann"],
    ["acme.xn--55qx5d.cn", "xn--55qx5d.cn", "icann"],
    ["acme.notatld", "notatld", null],
  ])("finds the public suffix of %s", (d, suffix, section) => {
    expect(publicSuffix(domain(d))).toMatchObject({ suffix, section });
  });

  it.each([
    ["joes-plumbing.com", null],
    ["acme.co.uk", null],
    ["www.ck", null],
    ["city.kawasaki.jp", null],
    ["acme.xn--55qx5d.cn", null],
    ["acme.github.io", "private_suffix"],
    ["github.io", "private_suffix"],
    ["acme.blogspot.com", "private_suffix"],
    ["acme.herokuapp.com", "private_suffix"],
    ["acme.us.com", "private_suffix"],
    ["co.uk", "is_suffix"],
    ["acme.ck", "is_suffix"],
    ["xn--55qx5d.cn", "is_suffix"],
    ["shop.acme.com", "subdomain"],
    ["www.joes-plumbing.com", "subdomain"],
    ["x.city.kawasaki.jp", "subdomain"],
    ["acme.notatld", "unlisted_suffix"],
  ])("rules on %s", (d, refusal) => {
    expect(suffixRefusal(domain(d))).toBe(refusal);
  });
});

describe("the checks", () => {
  it("follow the program's rule", () => {
    expect(markChecksFailure(1, true)).toBeNull();
    expect(markChecksFailure(2, true)).toBeNull();
    expect(markChecksFailure(15, true)).toBeNull();
    expect(markChecksFailure(8, false)).toBeNull();
    expect(markChecksFailure(16, false)).toBeNull();
    expect(markChecksFailure(0, false)).toBe("no_checks");
    expect(markChecksFailure(4, true)).toBe("official_without_domain_bit");
    expect(markChecksFailure(1, false)).toBe("domain_bit_without_domain");
    expect(markChecksFailure(8, true)).toBe("domain_without_domain_bit");
    for (const bad of [256, -1, 1.5, "1", null]) expect(markChecksFailure(bad, true)).toBe("not_u8");
  });

  it("are known only when every bit has words", () => {
    expect(markChecksKnown(15)).toBe(true);
    expect(markChecksKnown(16)).toBe(false);
    expect(markChecksKnown(17)).toBe(false);
    expect(markChecksKnown(0)).toBe(false);
  });
});

describe("the marking rule", () => {
  const plan = (name: string, d: string | null, checks: number, account = BUSINESS) => planMark({ name, account, marker: MARKER, domain: d, checks });

  it("lets a plain business through with a domain check", () => {
    expect(plan("joes-plumbing", "joes-plumbing.com", 1)).toEqual({ ok: true, value: { name: "joes-plumbing", account: BUSINESS, domain: "joes-plumbing.com", checks: 1 } });
    expect(plan("joes-plumbing", "joes-plumbing.co.uk", 3).ok).toBe(true);
    expect(plan("joes-plumbing", "joes-plumbing.com", 9).ok).toBe(true);
  });

  it("keeps an xn-- domain exactly as stored", () => {
    expect(plan("joes-plumbing", "xn--80ak6aa92e.com", 1)).toMatchObject({ ok: true, value: { domain: "xn--80ak6aa92e.com" } });
  });

  it.each([
    ["the marker's own account", () => planMark({ name: "joes-plumbing", account: MARKER, marker: MARKER, domain: "joes-plumbing.com", checks: 1 }), "own_account"],
    ["a bad name", () => plan("Joes", "joes.com", 1), "bad_name"],
    ["a bad account", () => plan("joes-plumbing", "joes-plumbing.com", 1, "aleo1nope"), "bad_account"],
    ["a bad marker", () => planMark({ name: "joes-plumbing", account: BUSINESS, marker: "x", domain: "joes-plumbing.com", checks: 1 }), "bad_marker"],
    ["a register check alone (D2 a)", () => plan("joes-plumbing", null, 8), "domain_bit_required"],
    ["a bit the app has no words for", () => plan("joes-plumbing", "joes-plumbing.com", 17), "unknown_check"],
    ["the official check alone", () => plan("joes-plumbing", "joes-plumbing.com", 4), "bad_checks"],
    ["a domain check with no domain", () => plan("joes-plumbing", null, 1), "bad_checks"],
    ["a domain that is not one", () => plan("joes-plumbing", "Joes-Plumbing.com", 1), "bad_domain"],
    ["a name on a shared host", () => plan("joes-plumbing", "joes-plumbing.github.io", 1), "private_suffix"],
    ["a subdomain", () => plan("joes-plumbing", "shop.joes-plumbing.com", 1), "subdomain"],
    ["a public suffix", () => plan("joes-plumbing", "co.uk", 1), "is_suffix"],
    ["a top label nobody lists", () => plan("joes-plumbing", "joes-plumbing.notatld", 1), "unlisted_suffix"],
  ])("refuses %s", (_, call, reason) => {
    expect(call()).toMatchObject({ ok: false, reason: { reason } });
  });

  it("refuses a look-alike of a reserved name, on the name or on the domain", () => {
    expect(plan("paypa1", "joes-plumbing.com", 5)).toEqual({ ok: false, reason: { reason: "look_alike", on: "name", entry: "paypal", allowedWithOfficial: false } });
    expect(plan("joes-plumbing", "paypa1.com", 5)).toEqual({ ok: false, reason: { reason: "look_alike", on: "domain", entry: "paypal", allowedWithOfficial: false } });
    expect(plan("joes-plumbing", "chase-support.com", 5)).toMatchObject({ ok: false, reason: { reason: "look_alike", on: "domain" } });
    expect(plan("chase-support", "chase-support.com", 5)).toMatchObject({ ok: false, reason: { reason: "look_alike", on: "name" } });
  });

  it("allows an exact reserved match only with the official-domain check", () => {
    expect(plan("chase", "chase.com", 1)).toEqual({ ok: false, reason: { reason: "look_alike", on: "name", entry: "chase", allowedWithOfficial: true } });
    expect(plan("chase", "chase.com", 3)).toMatchObject({ ok: false, reason: { reason: "look_alike", allowedWithOfficial: true } });
    expect(plan("chase", "chase.com", 5)).toMatchObject({ ok: true, value: { name: "chase", domain: "chase.com", checks: 5 } });
    // Two forms of one organisation's line of the list.
    expect(plan("bank-of-america", "bankofamerica.com", 5).ok).toBe(true);
    expect(plan("bank-of-america", "bofa.com", 5).ok).toBe(true);
  });

  it("refuses an exact name with another organisation's domain, or with an ordinary one", () => {
    expect(plan("chase", "citibank.com", 5)).toMatchObject({ ok: false, reason: { reason: "look_alike", on: "name", allowedWithOfficial: false } });
    expect(plan("chase", "joes-plumbing.com", 5)).toMatchObject({ ok: false, reason: { reason: "look_alike", on: "name", allowedWithOfficial: false } });
    expect(plan("joes-plumbing", "chase.com", 5)).toMatchObject({ ok: false, reason: { reason: "look_alike", on: "domain", allowedWithOfficial: false } });
  });
});

describe("reading the token file", () => {
  const other = `kalux-mark v1 network=testnet name=joes-repairs account=${MARKER}`;

  it("finds the expected line among token lines", () => {
    expect(checkMarkFile(TOKEN, TOKEN)).toEqual({ ok: true, value: 1 });
    expect(checkMarkFile(`${TOKEN}\n`, TOKEN)).toEqual({ ok: true, value: 1 });
    expect(checkMarkFile(`${other}\n${TOKEN}\n`, TOKEN)).toEqual({ ok: true, value: 2 });
    expect(checkMarkFile(`${other}\r\n${TOKEN}\r\n`, TOKEN)).toEqual({ ok: true, value: 2 });
  });

  it("refuses an HTML page, a file with any other line, and a file without the line", () => {
    expect(checkMarkFile(`<!doctype html><html><body>${TOKEN}</body></html>`, TOKEN)).toEqual({ ok: false, reason: { reason: "not_a_token_line", line: 1 } });
    expect(checkMarkFile(`${TOKEN}\n# a comment\n`, TOKEN)).toEqual({ ok: false, reason: { reason: "not_a_token_line", line: 2 } });
    expect(checkMarkFile(`${TOKEN}\n\n`, TOKEN)).toEqual({ ok: false, reason: { reason: "not_a_token_line", line: 2 } });
    expect(checkMarkFile(`\u{feff}${TOKEN}`, TOKEN)).toEqual({ ok: false, reason: { reason: "not_a_token_line", line: 1 } });
    expect(checkMarkFile(other, TOKEN)).toEqual({ ok: false, reason: { reason: "missing" } });
    expect(checkMarkFile(TOKEN.replace("testnet", "mainnet"), TOKEN)).toEqual({ ok: false, reason: { reason: "missing" } });
    expect(checkMarkFile("", TOKEN)).toEqual({ ok: false, reason: { reason: "empty" } });
    expect(checkMarkFile(`${TOKEN}\n`.repeat(40), TOKEN)).toEqual({ ok: false, reason: { reason: "too_long" } });
  });
});

describe("reading the TXT record", () => {
  it("joins the strings of one record and finds the line", () => {
    const split = `"${TOKEN.slice(0, 50)}" "${TOKEN.slice(50)}"`;
    expect(digRecords(split)).toEqual([TOKEN]);
    expect(digRecords("")).toEqual([]);
    expect(checkMarkDns(`"${TOKEN}"\n`, TOKEN)).toEqual({ ok: true, value: 1 });
    expect(checkMarkDns(`"v=spf1 -all"\n"${TOKEN}"\n`, TOKEN)).toEqual({ ok: false, reason: { reason: "not_a_token_line", line: 1 } });
  });

  it("refuses an escape, unquoted text, an empty answer and a missing line", () => {
    expect(digRecords(`"a\\"b"`)).toBeNull();
    expect(digRecords(TOKEN)).toBeNull();
    expect(checkMarkDns(TOKEN, TOKEN)).toEqual({ ok: false, reason: { reason: "not_a_token_line", line: 1 } });
    expect(checkMarkDns("", TOKEN)).toEqual({ ok: false, reason: { reason: "empty" } });
    expect(checkMarkDns(`"${TOKEN.replace("joes-plumbing", "joes-repairs")}"`, TOKEN)).toEqual({ ok: false, reason: { reason: "missing" } });
  });
});

describe("the evidence record", () => {
  // The two records of ../scripts/mark_evidence_vectors.py, which derives their values on its own.
  const ONE: MarkEvidence = {
    v: 1,
    network: "testnet",
    name: "joes-plumbing" as Name,
    account: BUSINESS,
    marker: MARKER,
    checks: 3,
    domain: "joes-plumbing.com" as MarkDomain,
    height: 1234567,
    file: {
      url: "https://joes-plumbing.com/.well-known/kalux.txt",
      status: 301,
      redirect: "https://www.joes-plumbing.com/.well-known/kalux.txt",
      redirectStatus: 200,
      text: `${TOKEN}\n`,
    },
    dns: {
      name: "_kalux.joes-plumbing.com",
      answers: [
        { resolver: "1.1.1.1", text: `"${TOKEN}"\n` },
        { resolver: "8.8.8.8", text: `"${TOKEN}"\n` },
      ],
    },
    register: "",
    contact: "A hello from joes-plumbing",
    notes: "Read from my own machine.",
  };
  const CHASE_TOKEN = `kalux-mark v1 network=mainnet name=chase account=${BUSINESS}`;
  const TWO: MarkEvidence = {
    v: 1,
    network: "mainnet",
    name: "chase" as Name,
    account: BUSINESS,
    marker: MARKER,
    checks: 13,
    domain: "chase.com" as MarkDomain,
    height: 9,
    file: { url: "https://chase.com/.well-known/kalux.txt", status: 200, redirect: null, redirectStatus: null, text: CHASE_TOKEN },
    dns: null,
    register: "Entry 42 in a public register",
    contact: "",
    notes: "",
  };
  const SALT_ONE = run(0, 32);
  const SALT_TWO = run(100, 32);

  it("encodes to the bytes the vector script derives", () => {
    const one = encodeMarkEvidence(ONE);
    const two = encodeMarkEvidence(TWO);
    if (!one.ok || !two.ok) throw new Error("did not encode");
    expect(one.value.length).toBe(1130);
    expect(toHex(sha3_256(one.value))).toBe("3d5844decee9c5bcc52b6178f09ac9209396deded725fc4adfabcf343a803221");
    expect(two.value.length).toBe(639);
    expect(toHex(sha3_256(two.value))).toBe("675f27827cd3bdcbd599884980bdb8a0e224d3a06ac3b423111aa788a1979822");
  });

  it("commits to the fixed vectors", () => {
    expect(evidenceCommitment(SALT_ONE, ONE)).toEqual({ ok: true, value: 1111630175065631462873811856592232202559068404042702485302684215494996099n });
    expect(evidenceCommitment(SALT_TWO, ONE)).toEqual({ ok: true, value: 165046699532456681624566644668756439464291414348384688329055648045937678198n });
    expect(evidenceCommitment(SALT_TWO, TWO)).toEqual({ ok: true, value: 23972206803632015983502468131836042456300102783068885643077729325766217624n });
  });

  it("is a field below 2^248, and changes with the salt or one changed byte", () => {
    const base = evidenceCommitment(SALT_ONE, ONE);
    if (!base.ok) throw new Error("no commitment");
    expect(base.value > 0n && base.value < 1n << 248n).toBe(true);
    const salt = SALT_ONE.slice();
    salt[31] = (salt[31] as number) ^ 1;
    expect(evidenceCommitment(salt, ONE)).not.toEqual(base);
    expect(evidenceCommitment(SALT_ONE, { ...ONE, notes: "Read from my own machine," })).not.toEqual(base);
    expect(evidenceCommitment(SALT_ONE, { ...ONE, height: 1234568 })).not.toEqual(base);
  });

  it("reads back from the vault as plain data, to the same commitment", () => {
    const back: unknown = JSON.parse(JSON.stringify(ONE));
    expect(checkMarkEvidence(back).ok).toBe(true);
    expect(evidenceCommitment(SALT_ONE, back)).toEqual(evidenceCommitment(SALT_ONE, ONE));
  });

  it("refuses a salt that is not 32 bytes, and a record that does not check", () => {
    expect(evidenceCommitment(run(0, 31), ONE)).toEqual({ ok: false, reason: "bad_salt" });
    expect(evidenceCommitment(Array.from(SALT_ONE), ONE)).toEqual({ ok: false, reason: "bad_salt" });
    expect(evidenceCommitment(SALT_ONE, { ...ONE, marker: BUSINESS })).toEqual({ ok: false, reason: "bad_evidence" });
    expect(encodeMarkEvidence({ ...ONE, extra: 1 })).toEqual({ ok: false, reason: "bad_evidence" });
  });

  const fieldOf = (value: unknown) => {
    const c = checkMarkEvidence(value);
    return c.ok ? [] : c.problems.map((p) => p.field);
  };

  it.each([
    ["another version", { ...ONE, v: 2 }, "record"],
    ["another network", { ...ONE, network: "canary" }, "network"],
    ["a bad name", { ...ONE, name: "Joes" }, "name"],
    ["the marker's own account", { ...ONE, marker: BUSINESS }, "marker"],
    ["height 0", { ...ONE, height: 0 }, "height"],
    ["a height above u32", { ...ONE, height: 2 ** 32 }, "height"],
    ["a bad domain", { ...ONE, domain: "Joes.com" }, "domain"],
    ["the official check with no domain bit", { ...ONE, checks: 4, file: null, dns: null }, "checks"],
    ["the website check with no file read", { ...ONE, file: null }, "file"],
    ["a file read with no website check", { ...ONE, checks: 2 }, "file"],
    ["a file read at another address", { ...ONE, file: { ...ONE.file, url: "https://joes-plumbing.com/kalux.txt" } }, "file"],
    ["a redirect to another host", { ...ONE, file: { ...ONE.file, redirect: "https://elsewhere.com/.well-known/kalux.txt" } }, "file"],
    ["a status of 404", { ...ONE, file: { ...ONE.file, status: 404 } }, "file"],
    ["a 200 with a redirect", { ...ONE, file: { ...ONE.file, status: 200 } }, "file"],
    ["a file without the token", { ...ONE, file: { ...ONE.file, text: "<html></html>" } }, "file"],
    ["a DNS read with one resolver", { ...ONE, dns: { ...ONE.dns, answers: [ONE.dns?.answers[0]] } }, "dns"],
    ["the same resolver twice", { ...ONE, dns: { ...ONE.dns, answers: [ONE.dns?.answers[0], ONE.dns?.answers[0]] } }, "dns"],
    ["a DNS read at another name", { ...ONE, dns: { ...ONE.dns, name: "kalux.joes-plumbing.com" } }, "dns"],
    ["a DNS read with no DNS check", { ...ONE, checks: 1 }, "dns"],
    ["the register check with no entry", { ...TWO, register: "" }, "register"],
    ["a register entry with no register check", { ...ONE, register: "Entry 7" }, "register"],
    ["notes not in their kept form", { ...ONE, notes: " Read. " }, "notes"],
    ["notes with a control character", { ...ONE, notes: "a\u0007b" }, "notes"],
    ["notes too long", { ...ONE, notes: "a".repeat(3001) }, "notes"],
  ])("refuses %s", (_, value, field) => {
    expect(fieldOf(value)).toContain(field);
  });

  it("takes both fixed records", () => {
    expect(checkMarkEvidence(ONE).ok).toBe(true);
    expect(checkMarkEvidence(TWO).ok).toBe(true);
  });

  it("encodes the largest record it accepts", () => {
    const lines = Math.floor(4096 / (TOKEN.length + 1));
    const big = {
      ...ONE,
      file: { ...ONE.file, text: `${TOKEN}\n`.repeat(lines) },
      dns: { ...ONE.dns, answers: ["1.1.1.1", "8.8.8.8", "9.9.9.9", "a".repeat(100)].map((resolver) => ({ resolver, text: `"${TOKEN}"\n`.repeat(7) })) },
      register: "",
      contact: "c".repeat(500),
      notes: "n".repeat(3000),
    };
    expect(checkMarkEvidence(big).ok).toBe(true);
    expect(encodeMarkEvidence(big).ok).toBe(true);
    const withRegister = { ...big, checks: 11, register: "r".repeat(2000) };
    expect(encodeMarkEvidence(withRegister).ok).toBe(true);
  });
});

describe("the words", () => {
  const d = "joes-plumbing.com";

  it("give each check bit its sentence", () => {
    expect(Object.keys(MARK_CHECK_SENTENCES).sort()).toEqual(Object.keys(MARK_CHECKS).sort());
    expect(markCheckSentences(15, d)).toEqual([
      "A marker named by the Kalux admin checked that the website joes-plumbing.com names this account.",
      "A marker named by the Kalux admin checked that the DNS of joes-plumbing.com names this account.",
      "A marker named by the Kalux admin judged joes-plumbing.com to be the organisation's own domain.",
      "A marker named by the Kalux admin found a business with this name in a public business register.",
    ]);
    expect(markCheckSentences(8, null)).toEqual(["A marker named by the Kalux admin found a business with this name in a public business register."]);
  });

  it("have none for a bit the app does not know, or a domain bit with no domain", () => {
    expect(markCheckSentences(17, d)).toBeNull();
    expect(markCheckSentences(1, null)).toBeNull();
    expect(markLabel(17, d)).toBeNull();
    expect(markLabel(1, null)).toBeNull();
  });

  it("label a mark by what was checked", () => {
    expect(markLabel(1, d)).toEqual({ line: "Domain checked: joes-plumbing.com", second: null });
    expect(markLabel(2, d)).toEqual({ line: "Domain checked: joes-plumbing.com", second: null });
    expect(markLabel(5, d)).toEqual({ line: "Domain checked: joes-plumbing.com", second: "Judged the organisation's own domain" });
    expect(markLabel(8, null)).toEqual({ line: "Found in a business register", second: null });
    expect(markLabel(1, "xn--80ak6aa92e.com")?.line).toBe("Domain checked: xn--80ak6aa92e.com");
  });

  it("give the commands to check it by hand", () => {
    expect(markCheckCommands(domain(d))).toEqual({
      file: "curl --proto '=https' -sS -w '\\n%{http_code} %{url_effective}\\n' https://joes-plumbing.com/.well-known/kalux.txt",
      dns: "dig +short TXT _kalux.joes-plumbing.com",
    });
    expect(markCheckCommands(domain(d), "1.1.1.1").dns).toBe("dig +short TXT _kalux.joes-plumbing.com @1.1.1.1");
    expect(markCheckCommands(domain(d), "1.1.1.1; rm").dns).toBe("dig +short TXT _kalux.joes-plumbing.com");
  });

  it("never say verified, trusted, safe or official", () => {
    const all = [
      ...(markCheckSentences(15, d) ?? []),
      ...[1, 2, 3, 5, 7, 8, 15].flatMap((c) => Object.values(markLabel(c, c === 8 ? null : d) ?? {})),
      MARK_DOES_NOT_MEAN,
      MARK_ADMIN_KEPT,
      MARK_COULD_NOT_CHECK,
      MARK_LINE_GONE,
    ].filter((s): s is string => typeof s === "string");
    expect(all.length).toBeGreaterThan(12);
    for (const s of all) expect(s).not.toMatch(/verif|trust|\bsafe|official/i);
    expect(MARK_COULD_NOT_CHECK).not.toMatch(/not checked/i);
    expect(MARK_ADMIN_KEPT).toBe("The Kalux admin kept this name for this account.");
  });
});
