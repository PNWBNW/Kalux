import { fromBase64Url, generateKeyPair, toBase64Url } from "@kalux/crypto";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  FIXED_COLLECTIONS,
  MAX_FACT_SEEDS,
  MAX_HELD_CREDENTIALS,
  MAX_VOUCHED,
  MAX_CONVERSATIONS,
  MAX_MY_POSTINGS,
  MAX_PAGES,
  MAX_TOTAL_PAGES,
  NEW_SETUP,
  SCHEMAS,
  VAULT_COLLECTION_LIMIT,
  applicantsCollection,
  canAskForCredential,
  canVouch,
  collectionKind,
  conversationCollection,
  conversationPageCollection,
  emptyKeys,
  hasApplied,
  isHidden,
  readCollection,
  vouchedAfterKept,
} from "./collections";
import { PAGE_MESSAGES, receive, startWithHello } from "./conversation";
import { validateCredentialFacts } from "./credential";
import { credentialId, credentialOpening, holderFromLock, holderLock, prepareCredential } from "./credential_id";
import { makeMessage } from "./message";
import { EMPTY_OPPORTUNITIES, MAX_MY_OPPORTUNITIES, MAX_RECEIVED_RESPONSES, MAX_RESPONSE_KEYS, hasResponded } from "./opportunity_vault";
import type { Name } from "./names";
import { type Schema, firstVersion, readWith } from "./schema";
import { fail, isRecord, ok } from "./result";
import { localId, messageId, postingId } from "./test_support";

const WALLET = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
const BUSINESS = "aleo1z0hm7szzffq864307fvz3hc69xnyaqzy7dftdjcrf0lgnsc5my8sjuwd5z";
const b64 = (n: number, fill = 7) => toBase64Url(new Uint8Array(n).fill(fill));
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const SHARED_CONVERSATION = localId();

async function samples(): Promise<Record<string, unknown>> {
  const pair = await generateKeyPair("session");
  const convId = localId();
  const text = makeMessage(messageId(), "text", { text: "Hello." });
  if (!text.ok) throw new Error("message");
  const started = startWithHello(convId, { name: "ridge-homes" as Name, address: null });
  if (!started.ok) throw new Error("conversation");
  const conversation = started.value;
  const stored = { message: text.value, mine: true, counter: 0, at: 5 };
  const ref = localId();
  return {
    profile: { v: 1, accountKind: "business", name: "ridge-homes", fieldOfWork: "roofing", area: "Yakima", about: "Roofs since 1998.\nLicensed." },
    keys: {
      v: 1,
      markerSecret: b64(32),
      hiring: { [postingId(1)]: { publicKey: toBase64Url(pair.publicKey), scalar: b64(32, 1) } },
      hello: { [localId()]: { publicKey: toBase64Url(pair.publicKey), scalar: b64(32, 2) } },
      pairs: { [localId()]: b64(32, 3) },
      factSeeds: { [localId()]: b64(32, 4) },
      kemHiring: { [postingId(1)]: b64(64, 5) },
      kemHello: { [localId()]: b64(64, 6) },
      opportunity: { [postingId(4)]: [{ publicKey: toBase64Url(pair.publicKey), scalar: b64(32, 11) }, { publicKey: toBase64Url(pair.publicKey), scalar: b64(32, 12) }] },
      kemOpportunity: { [postingId(4)]: [b64(64, 13), b64(64, 14)] },
    },
    conversations: {
      v: 1,
      entries: [{ id: convId, them: { name: "ridge-homes", address: null }, postingId: null, hello: "connected", lastAt: 9, unread: 2 }],
    },
    [conversationCollection(convId)]: json(receive(conversation, 0, { v: 1 }, 1).conversation),
    [conversationPageCollection(convId, 3)]: { v: 1, conversationId: convId, page: 3, messages: [stored] },
    postings: { v: 1, entries: [{ ref, postingId: postingId(1), title: "Roofer", createdAt: 1 }] },
    [applicantsCollection(ref)]: { v: 1, postingId: postingId(1), applicants: [{ oneTimeKey: toBase64Url(pair.publicKey), conversationId: convId, name: "sam-rivera" }] },
    applications: { v: 1, entries: [{ postingId: postingId(2), conversationId: localId(), appliedAt: 3 }], markers: [b64(32, 9)] },
    drafts: { v: 1, entries: [{ id: localId(), kind: "posting", updatedAt: 4, fields: { title: "Roo", payMin: 2000, remote: false, location: null } }] },
    settings: { ...DEFAULT_SETTINGS, defaultArea: "Yakima" },
    hidden: { v: 1, names: ["spam-co"] },
    resume: { v: 2, facts: [{ kind: "skill", fields: { name: "Roofing" } }], commitment: { seed: localId(), places: [37] } },
    setup: { v: 1, recovery: "made", wallet: WALLET, walletLater: false, nameLater: true },
    jobs: {
      v: 2,
      offered: [
        {
          ref: localId(),
          conversationId: convId,
          customer: WALLET,
          nonce: b64(31, 9),
          about: b64(32, 3),
          kind: 1,
          partner: 0,
          terms: toBase64Url(new Uint8Array(64).fill(1)),
          days: 14,
          acceptBy: 28_800 * 200,
          earlier: [],
          offerId: null,
          job: "77",
          accepted: true,
          onward: null,
          handoff: null,
          at: 6,
        },
      ],
      received: [{ job: "78", conversationId: localId(), business: WALLET, about: b64(32, 4), acceptBy: 28_800 * 201, stage: "accepted", kind: null, partner: null, terms: null, slip: null, onward: null, handoff: null, at: 7 }],
    },
    reviews: {
      v: 1,
      written: [{ job: "78", business: WALLET, acceptBy: 28_800 * 201, stars: 5, tags: 3, words: "On time and tidy.", revision: 0, withdrawn: false, onChain: true, at: 8 }],
      replies: [{ job: "77", revision: 0, words: "Thank you.", onChain: false, at: 9 }],
    },
    ...credentialSamples(),
    opportunities: {
      v: 1,
      posted: [{ opportunityId: postingId(4), title: "Framing crew wanted", createdAt: 10 }],
      responded: [{ poster: BUSINESS, opportunityId: postingId(5), conversationId: localId(), sentAt: 11 }],
      markers: [b64(32, 15)],
      received: [{ conversationId: convId, opportunityId: postingId(4), from: BUSINESS, name: "pine-cleaning", checkedAt: 12 }],
    },
  };
}

