// For the tests only: a fake jobs program, served by a scripted explorer, and a jobs port over it
// that asks wallet's fake Shield before anything lands. Nothing shipped imports this file.
//
// The fake follows kalux_jobs_v1 as its source reads: `post` refuses in a block past its
// `valid_until`, and unless the posting fee setting is 0, the caller holds the business name and it is a business's, the id is new and the caller is
// below the cap of open postings; `update` refuses unless the posting is the caller's, open,
// unexpired and its name still the caller's business name; `close` refuses unless it is open. What
// lands is written to the mappings the way the program writes them, and every read goes through
// chain's own readers, over an explorer that answers from those mappings.

import {
  BLOCKS_PER_DAY,
  type AleoValue,
  type ChainContext,
  type Explorer,
  type FetchLike,
  JOBS_FUNCTIONS,
  JOBS_PROGRAM,
  type JobsCall,
  NAMES_PROGRAM,
  NETWORKS,
  type ProgramTable,
  buildProgramTable,
  businessSlotText,
  createExplorer,
  formatValue,
  isTransactionId,
  nameInput,
  nameMappingKey,
  parseValue,
  postingKeyText,
} from "@kalux/chain";
import { type AccountKind, type Name, parseName } from "@kalux/core";
import { type FakeShield, createFakeShield } from "@kalux/wallet";
import type { NameLookup } from "../messages/incoming";
import type { JobsPort, SendOutcome, SendStage } from "./jobs_port";

/** The jobs functions a business calls, found in chain's table by what they take, so no function name is written out here (K-09). */
function jobsFunction(test: (inputs: readonly string[]) => boolean): string {
  const found = Object.entries(JOBS_FUNCTIONS).find(([, spec]) => !spec.admin && test(spec.inputs.map(([n]) => n)));
  if (!found) throw new Error("the jobs function table changed");
  return found[0];
}
const POST_FN = jobsFunction((i) => i.includes("business"));
const UPDATE_FN = jobsFunction((i) => i.includes("hiring_key") && !i.includes("business"));
const CLOSE_FN = jobsFunction((i) => i.length === 1 && i[0] === "posting_id");

/** A table in which the names and jobs programs are present. Made up: nothing here is ever signed. */
export const TEST_TABLE: ProgramTable = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [JOBS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});

const idOf = (program: typeof NAMES_PROGRAM | typeof JOBS_PROGRAM): string => {
  const e = TEST_TABLE[program];
  if (!e.present) throw new Error("absent");
  return e.id;
};

type Stored = {
  readonly poster: string;
  readonly id: string; // the posting id input, "<n>field"
  readonly business: string; // the name input, "<n>field"
  readonly businessKey: string;
  facts: AleoValue;
  hiringKey: string;
  kem: string;
  body: string;
  readonly postedAt: number;
  updatedAt: number;
  expiresAt: number;
  status: 1 | 2 | 3;
};

