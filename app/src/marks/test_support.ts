// For the tests only: a fake marks program and names program behind a scripted explorer, so chain's
// own readers (`readMark`, `readMarker`, `readOwnerOf`, `readNameInfo`, `readReservedFor`) read
// what the fake holds, and a marks port that asks wallet's fake Shield before the fake applies
// `accept_mark` the way kalux_marks_v1 does (programs/kalux_marks_v1/src/main.leo): the signer's
// own name, held as a business's; a mark under it for the signer; the checks, domain length, domain
// and evidence given equal to the mark's; not accepted, not ended, not expired. Nothing shipped
// imports this file.

import {
  type ChainContext,
  type ChainMark,
  type FetchLike,
  KIND_BUSINESS,
  KIND_PERSON,
  MARKER_TRUSTED,
  MARKS_PROGRAM,
  type MarksCall,
  NAMES_PROGRAM,
  type NamesCall,
  NETWORKS,
  type ProgramTable,
  acceptMarkInputs,
  addMarkerInputs,
  buildProgramTable,
  createExplorer,
  dropMarkInputs,
  nameMappingKey,
  packMarkDomain,
  reserveForInputs,
  retireMarkerInputs,
} from "@kalux/chain";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import { type FakeShield, createFakeShield } from "@kalux/wallet";
import { markValueText } from "../components/marks/sample_marks";
import type { MarksPort, SendOutcome, SendStage } from "./port";
import type { MarkerPort } from "./marker_port";
import { ADMIN_ACCOUNT } from "./marker_role";

/** A testnet table with the names and marks programs present. Made-up pins: nothing here is ever signed. */
export const MARKS_LIVE: ProgramTable = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "1".repeat(64) },
  [MARKS_PROGRAM]: { edition: 0, sha256: "4".repeat(64) },
});

const idOf = (program: typeof NAMES_PROGRAM | typeof MARKS_PROGRAM): string => {
  const e = MARKS_LIVE[program];
  if (!e.present) throw new Error("absent");
  return e.id;
};

/** The function names, as chain's own builders name them (K-09: never written out here). */
export const ACCEPT_FN = ((): string => {
  const c = acceptMarkInputs({ holder: "", by: "", checks: 8, domainLength: 0, domainFields: Array<bigint>(9).fill(0n), evidence: 1n, markedAt: 0, expiresAt: 1, acceptedAt: 0, endedAt: 0, endedBy: null });
  if (!c.ok) throw new Error("chain refused a sample call");
  return c.value.function;
})();
export const DROP_FN = dropMarkInputs().function;
const fnOf = (c: { ok: true; value: { function: string } } | { ok: false }): string => {
  if (!c.ok) throw new Error("chain refused a sample call");
  return c.value.function;
};
const SAMPLE_ACCOUNT = "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px";
export const ADD_MARKER_FN = fnOf(addMarkerInputs(SAMPLE_ACCOUNT));
export const RETIRE_MARKER_FN = fnOf(retireMarkerInputs(SAMPLE_ACCOUNT, 1));
export const RESERVE_FOR_FN = fnOf(reserveForInputs("paypal", SAMPLE_ACCOUNT));

export const DAY = 28_800;

/**
 * A vault session's transactions over a plain map, for logic tests that need no key derivation.
 * Values go through JSON, as the vault's sealed collections do; a transaction that throws writes
 * nothing. The tests of a lock, a reopen and an account file use the real vault.
 */
export function memorySession(): Pick<VaultSession, "transaction"> & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async transaction<T>(work: (tx: VaultTransaction) => T | Promise<T>): Promise<T> {
      const staged = new Map<string, string | null>();
      const tx = {
        read: async (name: string) => {
          const v = staged.has(name) ? staged.get(name) : data.get(name);
          return v === undefined || v === null ? undefined : JSON.parse(v);
        },
        write: (name: string, value: unknown) => void staged.set(name, JSON.stringify(value)),
        remove: (name: string) => void staged.set(name, null),
        list: () => [...new Set([...data.keys(), ...staged.keys()])].filter((n) => (staged.has(n) ? staged.get(n) !== null : true)),
      } as unknown as VaultTransaction;
      const value = await work(tx);
      for (const [k, v] of staged) if (v === null) data.delete(k); else data.set(k, v);
      return value;
    },
  };
}