/** A worker's two entries (an ask and a kept credential) and the business's entry for the same credential. */
function credentialSamples() {
  const secret = new Uint8Array(32).fill(21);
  const lock = holderLock(secret);
  const facts = validateCredentialFacts({ kind: "skill", fields: { skill: "Slate roofing", level: "expert" } });
  if (!lock.ok || !facts.ok) throw new Error("credential sample");
  const made = prepareCredential({ issuer: BUSINESS, issuerName: "ridge-homes", subject: WALLET, lock: lock.value, facts: facts.value, seed: new Uint8Array(32).fill(22) });
  if (!made.ok) throw new Error("credential sample");
  const opening = credentialOpening({ ...made.value, secret, records: made.value.records });
  const conv = localId();
  // The kept credential answered one ask; the ask still waiting is another message.
  const base = { conversationId: conv, request: messageId() };
  return {
    credentials: {
      v: 1,
      entries: [
        { state: "asked", ref: localId(), conversationId: conv, request: messageId(), kind: "employment", issuer: BUSINESS, subject: WALLET, secret: b64(32, 23), askedAt: 7 },
        { state: "kept", ref: localId(), ...base, opening, id: made.value.id.toString(), keptAt: 8 },
      ],
    },
    vouched: {
      v: 1,
      entries: [
        {
          ref: localId(),
          ...base,
          issuer: BUSINESS,
          issuerName: "ridge-homes",
          subject: WALLET,
          lock: toBase64Url(lock.value),
          holder: toBase64Url(made.value.holder),
          root: toBase64Url(made.value.root),
          id: made.value.id.toString(),
          facts: opening.facts,
          seed: toBase64Url(made.value.seed),
          stage: "delivered",
          createdAt: 6,
        },
      ],
    },
  };
}

