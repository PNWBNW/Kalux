// For the tests only: a fake opportunities program, served by a scripted explorer, and a port over
// it that asks wallet's fake Shield before anything lands. Nothing shipped imports this file.
//
// The fake follows kalux_opportunities_v1 as its source reads: every call is refused in a block
// past its `valid_until`; `post` refuses unless the fee setting is 0, the caller holds the business
// name and it is a business's, the id is new for the caller and the caller is below the cap of open
// opportunities; `update` refuses unless the opportunity is the caller's, open, unexpired and its
// name still the caller's business name; `close` refuses unless it is open. What lands is written
// to the mappings the way the program writes them, and every read goes through chain's own
// readers, over an explorer that answers from those mappings.

import {
  type AleoValue,
  type ChainContext,
  type Explorer,
  type FetchLike,
  NAMES_PROGRAM,
  NETWORKS,
  OPPORTUNITIES_FUNCTIONS,
  OPPORTUNITIES_PROGRAM,
  OPPORTUNITY_BLOCKS_PER_DAY,
  type OpportunitiesCall,
  type ProgramTable,
  buildProgramTable,
  createExplorer,
  formatValue,
  nameInput,
  nameMappingKey,
  opportunityBusinessSlotText,
  opportunityFieldSlotText,
  opportunityKeyText,
  parseValue,
} from "@kalux/chain";
import { type AccountKind, FIELDS_OF_WORK, type Name } from "@kalux/core";
import { type FakeShield, createFakeShield } from "@kalux/wallet";
import type { NameLookup } from "../messages/incoming";
import type { OpportunitiesPort, SendOutcome, SendStage } from "./port";

export { txId, name } from "../post/test_support";

/** The functions a business calls, found in chain's table by what they take, so no function name is written out here (K-09). */
function fn(test: (inputs: readonly string[]) => boolean): string {
  const found = Object.entries(OPPORTUNITIES_FUNCTIONS).find(([, spec]) => !spec.admin && test(spec.inputs.map(([n]) => n)));
  if (!found) throw new Error("the opportunities function table changed");
  return found[0];
}
export const POST_FN = fn((i) => i.includes("business"));
export const UPDATE_FN = fn((i) => i.includes("response_key") && !i.includes("business"));
export const CLOSE_FN = fn((i) => i.length === 2 && i[0] === "id");

/** A table in which the names and opportunities programs are present. Made up: nothing here is ever signed. */
export const TEST_TABLE: ProgramTable = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [OPPORTUNITIES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});

export const idOf = (program: typeof NAMES_PROGRAM | typeof OPPORTUNITIES_PROGRAM): string => {
  const e = TEST_TABLE[program];
  if (!e.present) throw new Error("absent");
  return e.id;
};

export type Stored = {
  readonly poster: string;
  readonly id: string; // the id input, "<n>field"
  readonly business: string; // the name input, "<n>field"
  readonly businessKey: string;
  readonly field: number;
  facts: AleoValue;
  responseKey: string;
  kem: string;
  body: string;
  readonly postedAt: number;
  updatedAt: number;
  expiresAt: number;
  status: 1 | 2 | 3;
};

const member = (v: AleoValue, n: string): AleoValue => {
  if (v.kind !== "struct") throw new Error("not a struct");
  const m = v.members.find(([k]) => k === n);
  if (!m) throw new Error(`no ${n}`);
  return m[1];
};
const text = (v: AleoValue): string => {
  const f = formatValue(v);
  if (!f.ok) throw new Error(f.reason);
  return f.value;
};
const parsed = (t: string): AleoValue => {
  const p = parseValue(t);
  if (!p.ok) throw new Error(p.reason);
  return p.value;
};
const small = (t: string): number => Number.parseInt(t, 10);

type Failure = { outcome: SendOutcome; lands: boolean; pending: string | null };

