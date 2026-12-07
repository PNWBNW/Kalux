// For the tests only: a fake credentials program and names program behind a scripted explorer, so
// chain's own readers (`readCredential`, `readOwnerOf`, `readNameInfo`, and for the reader's check
// `readRelease`, `readReserved`, `readReservedFor` and `readAccountKind`) read what the fake holds,
// and a credentials port that asks wallet's fake Shield before the fake applies the call the way
// kalux_credentials_v1 does (programs/README.md): `issue(id)` refuses an id of 0, a signer holding
// no business name, and an id the signer already used; `revoke(id, why)` refuses a reason other
// than 2 or 3, an id the signer never issued, and one no longer active. Nothing shipped imports
// this file.

import {
  CREDENTIALS_PROGRAM,
  type ChainContext,
  type CredentialsCall,
  type FetchLike,
  KIND_BUSINESS,
  KIND_PERSON,
  LETTERS_PROGRAM,
  NAMES_PROGRAM,
  NETWORKS,
  type ProgramTable,
  buildProgramTable,
  createExplorer,
  credentialKeyText,
  issueCredentialInputs,
  nameKey,
  nameMappingKey,
  revokeCredentialInputs,
} from "@kalux/chain";
import type { AccountKind } from "@kalux/core";
import { type FakeShield, createFakeShield } from "@kalux/wallet";
import type { CredentialsPort, SendOutcome, SendStage } from "./port";

/** A testnet table with the names, letters and credentials programs present. Made-up pins: nothing here is ever signed. */
export const CREDENTIALS_LIVE: ProgramTable = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "1".repeat(64) },
  [LETTERS_PROGRAM]: { edition: 0, sha256: "2".repeat(64) },
  [CREDENTIALS_PROGRAM]: { edition: 0, sha256: "3".repeat(64) },
});

const idOf = (program: typeof NAMES_PROGRAM | typeof CREDENTIALS_PROGRAM): string => {
  const e = CREDENTIALS_LIVE[program];
  if (!e.present) throw new Error("absent");
  return e.id;
};

/** The two function names, as chain's own builders name them (K-09: never written out here). */
const fn = (c: { ok: true; value: CredentialsCall } | { ok: false }): string => {
  if (!c.ok) throw new Error("chain refused a sample call");
  return c.value.function;
};
export const ISSUE_FN = fn(issueCredentialInputs(1n));
export const REVOKE_FN = fn(revokeCredentialInputs(1n, "withdrawn"));

type Entry = { issuerKey: bigint; status: number; issuedAt: number; changedAt: number };

export type FakeCredentials = {
  readonly chain: ChainContext;
  /** Every explorer path read, in order. */
  readonly asked: readonly string[];
  height: number;
  /** While true the credentials mapping answers nothing, as before a transaction is in a block. */
  hidden: boolean;
  /** While true every read of the credentials mapping fails, as when the explorer cannot be reached. */
  broken: boolean;
  /** Every call that reached the fake, with its caller, whether it landed or not. */
  readonly calls: { readonly by: string; readonly call: CredentialsCall; readonly fee: boolean }[];
  /** Registers a name as the names program holds it. */
  register(name: string, address: string, kind: AccountKind): void;
  /** Takes a name from whoever holds it, and records the release as the program's `released` does. */
  release(name: string): void;
  /** Sets `reserved[key]` for a name, as the admin's `reserve` does. */
  reserve(name: string): void;
  /** Sets `reserved_for[key]` for a name, as the admin's `reserve_for` does. */
  reserveFor(name: string, address: string): void;
  /** Writes an entry as if `issuer` had issued `id` under the key of `name` (for the reader's tests). */
  put(issuer: string, id: bigint, name: string, entry?: Partial<Omit<Entry, "issuerKey">>): void;
  /** The port for the account at `address`: wallet's fake Shield is asked first, then the call is applied. */
  port(address: string, before?: () => Promise<void>): CredentialsPort & { readonly shield: FakeShield };
  /** The next sends by `address` end this way. A "maybe" can still land: pass `{ outcome, lands: true }`. */
  failNext(address: string, ...outcomes: (SendOutcome | { outcome: SendOutcome; lands: true })[]): void;
  entry(issuer: string, id: bigint): Entry | undefined;
};

const norm = (key: string) => key.replace(/\s+/g, "");
const fieldOf = (input: string): bigint => BigInt(input.replace(/field$/, ""));
const u8Of = (input: string): number => Number(input.replace(/u8$/, ""));