describe("every collection", () => {
  it("round-trips: what is read is what was kept, at its current version, not migrated", async () => {
    const all = await samples();
    const kinds = new Set<string>();
    for (const [name, value] of Object.entries(all)) {
      const read = readCollection(name, json(value));
      expect(read.ok, name).toBe(true);
      if (!read.ok) continue;
      kinds.add(read.value.kind);
      expect(read.migrated).toBe(false);
      expect(json(read.value.value)).toEqual(json(value));
    }
    expect([...kinds].sort()).toEqual(Object.keys(SCHEMAS).sort());
  });

  it("refuses damage: an extra field, a wrong type, a missing field, not an object", async () => {
    const all = await samples();
    for (const [name, value] of Object.entries(all)) {
      const v = value as Record<string, unknown>;
      const firstField = Object.keys(v).find((k) => k !== "v") as string;
      const { [firstField]: _, ...missing } = v;
      for (const bad of [{ ...v, extra: 1 }, { ...v, [firstField]: Symbol.for("x") }, missing, [v], "text"])
        expect(readCollection(name, bad), `${name} ${JSON.stringify(Object.keys(bad as object))}`).toEqual({ ok: false, reason: "damaged" });
    }
  });

  it("keys written before the ML-KEM seeds read as having none", () => {
    const { kemHiring: _h, kemHello: _k, ...older } = emptyKeys();
    expect(readCollection("keys", { ...older, pairs: { [localId()]: b64(32) } })).toMatchObject({ ok: true, value: { kind: "keys", value: { kemHiring: {}, kemHello: {} } } });
  });

  it("keys written before the response keys read as having none", () => {
    const { opportunity: _o, kemOpportunity: _k, ...older } = emptyKeys();
    expect(readCollection("keys", older)).toMatchObject({ ok: true, value: { kind: "keys", value: { opportunity: {}, kemOpportunity: {} } } });
    const { kemHiring: _h, kemHello: _e, ...oldest } = older;
    expect(readCollection("keys", oldest)).toMatchObject({ ok: true, value: { kind: "keys", value: { kemHiring: {}, kemHello: {}, opportunity: {} } } });
  });

  it("keys keep every response key an opportunity had, up to MAX_RESPONSE_KEYS", async () => {
    const pair = { publicKey: toBase64Url((await generateKeyPair("session")).publicKey), scalar: b64(32, 1) };
    const many = (n: number) => ({ ...emptyKeys(), opportunity: { [postingId(4)]: Array(n).fill(pair) }, kemOpportunity: { [postingId(4)]: Array(n).fill(b64(64)) } });
    expect(readCollection("keys", many(MAX_RESPONSE_KEYS)).ok).toBe(true);
    expect(readCollection("keys", many(MAX_RESPONSE_KEYS + 1))).toEqual({ ok: false, reason: "damaged" });
    expect(readCollection("keys", many(0))).toEqual({ ok: false, reason: "damaged" });
    const one = many(1);
    for (const bad of [
      { ...one, kemOpportunity: { [postingId(4)]: [b64(64), b64(64)] } },
      { ...one, kemOpportunity: { [postingId(5)]: [b64(64)] } },
      { ...one, kemOpportunity: {} },
      { ...one, kemOpportunity: { [postingId(4)]: [b64(32)] } },
      { ...one, opportunity: { [localId()]: [pair] }, kemOpportunity: { [localId()]: [b64(64)] } },
      (({ kemOpportunity: _, ...rest }) => rest)(one),
    ])
      expect(readCollection("keys", bad)).toEqual({ ok: false, reason: "damaged" });
  });

  it("says a version it never wrote, or a newer one, plainly", async () => {
    const all = await samples();
    for (const [name, value] of Object.entries(all)) {
      expect(readCollection(name, { ...(value as object), v: ((value as { v: number }).v ?? 1) + 1 })).toEqual({ ok: false, reason: "newer_version" });
      for (const v of [0, -1, 1.5, "1", null, undefined]) expect(readCollection(name, { ...(value as object), v })).toEqual({ ok: false, reason: "unknown_version" });
    }
  });

  it.each<[string, unknown]>([
    ["profile with an unknown kind of account", { v: 1, accountKind: "robot", name: null, fieldOfWork: "none", area: "", about: "" }],
    ["profile with a control character", { v: 1, accountKind: "person", name: null, fieldOfWork: "none", area: "a\u0007", about: "" }],
    ["keys with a short secret", { ...emptyKeys(), markerSecret: b64(31) }],
    ["keys under a bad id", { ...emptyKeys(), pairs: { nope: b64(32) } }],
    ["keys with a short ML-KEM seed", { ...emptyKeys(), kemHello: { [localId()]: b64(32) } }],
    ["keys with one of the two ML-KEM maps", (({ kemHello: _, ...rest }) => rest)(emptyKeys())],
    ["keys with a prototype entry", JSON.parse(`{"v":1,"markerSecret":null,"hiring":{},"hello":{},"pairs":{"__proto__":"${b64(32)}"},"factSeeds":{}}`)],
    ["applications with a marker twice", { v: 1, entries: [], markers: [b64(32), b64(32)] }],
    ["opportunities with a marker twice", { ...EMPTY_OPPORTUNITIES, markers: [b64(32), b64(32)] }],
    ["opportunities with a short marker", { ...EMPTY_OPPORTUNITIES, markers: [b64(31)] }],
    ["opportunities with one posted twice", { ...EMPTY_OPPORTUNITIES, posted: [{ opportunityId: postingId(4), title: "A", createdAt: 1 }, { opportunityId: postingId(4), title: "B", createdAt: 2 }] }],
    ["opportunities with a title of 121 bytes", { ...EMPTY_OPPORTUNITIES, posted: [{ opportunityId: postingId(4), title: "a".repeat(121), createdAt: 1 }] }],
    [
      "opportunities with one response sent twice",
      { ...EMPTY_OPPORTUNITIES, responded: [1, 2].map((n) => ({ poster: BUSINESS, opportunityId: postingId(5), conversationId: localId(), sentAt: n })) },
    ],
    ["opportunities with a poster that is not an address", { ...EMPTY_OPPORTUNITIES, responded: [{ poster: "aleo1xyz", opportunityId: postingId(5), conversationId: localId(), sentAt: 1 }] }],
    [
      "opportunities with two admitted in one conversation",
      { ...EMPTY_OPPORTUNITIES, received: [4, 5].map((n) => ({ conversationId: SHARED_CONVERSATION, opportunityId: postingId(n), from: BUSINESS, name: "pine-cleaning", checkedAt: 1 })) },
    ],
    ["opportunities with an admitted name that is not a name", { ...EMPTY_OPPORTUNITIES, received: [{ conversationId: localId(), opportunityId: postingId(4), from: BUSINESS, name: "Pine", checkedAt: 1 }] }],
    ["drafts with a nested object", { v: 1, entries: [{ id: localId(), kind: "posting", updatedAt: 1, fields: { a: { b: 1 } } }] }],
    ["drafts of an unknown kind", { v: 1, entries: [{ id: localId(), kind: "invoice", updatedAt: 1, fields: {} }] }],
    ["hidden with a name twice", { v: 1, names: ["spam-co", "spam-co"] }],
    ["settings with a word for a switch", { ...DEFAULT_SETTINGS, lookAlikeWarnings: "yes" }],
    ["setup with an unknown recovery choice", { ...NEW_SETUP, recovery: "maybe" }],
    ["setup with a wallet that is not an address", { ...NEW_SETUP, wallet: "aleo1xyz" }],
    ["setup with an upper-case address", { ...NEW_SETUP, wallet: WALLET.toUpperCase() }],
    ["setup with a word for a switch", { ...NEW_SETUP, walletLater: "yes" }],
    ["setup with a member missing", { v: 1, recovery: null, wallet: null, walletLater: false }],
  ])("refuses %s", (label, raw) => {
    const name = label.split(" ")[0] as string;
    expect(readCollection(name, raw)).toEqual({ ok: false, reason: "damaged" });
  });

  it("small helpers answer from what was read", () => {
    expect(hasApplied({ v: 1, entries: [], markers: [b64(32)] }, b64(32))).toBe(true);
    expect(hasApplied({ v: 1, entries: [], markers: [] }, b64(32))).toBe(false);
    expect(hasResponded({ ...EMPTY_OPPORTUNITIES, markers: [b64(32)] }, b64(32))).toBe(true);
    expect(hasResponded(EMPTY_OPPORTUNITIES, b64(32))).toBe(false);
    expect(MAX_RECEIVED_RESPONSES).toBe(MAX_CONVERSATIONS);
    // The README states the poster's worst case as 16,000 response keys tried on one hello.
    expect(MAX_MY_OPPORTUNITIES * MAX_RESPONSE_KEYS).toBe(16_000);
    expect(isHidden({ v: 1, names: ["spam-co" as Name] }, "spam-co" as Name)).toBe(true);
  });
});