export type FakeMarks = {
  readonly chain: ChainContext;
  /** The account's vault, as acceptMark keeps an accept that may still land in it. */
  readonly session: ReturnType<typeof memorySession>;
  readonly asked: string[];
  height: number;
  /** While true every read of the marks mapping fails. */
  broken: boolean;
  /** Every read fails, not only the marks mapping's. */
  down: boolean;
  readonly calls: { readonly by: string; readonly call: MarksCall }[];
  register(name: string, address: string, kind: "business" | "person"): void;
  keepFor(name: string, address: string): void;
  addMarker(account: string, voidFrom?: number): void;
  /** Writes a mark as `mark` would: a domain mark made `ago` days before the height, lasting `days`. */
  mark(name: string, m: { holder: string; by: string; checks: number; domain: string | null; evidence?: bigint; ago?: number; days?: number }): ChainMark;
  /** Sets a stored mark's members directly (a marker writing it again, or a hand-made value). */
  set(name: string, change: Partial<ChainMark>): void;
  get(name: string): ChainMark | undefined;
  port(address: string, before?: () => void | Promise<void>): MarksPort & { readonly shield: FakeShield };
  failNext(address: string, outcome: SendOutcome): void;
  /** The next call from `address` through `writer` runs on chain, but the page is told `outcome` (a mark that landed while the page stopped waiting). */
  landButSay(address: string, outcome: SendOutcome): void;
  /** The names program keeps the name reserved for nobody (`reserve`). */
  reserve(name: string): void;
  /** The name was released at `height` (a release hold runs 365 days from it). */
  release(name: string, height: number): void;
  /** `account_kind[account]`, as a first registration fixes it. */
  setKind(address: string, kind: "business" | "person"): void;
  /** The marker's and the admin's port (marker_port.ts): marks calls and `reserve_for`, asked of the fake Shield, then run as the programs would. */
  writer(address: string, before?: () => void | Promise<void>): MarkerPort & { readonly shield: FakeShield; readonly admin: boolean[] };
  /** `reserved_for[key]`, as the fake holds it. */
  keptFor(name: string): string | undefined;
  /** Whether the name is reserved for nobody. */
  isReserved(name: string): boolean;
  marker(account: string): number | undefined;
};