export function fakeCredentials(): FakeCredentials {
  const names = new Map<string, { address: string; kind: AccountKind; key: bigint }>();
  const kinds = new Map<string, AccountKind>(); // account_kind: fixed at the first registration, kept after a release
  const released = new Map<string, { by: string; height: number }>();
  const reserved = new Set<string>();
  const reservedFor = new Map<string, string>();
  const entries = new Map<string, Entry>(); // `${issuer}/${id}`
  const failures = new Map<string, { outcome: SendOutcome; lands: boolean }[]>();
  const calls: FakeCredentials["calls"][number][] = [];
  const creds = `program/${idOf(CREDENTIALS_PROGRAM)}/mapping/credentials/`;
  const namesPath = `program/${idOf(NAMES_PROGRAM)}/mapping/`;

  function answer(path: string): unknown {
    if (path === "block/height/latest") return fake.height;
    if (path.startsWith(creds)) {
      if (fake.hidden) return null;
      const key = norm(path.slice(creds.length));
      for (const [k, e] of entries) {
        const [issuer, id] = k.split("/");
        if (norm(credentialKeyText(issuer as string, BigInt(id as string)) ?? "") === key)
          return `{\n  issuer_key: ${e.issuerKey}field,\n  status: ${e.status}u8,\n  issued_at: ${e.issuedAt}u32,\n  changed_at: ${e.changedAt}u32\n}`;
      }
      return null;
    }
    if (path.startsWith(namesPath)) {
      const [mapping, ...rest] = path.slice(namesPath.length).split("/");
      const key = rest.join("/");
      if (mapping === "account_kind") {
        const kind = kinds.get(key);
        return kind === undefined ? null : `${kind === "business" ? KIND_BUSINESS : KIND_PERSON}u8`;
      }
      const named = (list: Iterable<string>) => [...list].find((n) => {
        const k = nameMappingKey(n);
        return k.ok && k.value === key;
      });
      if (mapping === "released") {
        const n = named(released.keys());
        const r = n === undefined ? undefined : released.get(n);
        return r ? `{\n  by: ${r.by},\n  height: ${r.height}u32\n}` : null;
      }
      if (mapping === "reserved") return named(reserved) === undefined ? null : "true";
      if (mapping === "reserved_for") {
        const n = named(reservedFor.keys());
        return n === undefined ? null : reservedFor.get(n);
      }
      for (const [n, held] of names) {
        const k = nameMappingKey(n);
        if (k.ok && k.value === key) {
          if (mapping === "owner_of") return held.address;
          if (mapping === "info") return `{\n  kind: ${held.kind === "business" ? KIND_BUSINESS : KIND_PERSON}u8,\n  field_of_work: ${held.kind === "business" ? 1 : 0}u8,\n  registered_at: 100u32\n}`;
        }
        if (`${held.key}field` === key && mapping === "owner_of") return held.address;
      }
      return null;
    }
    return null;
  }

  const base = `${NETWORKS.testnet.explorerBase}/`;
  /** Every path asked, in order. */
  const asked: string[] = [];
  const fetch: FetchLike = async (url) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url).replace(/^testnet\//, "");
    asked.push(path);
    if (fake.broken && path.startsWith(creds)) return new Response("unavailable", { status: 503 });
    return new Response(JSON.stringify(answer(path) ?? null), { status: 200, headers: { "content-type": "application/json" } });
  };
  const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { mapping: 0, height: 0 } });

  /** Runs a call as the program would; why it was refused, or null when it landed. */
  function run(caller: string, call: CredentialsCall): string | null {
    if (call.function === ISSUE_FN) {
      const id = fieldOf(call.inputs[0] as string);
      if (id === 0n) return "zero";
      const held = [...names.values()].find((n) => n.address === caller);
      if (!held || held.kind !== "business") return "no_business_name";
      if (entries.has(`${caller}/${id}`)) return "exists";
      entries.set(`${caller}/${id}`, { issuerKey: held.key, status: 1, issuedAt: fake.height, changedAt: fake.height });
      return null;
    }
    if (call.function === REVOKE_FN) {
      const id = fieldOf(call.inputs[0] as string);
      const why = u8Of(call.inputs[1] as string);
      if (why !== 2 && why !== 3) return "bad_why";
      const e = entries.get(`${caller}/${id}`);
      if (!e) return "missing";
      if (e.status !== 1) return "not_active";
      e.status = why;
      e.changedAt = fake.height;
      return null;
    }
    return "function";
  }

  const fake: FakeCredentials = {
    chain: { explorer, table: CREDENTIALS_LIVE },
    asked,
    height: 6_000_000,
    hidden: false,
    broken: false,
    calls,
    register(name, address, kind) {
      const key = nameKey(name);
      if (!key.ok) throw new Error(name);
      names.set(name, { address, kind, key: key.value });
      if (!kinds.has(address)) kinds.set(address, kind);
    },
    release(name) {
      const held = names.get(name);
      if (held) released.set(name, { by: held.address, height: fake.height });
      names.delete(name);
    },
    reserve(name) {
      reserved.add(name);
    },
    reserveFor(name, address) {
      reservedFor.set(name, address);
    },
    put(issuer, id, name, entry = {}) {
      const key = nameKey(name);
      if (!key.ok) throw new Error(name);
      const issuedAt = entry.issuedAt ?? fake.height;
      entries.set(`${issuer}/${id}`, { issuerKey: key.value, status: entry.status ?? 1, issuedAt, changedAt: entry.changedAt ?? issuedAt });
    },
    port(address, before) {
      const shield = createFakeShield({ address, connect: ["approve"], execute: [{ value: { transactionId: "at1fake" } }] });
      const connected = shield.connect("testnet" as never, "NoDecrypt" as never, [idOf(CREDENTIALS_PROGRAM)]);
      return {
        shield,
        async send(call: CredentialsCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome> {
          onStage?.("checking");
          await before?.();
          onStage?.("asking");
          await connected;
          await shield.executeTransaction({ program: idOf(CREDENTIALS_PROGRAM), function: call.function, inputs: [...call.inputs], privateFee: false });
          calls.push({ by: address, call, fee: true });
          const failure = failures.get(address)?.shift();
          if (failure) {
            if (failure.lands) run(address, call);
            return failure.outcome;
          }
          const refused = run(address, call);
          if (refused !== null) return { kind: "not_sent", problem: "rejected", detail: `rejected_${refused}` };
          onStage?.("sent");
          return { kind: "on_chain" };
        },
      };
    },
    failNext(address, ...outcomes) {
      const list = failures.get(address) ?? [];
      for (const o of outcomes) list.push("lands" in o ? { outcome: o.outcome, lands: true } : { outcome: o, lands: false });
      failures.set(address, list);
    },
    entry: (issuer, id) => entries.get(`${issuer}/${id}`),
  };
  return fake;
}