describe("the resume's versions", () => {
  const skill = { kind: "skill", fields: { name: "Roofing" } };
  it("reads version 1 as version 2 with no commitment yet, and says it was migrated", () => {
    const read = readCollection("resume", { v: 1, facts: [skill] });
    expect(read).toEqual({ ok: true, value: { kind: "resume", value: { v: 2, facts: [skill], commitment: null } }, migrated: true });
    expect(readCollection("resume", { v: 1, facts: [] })).toMatchObject({ ok: true, value: { value: { v: 2, facts: [], commitment: null } } });
  });

  it.each<[string, unknown]>([
    ["a commitment on an empty resume", { v: 2, facts: [], commitment: { seed: localId(), places: [] } }],
    ["fewer places than facts", { v: 2, facts: [skill, { kind: "skill", fields: { name: "Tile" } }], commitment: { seed: localId(), places: [3] } }],
    ["a place twice", { v: 2, facts: [skill, { kind: "skill", fields: { name: "Tile" } }], commitment: { seed: localId(), places: [3, 3] } }],
    ["a place past the last", { v: 2, facts: [skill], commitment: { seed: localId(), places: [64] } }],
    ["a place that is not whole", { v: 2, facts: [skill], commitment: { seed: localId(), places: [1.5] } }],
    ["a seed reference that is not an id", { v: 2, facts: [skill], commitment: { seed: "seed", places: [1] } }],
    ["an extra part in the commitment", { v: 2, facts: [skill], commitment: { seed: localId(), places: [1], root: "x" } }],
    ["no commitment field", { v: 2, facts: [skill] }],
  ])("refuses %s", (_, raw) => {
    expect(readCollection("resume", raw)).toEqual({ ok: false, reason: "damaged" });
  });
});

