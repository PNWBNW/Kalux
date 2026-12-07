import { CREDENTIAL_ID_LIMIT, credentialId, holderCommitment, holderFromLock, holderLock } from "@kalux/core";
import { describe, expect, it } from "vitest";
import { type FunctionSpec, inputSpecs } from "../function_table";
import { buildProgramTable } from "../program_table";
import { BASE, type Reply, drive, expectConforms, json, leoFunctions, leoMappings, leoSource, leoStructs, status, testExplorer } from "../test_support";
import { parseValue } from "../value";
import {
  CREDENTIAL_ACTIVE,
  CREDENTIAL_KEY_STRUCT,
  CREDENTIAL_REPLACED,
  CREDENTIAL_STRUCT,
  CREDENTIAL_WITHDRAWN,
  CREDENTIALS_FUNCTIONS,
  CREDENTIALS_MAPPINGS,
  credentialIssuedUnder,
  credentialKeyText,
  decodeCredentialValue,
  issueCredentialInputs,
  readCredential,
  revokeCredentialInputs,
} from "./credentials";
import { nameKey } from "./name_key";

const SOURCE = leoSource("kalux_credentials_v1");
const STRUCTS = leoStructs(SOURCE);
const constant = (name: string) => new RegExp(`const ${name}: \\w+ = ([^;]+);`).exec(SOURCE)?.[1]?.trim();
const pairs = (struct: object) => Object.entries(struct);
const TABLE = buildProgramTable("testnet", { kalux_credentials_v1: { edition: 0, sha256: "8".repeat(64) }, kalux_names_v1: { edition: 0, sha256: "1".repeat(64) } });
const ONLY_CREDENTIALS = buildProgramTable("testnet", { kalux_credentials_v1: { edition: 0, sha256: "8".repeat(64) } });

// The fixed vector of core's known-answer test (credential.test.ts), derived there by a script
// written without either package: the worker's account and secret, the issuer, and a root.
const run = (start: number, length: number) => Uint8Array.from({ length }, (_, i) => (start + i) & 0xff);
const SUBJECT = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const ISSUER = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z";
const OTHER = "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg";
const ROOT = run(64, 32);
const ID = 26998688532732175504273467556788044075039221049272413765700634529733364902n;

/** The id as the business's app makes it: the worker's lock, then the holder commitment from the lock and the account, then the id. */
function vectorId(): bigint {
  const lock = holderLock(run(1, 32));
  if (!lock.ok) throw new Error("lock");
  const holder = holderFromLock(SUBJECT, lock.value);
  if (!holder.ok) throw new Error("holder");
  const id = credentialId(ISSUER, holder.value, ROOT);
  if (!id.ok) throw new Error("id");
  return id.value;
}

describe("the tables match the program's source", () => {
  it("both functions and their inputs, the mapping, both structs", () => {
    expect(leoFunctions(SOURCE)).toEqual(Object.fromEntries(Object.entries(CREDENTIALS_FUNCTIONS as Record<string, FunctionSpec>).map(([k, v]) => [k, inputSpecs(v)])));
    expect(leoMappings(SOURCE)).toEqual(CREDENTIALS_MAPPINGS);
    expect(STRUCTS).toEqual({ CredentialKey: pairs(CREDENTIAL_KEY_STRUCT), Credential: pairs(CREDENTIAL_STRUCT) });
  });

  it("the statuses, and the checks the builders make before a call", () => {
    expect(constant("ACTIVE")).toBe(`${CREDENTIAL_ACTIVE}u8`);
    expect(constant("REPLACED")).toBe(`${CREDENTIAL_REPLACED}u8`);
    expect(constant("WITHDRAWN")).toBe(`${CREDENTIAL_WITHDRAWN}u8`);
    expect(constant("KIND_BUSINESS")).toBe("1u8");
    const flat = SOURCE.replace(/\s+/g, " ");
    // The only check of the id in the circuit: not 0. The program hashes nothing.
    expect(flat).toContain("assert_neq(id, 0field);");
    expect(/hash/i.test(SOURCE.replace(/\/\/[^\n]*/g, ""))).toBe(false);
    expect(flat).toContain("assert(why == REPLACED || why == WITHDRAWN);");
    // Every entry is keyed by the signer and the id, in this order.
    expect(flat.match(/CredentialKey \{ issuer: issuer, id: id \}/g)).toHaveLength(2);
  });
});