export type FakeOpportunities = {
  readonly chain: ChainContext & { explorer: Explorer };
  readonly lookup: NameLookup & { asked: string[] };
  /** Every explorer path asked, in order. */
  readonly asked: string[];
  height: number;
  /** The settings mapping: unset is the program's default (cap 10, fee 0). */
  openCap: bigint | null;
  fee: bigint | null;
  /** Paths the explorer answers with a 500 instead. */
  readonly failing: Set<string>;
  /** Names on the names program: who holds each, its kind and, for a business, its field code (roofing when not given). */
  readonly names: Map<string, { address: string; kind: AccountKind; field?: number }>;
  /** The names program's `released`: who released each name last, and at what height. */
  readonly releases: Map<string, { by: string; height: number }>;
  /** The names program's `account_kind`, beside the kinds of the names held (an account's kind is for good). */
  readonly accountKinds: Map<string, AccountKind>;
  /** The names program's `reserved_for`: a name the admin kept for one account. */
  readonly keptFor: Map<string, string>;
  /** Releases a name as the names program does: no owner, `released` names the account. */
  release(name: string): void;
  /** Every call that landed, in order, with its caller. */
  readonly landed: { caller: string; call: OpportunitiesCall }[];
  /** The port for the account at `address`; its Shield is wallet's fake, asked before anything lands. */
  port(address: string): OpportunitiesPort & { readonly shield: FakeShield; readonly sent: OpportunitiesCall[] };
  /** The next sends by `address` end this way instead of landing (one per send). */
  failNext(address: string, ...outcomes: (SendOutcome | { outcome: SendOutcome; lands: true } | { outcome: SendOutcome; pending: string })[]): void;
  /** Puts the transaction held as `pending: id` in a block. */
  mine(transactionId: string): "accepted" | "rejected";
  readonly transactions: Map<string, "accepted" | "rejected">;
  /** The admin's remove. */
  remove(poster: string, id: string): void;
  openCount(address: string): number;
  stored(poster: string, idField: string): Stored | undefined;
  readonly opportunities: readonly Stored[];
};

/** Roofing's field code, the field a business name has in this fake when none is given. */
export const ROOFING = FIELDS_OF_WORK.codeOf("roofing");