describe("limits the writers keep", () => {
  it("a kept resume is one an application can carry: its facts and its total size", () => {
    const fact = { kind: "experience", fields: { role: "r".repeat(120), employer: "e".repeat(120), place: "p".repeat(120), from: "2020-01", to: "", summary: "s".repeat(1_000) } };
    expect(readCollection("resume", { v: 1, facts: [fact] }).ok).toBe(true);
    // 60 facts of about 1,370 bytes each: every fact passes, the whole is far over 12,000 bytes.
    expect(readCollection("resume", { v: 1, facts: Array(60).fill(fact) })).toEqual({ ok: false, reason: "damaged" });
    expect(readCollection("resume", { v: 1, facts: Array(61).fill({ kind: "skill", fields: { name: "x" } }) })).toEqual({ ok: false, reason: "damaged" });
  });

  it("a page holds one to PAGE_MESSAGES messages, each once", () => {
    const id = localId();
    const stored = (n: number) => {
      const m = makeMessage(messageId(50_000 + n), "text", { text: "x" });
      if (!m.ok) throw new Error("message");
      return { message: m.value, mine: true, counter: n, at: n };
    };
    const page = (messages: unknown[]) => readCollection(conversationPageCollection(id, 0), { v: 1, conversationId: id, page: 0, messages });
    expect(page(Array.from({ length: PAGE_MESSAGES }, (_, i) => stored(i))).ok).toBe(true);
    expect(page(Array.from({ length: PAGE_MESSAGES + 1 }, (_, i) => stored(i)))).toEqual({ ok: false, reason: "damaged" });
    expect(page([])).toEqual({ ok: false, reason: "damaged" });
    expect(page([stored(1), stored(1)])).toEqual({ ok: false, reason: "damaged" });
  });
});