describe("the id: core's two steps, the program's field", () => {
  it("lock, then holder, then id: the known answer, sent and read as one field under the issuer", async () => {
    const id = vectorId();
    expect(id).toBe(ID);
    // The worker's own one-step commitment is the business's two-step one.
    const lock = holderLock(run(1, 32));
    expect(lock.ok && holderFromLock(SUBJECT, lock.value)).toEqual(holderCommitment(SUBJECT, run(1, 32)));
    // A field the program accepts: not 0, and below 2^248, so well below the field's modulus.
    expect(id > 0n && id < CREDENTIAL_ID_LIMIT).toBe(true);
    expect(issueCredentialInputs(id)).toEqual({ ok: true, value: { program: "kalux_credentials_v1", function: "issue", inputs: [`${ID}field`] } });
    expect(revokeCredentialInputs(id, "replaced")).toEqual({ ok: true, value: { program: "kalux_credentials_v1", function: "revoke", inputs: [`${ID}field`, "2u8"] } });
    // The key `issue` stores it under, as the explorer is asked for it.
    expect(credentialKeyText(ISSUER, id)).toBe(`{issuer: ${ISSUER},id: ${ID}field}`);
    const { explorer, vc, net } = testExplorer(() => [json(null)]);
    expect(await drive(readCredential({ explorer, table: TABLE }, ISSUER, id), vc)).toEqual({ ok: true, value: null });
    expect(net.calls.map((c) => decodeURIComponent(c.url))).toEqual([`${BASE}/program/kalux_credentials_v1.aleo/mapping/credentials/{issuer: ${ISSUER},id: ${ID}field}`]);
  });
});

describe("input builders", () => {
  it("issue and revoke conform, and refuse what the program or this app cannot use", () => {
    const i = issueCredentialInputs(ID);
    expect(i.ok).toBe(true);
    if (i.ok) expectConforms(CREDENTIALS_FUNCTIONS.issue, i.value.inputs, STRUCTS);
    const r = revokeCredentialInputs(ID, "withdrawn");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expectConforms(CREDENTIALS_FUNCTIONS.revoke, r.value.inputs, STRUCTS);
      expect(r.value.inputs[1]).toBe("3u8");
    }
    expect(issueCredentialInputs(0n)).toEqual({ ok: false, reason: "bad_id" });
    expect(issueCredentialInputs(CREDENTIAL_ID_LIMIT)).toEqual({ ok: false, reason: "bad_id" });
    expect(issueCredentialInputs(CREDENTIAL_ID_LIMIT - 1n).ok).toBe(true);
    expect(issueCredentialInputs(1 as never)).toEqual({ ok: false, reason: "bad_id" });
    expect(revokeCredentialInputs(0n, "replaced")).toEqual({ ok: false, reason: "bad_id" });
    expect(revokeCredentialInputs(ID, "active" as never)).toEqual({ ok: false, reason: "bad_why" });
    expect(revokeCredentialInputs(ID, "toString" as never)).toEqual({ ok: false, reason: "bad_why" });
  });
});

// Reading

const CREDENTIALS = `${BASE}/program/kalux_credentials_v1.aleo/mapping/`;
const NAMES = `${BASE}/program/kalux_names_v1.aleo/mapping/`;
const nameKeyOf = (name: string) => {
  const k = nameKey(name);
  if (!k.ok) throw new Error(name);
  return k.value;
};
const KEY = nameKeyOf("ridge-homes");

type Fields = { issuer_key: string; status: string; issued_at: string; changed_at: string };
const entry = (over: Partial<Fields> = {}) => {
  const f: Fields = { issuer_key: `${KEY}field`, status: "1u8", issued_at: "30u32", changed_at: "30u32", ...over };
  return `{\n  ${Object.entries(f).map(([k, v]) => `${k}: ${v}`).join(",\n  ")}\n}`;
};

function chain(values: Record<string, Reply>) {
  return testExplorer((url) => {
    if (url.startsWith(CREDENTIALS)) return [values[`credentials/${decodeURIComponent(url.slice(CREDENTIALS.length + "credentials/".length))}`] ?? json(null)];
    if (url.startsWith(NAMES)) return [values[`owner_of/${decodeURIComponent(url.slice(NAMES.length + "owner_of/".length))}`] ?? json(null)];
    return [status(404)];
  });
}