export function fakeMarks(): FakeMarks {
  const names = new Map<string, { address: string; kind: "business" | "person" }>();
  const keptFor = new Map<string, string>();
  const markers = new Map<string, number>();
  const marks = new Map<string, ChainMark>();
  const reservedPlain = new Set<string>();
  const released = new Map<string, number>();
  const kinds = new Map<string, "business" | "person">();
  const failures = new Map<string, SendOutcome[]>();
  const landings = new Map<string, SendOutcome[]>();
  const calls: { by: string; call: MarksCall }[] = [];
  const marksPath = `program/${idOf(MARKS_PROGRAM)}/mapping/`;
  const namesPath = `program/${idOf(NAMES_PROGRAM)}/mapping/`;
  const keyOf = (name: string): string => {
    const k = nameMappingKey(name);
    if (!k.ok) throw new Error(name);
    return k.value;
  };
  const nameAt = (key: string): string | undefined =>
    [...new Set([...names.keys(), ...marks.keys(), ...keptFor.keys(), ...reservedPlain, ...released.keys()])].find((n) => keyOf(n) === key);

  function answer(path: string): unknown {
    if (path === "block/height/latest") return fake.height;
    if (path.startsWith(marksPath)) {
      const [mapping, key] = path.slice(marksPath.length).split("/") as [string, string];
      if (mapping === "markers") {
        const v = markers.get(key);
        return v === undefined ? null : `{\n  added_at: 100u32,\n  void_from: ${v}u32\n}`;
      }
      const n = nameAt(key);
      const m = n === undefined ? undefined : marks.get(n);
      return m === undefined ? null : markValueText(m);
    }
    if (path.startsWith(namesPath)) {
      const [mapping, key] = path.slice(namesPath.length).split("/") as [string, string];
      if (mapping === "account_kind") {
        const k = kinds.get(key) ?? [...names.values()].find((h) => h.address === key)?.kind;
        return k === undefined ? null : `${k === "business" ? KIND_BUSINESS : KIND_PERSON}u8`;
      }
      const n = nameAt(key);
      if (n === undefined) return null;
      const held = names.get(n);
      if (mapping === "owner_of") return held?.address ?? null;
      if (mapping === "info")
        return held ? `{\n  kind: ${held.kind === "business" ? KIND_BUSINESS : KIND_PERSON}u8,\n  field_of_work: ${held.kind === "business" ? 1 : 0}u8,\n  registered_at: 100u32\n}` : null;
      if (mapping === "reserved_for") return keptFor.get(n) ?? null;
      if (mapping === "reserved") return reservedPlain.has(n) ? "true" : null;
      if (mapping === "released") {
        const h = released.get(n);
        return h === undefined ? null : `{\n  by: ${ADMIN_ACCOUNT},\n  height: ${h}u32\n}`;
      }
      return null;
    }
    return null;
  }

  const base = `${NETWORKS.testnet.explorerBase}/`;
  const asked: string[] = [];
  const fetch: FetchLike = async (url) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url).replace(/^testnet\//, "");
    asked.push(path);
    if (fake.down) return new Response("unavailable", { status: 503 });
    if (fake.broken && path.startsWith(`${marksPath}marks/`)) return new Response("unavailable", { status: 503 });
    return new Response(JSON.stringify(answer(path) ?? null), { status: 200, headers: { "content-type": "application/json" } });
  };
  const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { mapping: 0, height: 0 } });

  /** Runs a call as the program would; why it was refused, or null when it landed. */
  function run(caller: string, call: MarksCall): string | null {
    const held = [...names.entries()].find(([, h]) => h.address === caller);
    if (call.function === ACCEPT_FN) {
      if (!held) return "no_name";
      if (held[1].kind !== "business") return "not_a_business";
      const current = marks.get(held[0]);
      if (!current) return "no_mark";
      if (current.holder !== caller) return "not_the_holder";
      if (current.acceptedAt !== 0) return "accepted";
      if (current.endedBy !== null) return "ended";
      if (fake.height >= current.expiresAt) return "expired";
      const expected = acceptMarkInputs(current);
      if (!expected.ok) return "not_acceptable";
      if (expected.value.inputs.join("|") !== call.inputs.join("|")) return "other_mark";
      marks.set(held[0], { ...current, acceptedAt: fake.height });
      return null;
    }
    return runMarker(caller, call);
  }

  const MAX = MARKER_TRUSTED;
  const trusted = (a: string) => markers.get(a) === MAX;
  const num = (literal: string | undefined): bigint => BigInt(String(literal).replace(/[a-z][a-z0-9]*$/, ""));
  const nameOfKey = (literal: string | undefined): string | undefined => nameAt(`${num(literal)}field`);

  /** The marks program's marker and admin functions, and the names program's `reserve_for`, as kalux_marks_v1 and kalux_names_v1 run them. */
  function runMarker(caller: string, call: MarksCall | NamesCall): string | null {
    const fn = call.function as string;
    const i = call.inputs;
    if (call.program === NAMES_PROGRAM) {
      if (fn !== RESERVE_FOR_FN) return "function";
      if (caller !== ADMIN_ACCOUNT) return "not_admin";
      const n = nameOfKey(i[0]);
      if (n === undefined) return "unknown_key";
      if (names.has(n)) return "held";
      const r = released.get(n);
      if (r !== undefined && fake.height - r < 365 * DAY) return "in_hold";
      reservedPlain.delete(n);
      keptFor.set(n, i[1] as string);
      return null;
    }
    if (fn === ADD_MARKER_FN) {
      if (caller !== ADMIN_ACCOUNT) return "not_admin";
      if (markers.has(i[0] as string)) return "added";
      markers.set(i[0] as string, MAX);
      return null;
    }
    if (fn === RETIRE_MARKER_FN) {
      if (caller !== ADMIN_ACCOUNT) return "not_admin";
      const now = markers.get(i[0] as string);
      const v = Number(num(i[1]));
      if (now === undefined) return "never_added";
      if (v >= now || v > fake.height) return "void_from";
      markers.set(i[0] as string, v);
      return null;
    }
    if (fn === "mark") {
      if (!trusted(caller)) return "not_marker";
      const account = i[1] as string;
      if (account === caller) return "own";
      const n = nameOfKey(i[0]);
      if (n === undefined) return "unknown_key";
      const held = names.get(n);
      if (held ? held.address !== account || held.kind !== "business" : keptFor.get(n) !== account) return "not_held";
      if ((kinds.get(account) ?? [...names.values()].find((h) => h.address === account)?.kind) === "person") return "person";
      const m = marks.get(n);
      if (m && m.endedBy === null && fake.height < m.expiresAt && m.by !== caller && trusted(m.by) && caller !== ADMIN_ACCOUNT) return "standing";
      const days = Number(num(i[6]));
      const fields = String(i[4]).replace(/^\[|\]$/g, "").split(",").map((f) => num(f.trim()));
      marks.set(n, {
        holder: account,
        by: caller,
        checks: Number(num(i[2])),
        domainLength: Number(num(i[3])),
        domainFields: fields,
        evidence: num(i[5]),
        markedAt: fake.height,
        expiresAt: fake.height + days * DAY,
        acceptedAt: 0,
        endedAt: 0,
        endedBy: null,
      });
      return null;
    }
    if (fn === "unmark") {
      if (!trusted(caller)) return "not_marker";
      const n = nameOfKey(i[0]);
      const m = n === undefined ? undefined : marks.get(n);
      if (n === undefined || !m) return "no_mark";
      if (m.endedBy !== null) {
        const v = markers.get(m.endedBy);
        if (m.endedBy === m.holder || v === undefined || v > m.endedAt) return "ended";
      }
      if (m.by !== caller && trusted(m.by) && caller !== ADMIN_ACCOUNT) return "other_marker";
      marks.set(n, { ...m, endedAt: fake.height, endedBy: caller });
      return null;
    }
    return "function";
  }

  const fake: FakeMarks = {
    chain: { explorer, table: MARKS_LIVE },
    session: memorySession(),
    asked,
    height: 6_000_000,
    broken: false,
    down: false,
    calls,
    register(name, address, kind) {
      names.set(name, { address, kind });
    },
    keepFor(name, address) {
      keptFor.set(name, address);
    },
    addMarker(account, voidFrom = MARKER_TRUSTED) {
      markers.set(account, voidFrom);
    },
    mark(name, m) {
      const d = packMarkDomain(m.domain);
      if (!d.ok) throw new Error("domain");
      const marked = fake.height - (m.ago ?? 1) * DAY;
      const value: ChainMark = {
        holder: m.holder,
        by: m.by,
        checks: m.checks,
        domainLength: d.value.length,
        domainFields: d.value.fields,
        evidence: m.evidence ?? 7_000_001n,
        markedAt: marked,
        expiresAt: marked + (m.days ?? 365) * DAY,
        acceptedAt: 0,
        endedAt: 0,
        endedBy: null,
      };
      marks.set(name, value);
      return value;
    },
    set(name, change) {
      const now = marks.get(name);
      if (!now) throw new Error(`no mark for ${name}`);
      marks.set(name, { ...now, ...change });
    },
    get: (name) => marks.get(name),
    port(address, before) {
      const shield = createFakeShield({ address, connect: ["approve"], execute: [{ value: { transactionId: "at1fake" } }] });
      const connected = shield.connect("testnet" as never, "NoDecrypt" as never, [idOf(MARKS_PROGRAM)]);
      return {
        shield,
        async send(call: MarksCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome> {
          onStage?.("checking");
          await before?.();
          onStage?.("asking");
          await connected;
          await shield.executeTransaction({ program: idOf(MARKS_PROGRAM), function: call.function, inputs: [...call.inputs], privateFee: false });
          calls.push({ by: address, call });
          const failure = failures.get(address)?.shift();
          if (failure) return failure;
          const refused = run(address, call);
          if (refused !== null) return { kind: "not_sent", problem: "rejected", detail: `rejected_${refused}` };
          onStage?.("sent");
          return { kind: "on_chain" };
        },
      };
    },
    reserve(name) {
      reservedPlain.add(name);
    },
    release(name, height) {
      released.set(name, height);
    },
    setKind(address, kind) {
      kinds.set(address, kind);
    },
    keptFor: (name) => keptFor.get(name),
    isReserved: (name) => reservedPlain.has(name),
    marker: (account) => markers.get(account),
    writer(address, before) {
      const shield = createFakeShield({ address, connect: ["approve"], execute: Array.from({ length: 20 }, () => ({ value: { transactionId: "at1fake" } })) });
      const connected = shield.connect("testnet" as never, "NoDecrypt" as never, [idOf(MARKS_PROGRAM), idOf(NAMES_PROGRAM)]);
      const admin: boolean[] = [];
      return {
        shield,
        admin,
        async send(call, options) {
          options.onStage?.("checking");
          await before?.();
          await connected;
          const program = call.program === NAMES_PROGRAM ? idOf(NAMES_PROGRAM) : idOf(MARKS_PROGRAM);
          await shield.executeTransaction({ program, function: call.function, inputs: [...call.inputs], privateFee: false });
          calls.push({ by: address, call: call as MarksCall });
          admin.push(options.admin);
          const failure = failures.get(address)?.shift();
          if (failure) return failure;
          const said = landings.get(address)?.shift();
          const refused = runMarker(address, call);
          if (said) return said;
          if (refused !== null) return { kind: "not_sent", problem: "rejected", detail: `rejected_${refused}` };
          return { kind: "on_chain" };
        },
      };
    },
    failNext(address, outcome) {
      const list = failures.get(address) ?? [];
      list.push(outcome);
      failures.set(address, list);
    },
    landButSay(address, outcome) {
      const list = landings.get(address) ?? [];
      list.push(outcome);
      landings.set(address, list);
    },
  };
  return fake;
}