const member = (v: AleoValue, name: string): AleoValue => {
  if (v.kind !== "struct") throw new Error("not a struct");
  const m = v.members.find(([n]) => n === name);
  if (!m) throw new Error(`no ${name}`);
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

export type FakeJobs = {
  readonly chain: ChainContext & { explorer: Explorer };
  readonly lookup: NameLookup & { asked: string[] };
  /** Every explorer path asked, in order. */
  readonly asked: string[];
  height: number;
  /** The settings mapping: unset is the program's default (cap 25, fee 0). */
  openCap: bigint | null;
  postingFee: bigint | null;
  /** Paths the explorer answers with a 500 instead. */
  readonly failing: Set<string>;
  /** Names on the names program: who holds each and its kind. */
  readonly names: Map<string, { address: string; kind: AccountKind }>;
  /** Every call that landed, in order, with its caller. */
  readonly landed: { caller: string; call: JobsCall }[];
  /** The port for the account at `address`; its Shield is wallet's fake, asked before anything lands. */
  port(address: string): JobsPort & { readonly shield: FakeShield; readonly sent: JobsCall[] };
  /**
   * The next sends by `address` end this way instead of landing (one per send). A "maybe" can still
   * land: pass `{ lands: true }` with it.
   */
  failNext(address: string, ...outcomes: (SendOutcome | { outcome: SendOutcome; lands: true } | { outcome: SendOutcome; pending: string })[]): void;
  /**
   * Puts the transaction held as `pending: id` in a block: it lands when the program takes it
   * (accepted), and is rejected when it refuses. The explorer then answers for that id.
   */
  mine(transactionId: string): "accepted" | "rejected";
  /** Transactions in a block, by id, as the explorer answers for them. */
  readonly transactions: Map<string, "accepted" | "rejected">;
  /** The admin's remove. */
  remove(poster: string, id: string): void;
  /** How many of an account's postings are open, as `open_count` holds it. */
  openCount(address: string): number;
  /** A posting as stored, by caller and posting id input. */
  stored(poster: string, idField: string): Stored | undefined;
  /** Every posting stored, oldest first. */
  readonly postings: readonly Stored[];
};

export function fakeJobs(names: Record<string, { address: string; kind: AccountKind }>): FakeJobs {
  const postings: Stored[] = [];
  const open = new Map<string, number>();
  const nameMap = new Map(Object.entries(names));
  const failures = new Map<string, { outcome: SendOutcome; lands: boolean; pending: string | null }[]>();
  const pendingCalls = new Map<string, { caller: string; call: JobsCall }>();
  const transactions = new Map<string, "accepted" | "rejected">();
  const asked: string[] = [];
  const failing = new Set<string>();
  const landedCalls: { caller: string; call: JobsCall }[] = [];
  const jobs = `program/${idOf(JOBS_PROGRAM)}/mapping/`;
  const namesPath = `program/${idOf(NAMES_PROGRAM)}/mapping/`;

  const nameByInput = (input: string): string | null => {
    for (const n of nameMap.keys()) {
      const i = nameInput(n);
      if (i.ok && i.value === input) return n;
    }
    return null;
  };
  const keyText = (p: { poster: string; id: string }) => postingKeyText(p.poster, BigInt(p.id.replace(/field$/, "")));
  const find = (poster: string, id: string) => postings.find((p) => p.poster === poster && p.id === id);

  function answer(path: string): unknown {
    if (path === "block/height/latest") return fake.height;
    if (path.startsWith("transaction/confirmed/")) {
      const status = transactions.get(path.slice("transaction/confirmed/".length));
      return status ? { status, type: "execute" } : null;
    }
    if (path.startsWith(jobs)) {
      const [mapping, ...rest] = path.slice(jobs.length).split("/");
      const key = rest.join("/");
      if (mapping === "settings") {
        if (key === "0u8") return fake.openCap === null ? null : `${fake.openCap}u64`;
        if (key === "1u8") return fake.postingFee === null ? null : `${fake.postingFee}u64`;
        return null;
      }
      if (mapping === "open_count") return open.has(key) ? `${open.get(key)}u32` : null;
      if (mapping === "business_count") {
        const n = postings.filter((p) => p.poster === key).length;
        return n === 0 ? null : `${n}u32`;
      }
      if (mapping === "board_count") return key === "0u8" && postings.length > 0 ? `${postings.length}u32` : null;
      if (mapping === "board_at") {
        const p = postings[small(key)];
        return p ? `{\n  poster: ${p.poster},\n  id: ${p.id}\n}` : null;
      }
      if (mapping === "business_at") {
        for (const poster of new Set(postings.map((p) => p.poster))) {
          const mine = postings.filter((p) => p.poster === poster);
          for (let i = 0; i < mine.length; i++) if (businessSlotText(poster, i) === key) return mine[i]!.id;
        }
        return null;
      }
      const p = postings.find((x) => keyText(x) === key);
      if (!p) return null;
      if (mapping === "postings") {
        const m = (n: string) => text(member(p.facts, n));
        return `{\n  business: ${p.business},\n  business_key: ${p.businessKey},\n  poster: ${p.poster},\n  work_kind: ${m("work_kind")},\n  place: ${m("place")},\n  pay_type: ${m("pay_type")},\n  currency: ${m("currency")},\n  pay_min: ${m("pay_min")},\n  pay_max: ${m("pay_max")},\n  field_of_work: ${m("field_of_work")},\n  hiring_key: ${p.hiringKey},\n  posted_at: ${p.postedAt}u32,\n  updated_at: ${p.updatedAt}u32,\n  expires_at: ${p.expiresAt}u32,\n  status: ${p.status}u8\n}`;
      }
      if (mapping === "bodies") return p.body;
      if (mapping === "hiring_kems") return p.kem;
      return null;
    }
    if (path.startsWith(namesPath)) {
      const [mapping, key] = path.slice(namesPath.length).split("/");
      for (const [n, owner] of nameMap) {
        const k = nameMappingKey(n);
        if (!k.ok || k.value !== key) continue;
        if (mapping === "owner_of") return owner.address;
      }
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

  /** Runs a call as the program would, for `caller`. Returns why it was refused, or null when it landed. */
  function run(caller: string, call: JobsCall): string | null {
    const inputs = call.inputs;
    const height = fake.height;
    if (call.function === POST_FN) {
      const [id, business, facts, hiringKey, kem, days, body, validUntil] = inputs as string[];
      // The last block the post may land in: refused in any later block.
      if (validUntil === undefined || height > small(validUntil)) return "too_late";
      if ((fake.postingFee ?? 0n) !== 0n) return "fee";
      const n = nameByInput(business!);
      const owner = n === null ? undefined : nameMap.get(n);
      if (!owner || owner.address !== caller) return "owner";
      if (owner.kind !== "business") return "kind";
      if (find(caller, id!)) return "exists";
      const count = open.get(caller) ?? 0;
      if (BigInt(count) >= (fake.openCap ?? 25n)) return "cap";
      const k = nameMappingKey(n as string);
      if (!k.ok) return "key";
      postings.push({
        poster: caller,
        id: id!,
        business: business!,
        businessKey: k.value,
        facts: parsed(facts!),
        hiringKey: hiringKey!,
        kem: kem!,
        body: body!,
        postedAt: height,
        updatedAt: height,
        expiresAt: height + small(days!) * BLOCKS_PER_DAY,
        status: 1,
      });
      open.set(caller, count + 1);
      return null;
    }
    if (call.function === UPDATE_FN) {
      const [id, facts, hiringKey, kem, days, body] = inputs as string[];
      const p = find(caller, id!);
      if (!p) return "missing";
      if (p.status !== 1) return "status";
      if (height >= p.expiresAt) return "expired";
      const n = nameByInput(p.business);
      const owner = n === null ? undefined : nameMap.get(n);
      if (!owner || owner.address !== caller || owner.kind !== "business") return "owner";
      p.facts = parsed(facts!);
      p.hiringKey = hiringKey!;
      p.kem = kem!;
      p.body = body!;
      p.updatedAt = height;
      p.expiresAt = height + small(days!) * BLOCKS_PER_DAY;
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

  const fake: FakeJobs = {
    chain: { explorer, table: TEST_TABLE },
    lookup,
    asked,
    height: 4_000_000,
    openCap: null,
    postingFee: null,
    failing,
    names: nameMap,
    landed: landedCalls,
    postings,
    port(address) {
      const sent: JobsCall[] = [];
      const shield = createFakeShield({ address, connect: ["approve"], execute: [{ value: { transactionId: "at1fake" } }] });
      const connected = shield.connect("testnet" as never, "NoDecrypt" as never, [idOf(JOBS_PROGRAM)]);
      return {
        shield,
        sent,
        async send(call: JobsCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome> {
          onStage?.("checking");
          onStage?.("asking");
          // What the wallet's write path hands Shield: the program id from the table, the function, the inputs.
          await connected;
          await shield.executeTransaction({ program: idOf(JOBS_PROGRAM), function: call.function, inputs: [...call.inputs], privateFee: false });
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
      const held = pendingCalls.get(transactionId);
      if (!held) throw new Error("no such pending transaction");
      pendingCalls.delete(transactionId);
      const status = run(held.caller, held.call) === null ? "accepted" : "rejected";
      if (status === "accepted") landedCalls.push(held);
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

const BECH32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/** A well-formed transaction id (`at1...`) made from one seed byte. Not a real transaction. */
export function txId(seed: number): string {
  const data: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of [seed & 0xff, ...new Array<number>(31).fill(0)]) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      data.push((acc >>> bits) & 31);
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) data.push((acc << (5 - bits)) & 31);
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of [3, 3, 0, 1, 20, ...data, 0, 0, 0, 0, 0, 0]) {
    const top = chk >>> 25;
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ G[i]!) >>> 0;
  }
  const mod = chk ^ 0x2bc830a3;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
  const id = `at1${[...data, ...checksum].map((v) => BECH32[v]).join("")}`;
  if (!isTransactionId(id)) throw new Error("test transaction id is not well formed");
  return id;
}

export const name = (n: string): Name => {
  const p = parseName(n);
  if (!p.ok) throw new Error(n);
  return p.value;
};