async function read(values: Record<string, Reply>, table = TABLE, issuer = ISSUER, id = ID) {
  const { explorer, vc } = chain(values);
  return drive(readCredential({ explorer, table }, issuer, id), vc);
}

const at = (issuer = ISSUER, id = ID) => `credentials/${credentialKeyText(issuer, id)}`;

describe("reading a credential", () => {
  it("an active credential whose issuer still holds the name", async () => {
    expect(await read({ [at()]: json(entry()), [`owner_of/${KEY}field`]: json(ISSUER) })).toEqual({
      ok: true,
      value: { issuer: ISSUER, id: ID, issuerKey: KEY, status: "active", issuedAt: 30, changedAt: 30, issuerName: "held" },
    });
  });

  it("replaced and withdrawn, with the change's height; the name now another's, or unread", async () => {
    expect(await read({ [at()]: json(entry({ status: "2u8", changed_at: "38u32" })), [`owner_of/${KEY}field`]: json(OTHER) })).toMatchObject({
      ok: true,
      value: { status: "replaced", issuedAt: 30, changedAt: 38, issuerName: "not_held" },
    });
    expect(await read({ [at()]: json(entry({ status: "3u8", changed_at: "38u32" })) })).toMatchObject({ ok: true, value: { status: "withdrawn", issuerName: "not_held" } });
    expect(await read({ [at()]: json(entry()) }, ONLY_CREDENTIALS)).toMatchObject({ ok: true, value: { status: "active", issuerName: "unchecked" } });
    expect(await read({ [at()]: json(entry()), [`owner_of/${KEY}field`]: json("5field") })).toMatchObject({ ok: true, value: { issuerName: "unchecked" } });
  });

  it("the same id under another issuer is another entry: none here", async () => {
    expect(await read({ [at(OTHER)]: json(entry()) })).toEqual({ ok: true, value: null });
  });

  it("refuses bad input before anything is sent; not deployed", async () => {
    expect(await read({}, TABLE, "aleo1x")).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    expect(await read({}, TABLE, ISSUER.toUpperCase())).toEqual({ ok: false, reason: "bad_input", problem: "bad_address" });
    expect(await read({}, TABLE, ISSUER, 0n)).toEqual({ ok: false, reason: "bad_input", problem: "bad_id" });
    expect(await read({}, TABLE, ISSUER, CREDENTIAL_ID_LIMIT)).toEqual({ ok: false, reason: "bad_input", problem: "bad_id" });
    const { explorer, vc, net } = chain({});
    expect(await drive(readCredential({ explorer }, ISSUER, ID), vc)).toEqual({ ok: false, reason: "not_deployed", program: "kalux_credentials_v1" });
    expect(net.calls).toEqual([]);
  });

  it("refuses an entry the program could not have written", async () => {
    const problem = (p: string) => ({ ok: false, reason: "bad_value", problem: p });
    const bad = (over: Partial<Fields>) => read({ [at()]: json(entry(over)) });
    expect(await bad({ status: "0u8" })).toEqual(problem("bad_status"));
    expect(await bad({ status: "4u8" })).toEqual(problem("bad_status"));
    expect(await bad({ changed_at: "29u32", status: "2u8" })).toEqual(problem("bad_heights"));
    expect(await bad({ changed_at: "31u32" })).toEqual(problem("bad_heights"));
    expect(await bad({ issuer_key: "0field" })).toEqual(problem("bad_issuer_key"));
    expect(await bad({ issuer_key: `${1n << 248n}field` })).toEqual(problem("bad_issuer_key"));
    expect(await bad({ issued_at: "30u64" })).toEqual(problem("wrong_type"));
    const extra = parseValue(`{ issuer_key: 1field, status: 1u8, issued_at: 1u32, changed_at: 1u32, more: 1u8 }`);
    expect(extra.ok && decodeCredentialValue(extra.value)).toEqual({ ok: false, reason: "wrong_members" });
  });

  it("names the business name it was issued under only when the keys match", () => {
    expect(credentialIssuedUnder({ issuerKey: KEY }, "ridge-homes")).toBe(true);
    expect(credentialIssuedUnder({ issuerKey: KEY }, "ridge-home")).toBe(false);
    expect(credentialIssuedUnder({ issuerKey: KEY }, "Ridge-Homes")).toBe(false);
  });
});