describe("names", () => {
  it("routes every name this app uses, and no other", () => {
    const id = localId();
    expect(collectionKind("profile")).toBe("profile");
    expect(collectionKind(conversationCollection(id))).toBe("conversation");
    expect(collectionKind(conversationPageCollection(id, 0))).toBe("conversation_page");
    expect(collectionKind(conversationPageCollection(id, MAX_PAGES - 1))).toBe("conversation_page");
    expect(collectionKind(applicantsCollection(id))).toBe("applicants");
    for (const name of ["", "Profile", "profile ", "conversation.", `conversation.${id}.${MAX_PAGES}`, `conversation.${id}.01`, `conversation.${id.toUpperCase()}`, "applicants.x", "__proto__", "toString"])
      expect(collectionKind(name), name).toBeNull();
    expect(readCollection("letters", {})).toEqual({ ok: false, reason: "unknown_name" });
    expect(readCollection(5 as unknown as string, {})).toEqual({ ok: false, reason: "unknown_name" });
  });

  it("every name fits the vault's pattern for collection names", () => {
    const id = localId();
    for (const name of ["profile", conversationCollection(id), conversationPageCollection(id, MAX_PAGES - 1), applicantsCollection(id)]) expect(name).toMatch(/^[a-z0-9._-]{1,64}$/);
  });

  it("a conversation or a page kept under another's name reads as damaged", async () => {
    const all = await samples();
    const [convName, conv] = Object.entries(all).find(([n]) => collectionKind(n) === "conversation") as [string, unknown];
    const [pageName, page] = Object.entries(all).find(([n]) => collectionKind(n) === "conversation_page") as [string, unknown];
    expect(readCollection(convName, conv).ok).toBe(true);
    expect(readCollection(conversationCollection(localId()), conv)).toEqual({ ok: false, reason: "damaged" });
    expect(readCollection(pageName, page).ok).toBe(true);
    expect(readCollection(pageName.replace(/\.3$/, ".4"), page)).toEqual({ ok: false, reason: "damaged" });
  });

  it("the most collections this app makes fit the vault's limit", () => {
    expect(MAX_TOTAL_PAGES).toBe(333);
    expect(FIXED_COLLECTIONS.length + MAX_CONVERSATIONS + MAX_MY_POSTINGS + MAX_TOTAL_PAGES).toBe(VAULT_COLLECTION_LIMIT);
  });

  it("every fixed collection has a schema and is routed by its name", () => {
    for (const name of FIXED_COLLECTIONS) {
      expect(collectionKind(name), name).toBe(name);
      expect(Object.keys(SCHEMAS), name).toContain(name);
    }
    expect(NEW_SETUP).toEqual({ v: 1, recovery: null, wallet: null, walletLater: false, nameLater: false });
    expect(Object.isFrozen(NEW_SETUP)).toBe(true);
    expect(readCollection("setup", NEW_SETUP)).toEqual({ ok: true, value: { kind: "setup", value: NEW_SETUP }, migrated: false });
  });
});

describe("migrations", () => {
  type V3 = { v: 3; name: string; tags: string[] };
  const parseV3 = (raw: unknown) =>
    isRecord(raw) && raw.v === 3 && typeof raw.name === "string" && Array.isArray(raw.tags) ? ok(raw as V3) : fail("damaged" as const);
  const schema: Schema<V3> = {
    version: 3,
    parse: parseV3,
    migrations: {
      1: (old) => ({ v: 2, name: String(old.title) }),
      2: (old) => ({ ...old, v: 3, tags: [] }),
    },
  };

  it("runs each step in turn, from any older version, and says it did", () => {
    expect(readWith(schema, { v: 1, title: "Roofer" })).toEqual({ ok: true, value: { v: 3, name: "Roofer", tags: [] }, migrated: true });
    expect(readWith(schema, { v: 2, name: "Roofer" })).toEqual({ ok: true, value: { v: 3, name: "Roofer", tags: [] }, migrated: true });
    expect(readWith(schema, { v: 3, name: "Roofer", tags: ["a"] })).toEqual({ ok: true, value: { v: 3, name: "Roofer", tags: ["a"] }, migrated: false });
  });

  it("a step that throws, gives the wrong version or gives something the parser refuses is damage", () => {
    const throwing: Schema<V3> = { ...schema, migrations: { ...schema.migrations, 1: () => { throw new Error("no"); } } };
    expect(readWith(throwing, { v: 1, title: "x" })).toEqual({ ok: false, reason: "damaged" });
    const skipping: Schema<V3> = { ...schema, migrations: { ...schema.migrations, 1: () => ({ v: 3, name: "x", tags: [] }) } };
    expect(readWith(skipping, { v: 1 })).toEqual({ ok: false, reason: "damaged" });
    const notObject: Schema<V3> = { ...schema, migrations: { ...schema.migrations, 2: () => "v3" } };
    expect(readWith(notObject, { v: 2, name: "x" })).toEqual({ ok: false, reason: "damaged" });
    const bad: Schema<V3> = { ...schema, migrations: { ...schema.migrations, 2: (old) => ({ ...old, v: 3 }) } };
    expect(readWith(bad, { v: 2, name: "x" })).toEqual({ ok: false, reason: "damaged" });
  });

  it("an old version with no step left is unknown", () => {
    const dropped: Schema<V3> = { ...schema, migrations: { 2: schema.migrations[2] as never } };
    expect(readWith(dropped, { v: 1, title: "x" })).toEqual({ ok: false, reason: "unknown_version" });
  });

  it("every collection is at its first version, with no steps yet, but the resume (version 2, one step) and jobs (version 2, no step: version 1 was never written on a real build)", () => {
    for (const [name, s] of Object.entries(SCHEMAS)) {
      if (name === "resume" || name === "jobs") continue;
      expect(s.version, name).toBe(1);
      expect(s.migrations, name).toEqual({});
    }
    expect(SCHEMAS.resume.version).toBe(2);
    expect(Object.keys(SCHEMAS.resume.migrations)).toEqual(["1"]);
    expect(SCHEMAS.jobs.version).toBe(2);
    expect(SCHEMAS.jobs.migrations).toEqual({});
    expect(firstVersion(parseV3).version).toBe(1);
  });
});