export function fakeOpportunities(names: Record<string, { address: string; kind: AccountKind; field?: number }>): FakeOpportunities {
  const items: Stored[] = [];
  const open = new Map<string, number>();
  const nameMap = new Map<string, { address: string; kind: AccountKind; field?: number }>(Object.entries(names));
  const releases = new Map<string, { by: string; height: number }>();
  const accountKinds = new Map<string, AccountKind>();
  const keptFor = new Map<string, string>();
  const failures = new Map<string, Failure[]>();
  const pendingCalls = new Map<string, { caller: string; call: OpportunitiesCall }>();
  const transactions = new Map<string, "accepted" | "rejected">();
  const asked: string[] = [];
  const failing = new Set<string>();
  const landedCalls: { caller: string; call: OpportunitiesCall }[] = [];
  const program = `program/${idOf(OPPORTUNITIES_PROGRAM)}/mapping/`;
  const namesPath = `program/${idOf(NAMES_PROGRAM)}/mapping/`;

  const nameByInput = (input: string): string | null => {
    for (const n of nameMap.keys()) {
      const i = nameInput(n);
      if (i.ok && i.value === input) return n;
    }
    return null;
  };
  const nameByKey = (key: string): string | null => {
    for (const n of new Set([...nameMap.keys(), ...releases.keys(), ...keptFor.keys()])) {
      const k = nameMappingKey(n);
      if (k.ok && k.value === key) return n;
    }
    return null;
  };
  const keyText = (p: { poster: string; id: string }) => opportunityKeyText(p.poster, BigInt(p.id.replace(/field$/, "")));
  const find = (poster: string, id: string) => items.find((p) => p.poster === poster && p.id === id);
  const keyValue = (p: Stored) => `{\n  poster: ${p.poster},\n  id: ${p.id}\n}`;

  function answer(path: string): unknown {
    if (path === "block/height/latest") return fake.height;
    if (path.startsWith("transaction/confirmed/")) {
      const status = transactions.get(path.slice("transaction/confirmed/".length));
      return status ? { status, type: "execute" } : null;
    }
    if (path.startsWith(program)) {
      const [mapping, ...rest] = path.slice(program.length).split("/");
      const key = rest.join("/");
      if (mapping === "settings") {
        if (key === "0u8") return fake.openCap === null ? null : `${fake.openCap}u64`;
        if (key === "1u8") return fake.fee === null ? null : `${fake.fee}u64`;
        return null;
      }
      if (mapping === "open_count") return open.has(key) ? `${open.get(key)}u32` : null;
      if (mapping === "business_count") {
        const n = items.filter((p) => p.poster === key).length;
        return n === 0 ? null : `${n}u32`;
      }
      if (mapping === "board_count") return key === "0u8" && items.length > 0 ? `${items.length}u32` : null;
      if (mapping === "board_at") {
        const p = items[small(key)];
        return p ? keyValue(p) : null;
      }
      if (mapping === "business_at") {
        for (const poster of new Set(items.map((p) => p.poster))) {
          const mine = items.filter((p) => p.poster === poster);
          for (let i = 0; i < mine.length; i++) if (opportunityBusinessSlotText(poster, i) === key) return mine[i]!.id;
        }
        return null;
      }
      if (mapping === "field_count") {
        const n = items.filter((p) => `${p.field}u8` === key).length;
        return n === 0 ? null : `${n}u32`;
      }
      if (mapping === "field_at") {
        for (const f of new Set(items.map((p) => p.field))) {
          const list = items.filter((p) => p.field === f);
          for (let i = 0; i < list.length; i++) if (opportunityFieldSlotText(f, i) === key) return keyValue(list[i]!);
        }
        return null;
      }
      const p = items.find((x) => keyText(x) === key);
      if (!p) return null;
      if (mapping === "opportunities") {
        const m = (n: string) => text(member(p.facts, n));
        return `{\n  business: ${p.business},\n  business_key: ${p.businessKey},\n  poster: ${p.poster},\n  kind: ${m("kind")},\n  direction: ${m("direction")},\n  place: ${m("place")},\n  value_type: ${m("value_type")},\n  currency: ${m("currency")},\n  value_min: ${m("value_min")},\n  value_max: ${m("value_max")},\n  field_of_work: ${p.field}u8,\n  response_key: ${p.responseKey},\n  posted_at: ${p.postedAt}u32,\n  updated_at: ${p.updatedAt}u32,\n  expires_at: ${p.expiresAt}u32,\n  status: ${p.status}u8\n}`;
      }
      if (mapping === "bodies") return p.body;
      if (mapping === "response_kems") return p.kem;
      return null;
    }
    if (path.startsWith(namesPath)) {
      const [mapping, key] = path.slice(namesPath.length).split("/");
      if (mapping === "account_kind") {
        const held = [...nameMap.values()].find((v) => v.address === key);
        const kind = accountKinds.get(key ?? "") ?? held?.kind;
        return kind === undefined ? null : kind === "business" ? "1u8" : "2u8";
      }
      const n = key === undefined ? null : nameByKey(key);
      if (n === null) return null;
      const held = nameMap.get(n);
      if (mapping === "owner_of") return held ? held.address : null;
      if (mapping === "info") {
        if (!held) return null;
        const field = held.kind === "business" ? (held.field ?? ROOFING) : 0;
        return `{\n  kind: ${held.kind === "business" ? 1 : 2}u8,\n  field_of_work: ${field}u8,\n  registered_at: 100u32\n}`;
      }
      if (mapping === "released") {
        const r = releases.get(n);
        return r ? `{\n  by: ${r.by},\n  height: ${r.height}u32\n}` : null;
      }
      if (mapping === "reserved_for") return keptFor.get(n) ?? null;
      return null;
    }
    return null;
  }

  const base = `${NETWORKS.testnet.explorerBase}/`;
  const fetch: FetchLike = async (url) => {
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url);
    asked.push(path);
    if (failing.has(path)) return new Response(JSON.stringify({ message: "scripted" }), { status: 500, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify(answer(path) ?? null), { status: 200, headers: { "content-type": "application/json" } });
  };
  const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { mapping: 0, height: 0 } });

  const lookupAsked: string[] = [];
  const lookup = Object.assign(
    async (n: Name) => {
      lookupAsked.push(n);
      return nameMap.get(n) ?? null;
    },
    { asked: lookupAsked },
  );

  const ownsBusiness = (businessInput: string, caller: string): boolean => {
    const n = nameByInput(businessInput);
    const owner = n === null ? undefined : nameMap.get(n);
    return owner !== undefined && owner.address === caller && owner.kind === "business";
  };

  /** Runs a call as the program would, for `caller`. Returns why it was refused, or null when it landed. */
  function run(caller: string, call: OpportunitiesCall): string | null {
    const inputs = call.inputs as string[];
    const height = fake.height;
    const validUntil = inputs[inputs.length - 1];
    if (validUntil === undefined || height > small(validUntil)) return "too_late";
    if (call.function === POST_FN) {
      const [id, business, field, facts, responseKey, kem, days, body] = inputs;
      if ((fake.fee ?? 0n) !== 0n) return "fee";
      if (!ownsBusiness(business!, caller)) return "owner";
      if (find(caller, id!)) return "exists";
      const count = open.get(caller) ?? 0;
      if (BigInt(count) >= (fake.openCap ?? 10n)) return "cap";
      const n = nameByInput(business!);
      const k = nameMappingKey(n as string);
      if (!k.ok) return "key";
      items.push({
        poster: caller,
        id: id!,
        business: business!,
        businessKey: k.value,
        field: small(field!),
        facts: parsed(facts!),
        responseKey: responseKey!,
        kem: kem!,
        body: body!,
        postedAt: height,
        updatedAt: height,
        expiresAt: height + small(days!) * OPPORTUNITY_BLOCKS_PER_DAY,
        status: 1,
      });
      open.set(caller, count + 1);
      return null;
    }
    if (call.function === UPDATE_FN) {
      const [id, facts, responseKey, kem, days, body] = inputs;
      const p = find(caller, id!);
      if (!p) return "missing";
      if (p.status !== 1) return "status";
      if (height >= p.expiresAt) return "expired";
      if (!ownsBusiness(p.business, caller)) return "owner";
      p.facts = parsed(facts!);
      p.responseKey = responseKey!;
      p.kem = kem!;
      p.body = body!;
      p.updatedAt = height;
      p.expiresAt = height + small(days!) * OPPORTUNITY_BLOCKS_PER_DAY;
      return null;
    }
    if (call.function === CLOSE_FN) {
      const p = find(caller, inputs[0]!);
      if (!p) return "missing";
      if (p.status !== 1) return "status";
      p.status = 2;
      p.updatedAt = height;
      open.set(caller, (open.get(caller) ?? 1) - 1);
      return null;
    }
    return "function";
  }

  const fake: FakeOpportunities = {
    chain: { explorer, table: TEST_TABLE },
    lookup,
    asked,
    height: 4_000_000,
    openCap: null,
    fee: null,
    failing,
    names: nameMap,
    releases,
    accountKinds,
    keptFor,
    release(n) {
      const held = nameMap.get(n);
      if (!held) throw new Error("not held");
      accountKinds.set(held.address, held.kind);
      releases.set(n, { by: held.address, height: fake.height });
      nameMap.delete(n);
    },
    landed: landedCalls,
    opportunities: items,
    port(address) {
      const sent: OpportunitiesCall[] = [];
      const shield = createFakeShield({ address, connect: ["approve"], execute: [{ value: { transactionId: "at1fake" } }] });
      const connected = shield.connect("testnet" as never, "NoDecrypt" as never, [idOf(OPPORTUNITIES_PROGRAM)]);
      return {
        shield,
        sent,
        async send(call: OpportunitiesCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome> {
          onStage?.("checking");
          onStage?.("asking");
          await connected;
          await shield.executeTransaction({ program: idOf(OPPORTUNITIES_PROGRAM), function: call.function, inputs: [...call.inputs], privateFee: false });
          const failure = failures.get(address)?.shift();
          if (failure) {
            if (failure.pending !== null) pendingCalls.set(failure.pending, { caller: address, call });
            else if (failure.lands && run(address, call) === null) landedCalls.push({ caller: address, call });
            return failure.outcome;
          }
          const refused = run(address, call);
          if (refused !== null) return { kind: "not_sent", problem: "rejected", detail: `rejected_${refused}` };
          sent.push(call);
          landedCalls.push({ caller: address, call });
          onStage?.("sent");
          return { kind: "on_chain" };
        },
      };
    },
    failNext(address, ...outcomes) {
      const list = failures.get(address) ?? [];
      for (const o of outcomes) {
        if ("pending" in o) list.push({ outcome: o.outcome, lands: false, pending: o.pending });
        else if ("lands" in o) list.push({ outcome: o.outcome, lands: true, pending: null });
        else list.push({ outcome: o, lands: false, pending: null });
      }
      failures.set(address, list);
    },
    mine(transactionId) {
      const h = pendingCalls.get(transactionId);
      if (!h) throw new Error("no such pending transaction");
      pendingCalls.delete(transactionId);
      const status = run(h.caller, h.call) === null ? "accepted" : "rejected";
      if (status === "accepted") landedCalls.push(h);
      transactions.set(transactionId, status);
      return status;
    },
    transactions,
    remove(poster, id) {
      const p = find(poster, id);
      if (!p || p.status === 3) throw new Error("not removable");
      if (p.status === 1) open.set(poster, (open.get(poster) ?? 1) - 1);
      p.status = 3;
    },
    openCount: (address) => open.get(address) ?? 0,
    stored: (poster, id) => find(poster, id),
  };
  return fake;
}
