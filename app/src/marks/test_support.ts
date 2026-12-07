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
  NETWORKS,
  type ProgramTable,
  acceptMarkInputs,
  buildProgramTable,
  createExplorer,
  dropMarkInputs,
  nameMappingKey,
  packMarkDomain,
} from "@kalux/chain";
import type { VaultSession, VaultTransaction } from "@kalux/vault";
import { type FakeShield, createFakeShield } from "@kalux/wallet";
import { markValueText } from "../components/marks/sample_marks";
import type { MarksPort, SendOutcome, SendStage } from "./port";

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
};

export function fakeMarks(): FakeMarks {
  const names = new Map<string, { address: string; kind: "business" | "person" }>();
  const keptFor = new Map<string, string>();
  const markers = new Map<string, number>();
  const marks = new Map<string, ChainMark>();
  const failures = new Map<string, SendOutcome[]>();
  const calls: { by: string; call: MarksCall }[] = [];
  const marksPath = `program/${idOf(MARKS_PROGRAM)}/mapping/`;
  const namesPath = `program/${idOf(NAMES_PROGRAM)}/mapping/`;
  const keyOf = (name: string): string => {
    const k = nameMappingKey(name);
    if (!k.ok) throw new Error(name);
    return k.value;
  };
  const nameAt = (key: string): string | undefined => [...new Set([...names.keys(), ...marks.keys(), ...keptFor.keys()])].find((n) => keyOf(n) === key);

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
      const n = nameAt(key);
      if (n === undefined) return null;
      const held = names.get(n);
      if (mapping === "owner_of") return held?.address ?? null;
      if (mapping === "info")
        return held ? `{\n  kind: ${held.kind === "business" ? KIND_BUSINESS : KIND_PERSON}u8,\n  field_of_work: ${held.kind === "business" ? 1 : 0}u8,\n  registered_at: 100u32\n}` : null;
      if (mapping === "reserved_for") return keptFor.get(n) ?? null;
      return null;
    }
    return null;
  }

  const base = `${NETWORKS.testnet.explorerBase}/`;
  const asked: string[] = [];
  const fetch: FetchLike = async (url) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url).replace(/^testnet\//, "");
    asked.push(path);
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
    return "function";
  }

  const fake: FakeMarks = {
    chain: { explorer, table: MARKS_LIVE },
    session: memorySession(),
    asked,
    height: 6_000_000,
    broken: false,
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
    failNext(address, outcome) {
      const list = failures.get(address) ?? [];
      list.push(outcome);
      failures.set(address, list);
    },
  };
  return fake;
}