describe("fact seeds in the keys", () => {
  const seeds = (count: number) => Object.fromEntries(Array.from({ length: count }, () => [localId(), b64(32, 5)]));

  it("holds MAX_FACT_SEEDS seeds, the number the resume service stops at", () => {
    expect(MAX_FACT_SEEDS).toBe(64);
    expect(readCollection("keys", { ...emptyKeys(), factSeeds: seeds(MAX_FACT_SEEDS) }).ok).toBe(true);
  });

  it("calls one more damage", () => {
    expect(readCollection("keys", { ...emptyKeys(), factSeeds: seeds(MAX_FACT_SEEDS + 1) })).toEqual({ ok: false, reason: "damaged" });
  });
});

describe("credentials and vouched", () => {
  const sample = () => json(credentialSamples());
  type Entry = Record<string, unknown>;
  const credentials = (entries: Entry[]) => readCollection("credentials", { v: 1, entries });
  const vouched = (entries: Entry[]) => readCollection("vouched", { v: 1, entries });
  const ask = () => sample().credentials.entries[0] as Entry;
  const kept = () => sample().credentials.entries[1] as Entry;
  const entry = () => sample().vouched.entries[0] as Entry;

  it("take the twelve fixed collections from the pages' room", () => {
    expect(FIXED_COLLECTIONS).toContain("credentials");
    expect(FIXED_COLLECTIONS).toContain("vouched");
    expect(MAX_HELD_CREDENTIALS).toBe(40);
    expect(MAX_VOUCHED).toBe(500);
  });

  it("a worker keeps 40 credentials and asks together, and no more", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...ask(), ref: localId(), request: messageId(), secret: b64(32, 100 + i) }));
    const forty = credentials(many(40));
    expect(forty.ok).toBe(true);
    if (forty.ok && forty.value.kind === "credentials") expect(canAskForCredential(forty.value.value)).toBe(false);
    const less = credentials(many(39));
    if (less.ok && less.value.kind === "credentials") expect(canAskForCredential(less.value.value)).toBe(true);
    expect(credentials(many(41))).toEqual({ ok: false, reason: "damaged" });
  });

  it("refuses an ask to oneself, a short secret, a kept id the opening does not lead to, and a credential kept twice", () => {
    expect(credentials([{ ...ask(), issuer: WALLET }]).ok).toBe(false);
    expect(credentials([{ ...ask(), secret: b64(31) }]).ok).toBe(false);
    expect(credentials([{ ...kept(), id: "5" }]).ok).toBe(false);
    expect(credentials([kept(), { ...kept(), ref: localId() }]).ok).toBe(false);
    expect(credentials([{ ...kept(), opening: { ...(kept().opening as Entry), seed: b64(32, 1) } }]).ok).toBe(false);
  });

  it("refuses states the flow never makes: two entries for one request, and one secret behind two asks", () => {
    const [a, k] = [ask(), kept()];
    expect(credentials([a, k]).ok).toBe(true);
    // A second ask is a second message with a secret of its own.
    expect(credentials([a, { ...a, ref: localId(), request: messageId(), secret: b64(32, 24) }]).ok).toBe(true);
    expect(credentials([a, { ...a, ref: localId(), secret: b64(32, 24) }])).toEqual({ ok: false, reason: "damaged" });
    expect(credentials([a, { ...a, ref: localId(), request: messageId() }])).toEqual({ ok: false, reason: "damaged" });
    // An ask leaves the list when its credential is kept.
    expect(credentials([{ ...a, request: k.request }, k])).toEqual({ ok: false, reason: "damaged" });
  });

  it("refuses a kept opening whose issuer is its own subject", () => {
    expect(credentials([{ ...kept(), opening: { ...(kept().opening as Entry), subject: BUSINESS } }]).ok).toBe(false);
  });

  it("a business keeps 500 entries, and the app refuses a vouch past them", () => {
    const one = vouched([entry()]);
    expect(one.ok).toBe(true);
    if (one.ok && one.value.kind === "vouched") {
      const list = one.value.value;
      expect(canVouch(list)).toBe(true);
      expect(canVouch({ v: 1, entries: Array.from({ length: MAX_VOUCHED }, () => list.entries[0] as never) })).toBe(false);
    }
  });

  it("the seed goes when, and only when, the worker kept the opening", () => {
    expect(vouched([{ ...entry(), seed: null }]).ok).toBe(false);
    expect(vouched([{ ...entry(), stage: "kept" }]).ok).toBe(false);
    expect(vouched([{ ...entry(), stage: "kept", seed: null }]).ok).toBe(true);
  });

  it("refuses an entry whose root, id or seed does not fit its records", () => {
    expect(vouched([{ ...entry(), seed: b64(32, 1) }]).ok).toBe(false);
    expect(vouched([{ ...entry(), id: "7" }]).ok).toBe(false);
    expect(vouched([{ ...entry(), holder: b64(32, 1) }]).ok).toBe(false);
    expect(vouched([{ ...entry(), lock: b64(32, 1) }]).ok).toBe(false);
    expect(vouched([{ ...entry(), lock: b64(31) }]).ok).toBe(false);
    expect(vouched([{ ...entry(), facts: (entry().facts as string[]).slice(1) }]).ok).toBe(false);
    expect(vouched([{ ...entry(), subject: BUSINESS }]).ok).toBe(false);
    expect(vouched([entry(), { ...entry(), ref: localId() }]).ok).toBe(false);
  });

  it("refuses an entry whose holder commitment names another account than its subject, even with the id that commitment leads to", () => {
    // What an ask made for another account would have led to before the lock: a commitment for
    // OTHER under an entry whose subject is the account in the conversation.
    const e = entry();
    const lock = fromBase64Url(e.lock as string) as Uint8Array;
    const others = holderFromLock(`aleo1${"q".repeat(57)}z`, lock);
    if (!others.ok) throw new Error("holder");
    const id = credentialId(BUSINESS, others.value, fromBase64Url(e.root as string) as Uint8Array);
    if (!id.ok) throw new Error("id");
    expect(vouched([{ ...e, holder: toBase64Url(others.value), id: id.value.toString() }])).toEqual({ ok: false, reason: "damaged" });
    expect(vouched([e]).ok).toBe(true);
  });

  const listOf = (e: Entry) => {
    const read = vouched([e]);
    if (!read.ok || read.value.kind !== "vouched") throw new Error("vouched");
    return read.value.value;
  };

  it("credential_kept for this id removes the seed and nothing else; one for another id or from another account changes nothing", () => {
    const list = listOf(entry());
    const e = list.entries[0] as (typeof list.entries)[number];
    const after = vouchedAfterKept(list, WALLET, e.id);
    expect(after.entries[0]).toEqual({ ...e, seed: null, stage: "kept" });
    expect(vouched(json(after.entries) as never).ok).toBe(true);
    expect(vouchedAfterKept(list, WALLET, "12345")).toEqual(list);
    expect(vouchedAfterKept(list, BUSINESS, e.id)).toEqual(list);
    // A second credential_kept changes nothing more.
    expect(vouchedAfterKept(after, WALLET, e.id)).toEqual(after);
  });

  it("credential_kept for an entry not seen on chain (saved) changes nothing: the seed stays and the entry is not marked kept", () => {
    const list = listOf({ ...entry(), stage: "saved" });
    const e = list.entries[0] as (typeof list.entries)[number];
    const after = vouchedAfterKept(list, WALLET, e.id);
    expect(after).toEqual(list);
    expect(after.entries[0]?.seed).toBe(e.seed);
    expect(after.entries[0]?.stage).toBe("saved");
  });

  it("credential_kept for an entry at issued (a device restored from a file saved before the delivery) removes the seed", () => {
    const list = listOf({ ...entry(), stage: "issued" });
    const e = list.entries[0] as (typeof list.entries)[number];
    const after = vouchedAfterKept(list, WALLET, e.id);
    expect(after.entries[0]).toEqual({ ...e, seed: null, stage: "kept" });
    expect(vouched(json(after.entries) as never).ok).toBe(true);
    // Only from the entry's subject, and only for its id.
    expect(vouchedAfterKept(list, BUSINESS, e.id)).toEqual(list);
    expect(vouchedAfterKept(list, WALLET, "12345")).toEqual(list);
  });
});
