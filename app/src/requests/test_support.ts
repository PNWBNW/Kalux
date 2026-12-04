// For the tests only: a fake requests program and names program behind a scripted explorer, so
// chain's own readers read what the fake holds, and a requests port whose writes the fake applies
// the way kalux_requests_v1 does (programs/README.md). Every write records the fee it was asked
// for. Nothing shipped imports this file.

import {
  type AleoValue,
  type ChainContext,
  type FetchLike,
  KIND_BUSINESS,
  KIND_PERSON,
  LISTINGS_PROGRAM,
  NAMES_PROGRAM,
  NETWORKS,
  REQUESTS_PROGRAM,
  REQUEST_BLOCKS_PER_DAY,
  type ProgramTable,
  answerRefText,
  answerRequestInputs,
  closeRequestInputs,
  postRequestInputs,
  answerSlotText,
  buildProgramTable,
  createExplorer,
  formatValue,
  nameMappingKey,
  nameKey,
  parseValue,
  requestFieldSlotText,
  requestId,
} from "@kalux/chain";
import { type AccountKind, FIELDS_OF_WORK, type FieldOfWork } from "@kalux/core";
import type { WriteRequest, WriteResult } from "@kalux/wallet";
import { type VaultContext, type VaultSession, createAccount } from "@kalux/vault";
import { PASSPHRASE, memoryVault } from "../account/test_support";
import { type RequestsPort, requestsPort } from "./port";
import type { PrivateFeeAbility, RequestsDeps, RequestsMe } from "./service";

/** A testnet table in which the names, listings and requests programs are deployed (made-up pins: no edition check runs here). */
export const REQUESTS_LIVE: ProgramTable = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "1".repeat(64) },
  [LISTINGS_PROGRAM]: { edition: 0, sha256: "2".repeat(64) },
  [REQUESTS_PROGRAM]: { edition: 0, sha256: "3".repeat(64) },
});

/** The three function names, as chain's own input builders name them (K-09: never written out here). */
function nameOf(call: { ok: true; value: { function: string } } | { ok: false }): string {
  if (!call.ok) throw new Error("chain refused a sample call");
  return call.value.function;
}
export const FN = {
  post: nameOf(postRequestInputs(1n, 1, new Uint8Array(33).fill(1), 1, new Uint8Array(1).fill(1))),
  close: nameOf(closeRequestInputs(1n)),
  answer: nameOf(answerRequestInputs(1n, new Uint8Array(1).fill(1))),
} as const;

const lit = (v: bigint | number, type: string) => `${v}${type}`;
const norm = (key: string) => key.replace(/\s+/g, "");

type Req = { field: number; postedAt: number; updatedAt: number; expiresAt: number; status: number; body: string; key: string };

export type FakeRequests = {
  readonly chain: ChainContext;
  /** Every write asked of the fake, with the account that asked and the fee it was sent with. */
  readonly writes: { readonly by: string; readonly request: WriteRequest }[];
  /** The chain's height; tests move it. */
  height: number;
  /** While set, reading the latest height fails (the explorer answers 404, which is not tried again). */
  heightFails: boolean;
  /** A port for the account at `address`. */
  port(address: string): RequestsPort;
  /** Registers a name, as the names program holds it. */
  register(name: string, address: string, kind: AccountKind, field?: FieldOfWork): void;
  /** Puts raw values under a request's mappings, as anyone writing junk could not, to test bad entries. */
  plantBadAt(field: number): void;
  /** Lists `account` in a request's answers with no answer stored under it, as a gap the reader must show. */
  plantAnswerGap(request: string, account: string): void;
  /** The next writes by `address` end this way instead of landing. */
  failNext(address: string, ...results: WriteResult[]): void;
  readonly requests: Map<string, Req>;
};

const accepted = { outcome: "accepted", transactionId: "at1fake", checked: [] } as unknown as WriteResult;
const rejected = { outcome: "rejected", transactionId: "at1fake", checked: [] } as unknown as WriteResult;

function num(text: string): bigint {
  const v = parseValue(text);
  if (!v.ok || v.value.kind !== "literal") throw new Error(`not a literal: ${text}`);
  return v.value.literal.value as unknown as bigint;
}

function lengthOf(text: string): number {
  const v = parseValue(text);
  if (!v.ok || v.value.kind !== "struct") throw new Error("not a struct");
  const m = v.value.members.find(([n]) => n === "length");
  return Number((m?.[1] as Extract<AleoValue, { kind: "literal" }>).literal.value);
}

export function fakeRequests(): FakeRequests {
  const mappings = new Map<string, string>(); // `${program}/${mapping}/${key}` => value text
  const names = new Map<string, { address: string; kind: number; field: number; key: bigint }>();
  const failures = new Map<string, WriteResult[]>();
  const requests = new Map<string, Req>();
  const writes: FakeRequests["writes"] = [];
  const answerCount = new Map<string, number>();
  const counts = { board: 0, field: new Map<number, number>() };

  const set = (program: string, mapping: string, key: string, value: string) => mappings.set(`${program}.aleo/${mapping}/${norm(key)}`, value);
  const requestText = (r: Req) => `{\n  field_of_work: ${r.field}u8,\n  posted_at: ${r.postedAt}u32,\n  updated_at: ${r.updatedAt}u32,\n  expires_at: ${r.expiresAt}u32,\n  status: ${r.status}u8\n}`;
  const putRequest = (id: string, r: Req) => {
    requests.set(id, r);
    set(REQUESTS_PROGRAM, "requests", `${id}field`, requestText(r));
  };

  const fetch: FetchLike = async (url) => {
    const base = `${NETWORKS.testnet.explorerBase}/testnet/`;
    const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url.replace(/^.*\/testnet\//, ""));
    let body: unknown = null;
    if (path === "block/height/latest") {
      if (fake.heightFails) return new Response("not found", { status: 404 });
      body = fake.height;
    }
    else {
      const m = /^program\/([a-z0-9_]+\.aleo)\/mapping\/([a-z_]+)\/(.+)$/.exec(path);
      if (m) body = mappings.get(`${m[1]}/${m[2]}/${norm(m[3] as string)}`) ?? null;
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, cacheMs: { mapping: 0, height: 0 } });

  /** Applies one write as the program would; false when the program would refuse it. */
  function apply(by: string, r: WriteRequest): boolean {
    const inputs = r.inputs;
    if (r.function === FN.post) {
      const secret = num(inputs[0] as string);
      const id = requestId(secret);
      if (!id.ok) return false;
      const key = id.value.toString();
      const field = Number(num(inputs[1] as string));
      const days = Number(num(inputs[3] as string));
      const keyLen = lengthOf(inputs[2] as string);
      const bodyLen = lengthOf(inputs[4] as string);
      if (field < 1 || days < 1 || days > 30 || keyLen < 33 || keyLen > 1612 || bodyLen < 1 || bodyLen > 1488 || requests.has(key)) return false;
      putRequest(key, { field, postedAt: fake.height, updatedAt: fake.height, expiresAt: fake.height + days * REQUEST_BLOCKS_PER_DAY, status: 1, body: inputs[4] as string, key: inputs[2] as string });
      set(REQUESTS_PROGRAM, "bodies", `${key}field`, inputs[4] as string);
      set(REQUESTS_PROGRAM, "answer_keys", `${key}field`, inputs[2] as string);
      set(REQUESTS_PROGRAM, "board_at", lit(counts.board, "u32"), `${key}field`);
      counts.board++;
      set(REQUESTS_PROGRAM, "board_count", "0u8", lit(counts.board, "u32"));
      const n = counts.field.get(field) ?? 0;
      set(REQUESTS_PROGRAM, "field_at", requestFieldSlotText(field, n) as string, `${key}field`);
      counts.field.set(field, n + 1);
      set(REQUESTS_PROGRAM, "field_count", lit(field, "u8"), lit(n + 1, "u32"));
      return true;
    }
    if (r.function === FN.close) {
      const id = requestId(num(inputs[0] as string));
      if (!id.ok) return false;
      const req = requests.get(id.value.toString());
      if (!req || req.status !== 1) return false;
      putRequest(id.value.toString(), { ...req, status: 2, updatedAt: fake.height });
      return true;
    }
    if (r.function === FN.answer) {
      const id = num(inputs[0] as string);
      const req = requests.get(id.toString());
      if (!req || req.status !== 1 || fake.height >= req.expiresAt) return false;
      const held = [...names.values()].find((n) => n.address === by);
      if (!held || held.kind !== KIND_BUSINESS || held.field !== req.field) return false;
      const ref = answerRefText(id, by) as string;
      if (mappings.has(`${REQUESTS_PROGRAM}.aleo/answers/${norm(ref)}`)) return false;
      const reply = parseValue(inputs[1] as string);
      if (!reply.ok || reply.value.kind !== "struct") return false;
      const answer: AleoValue = {
        kind: "struct",
        members: [
          ["business_key", { kind: "literal", literal: { type: "field", value: held.key } } as AleoValue],
          ["answered_at", { kind: "literal", literal: { type: "u32", value: BigInt(fake.height) } } as AleoValue],
          ...reply.value.members,
        ],
      };
      const text = formatValue(answer);
      if (!text.ok) return false;
      set(REQUESTS_PROGRAM, "answers", ref, text.value);
      const n = answerCount.get(id.toString()) ?? 0;
      set(REQUESTS_PROGRAM, "answer_at", answerSlotText(id, n) as string, by);
      answerCount.set(id.toString(), n + 1);
      set(REQUESTS_PROGRAM, "answer_count", `${id}field`, lit(n + 1, "u32"));
      return true;
    }
    return false;
  }

  const fake: FakeRequests = {
    chain: { explorer, table: REQUESTS_LIVE },
    writes,
    height: 5_000_000,
    heightFails: false,
    requests,
    port(address) {
      return requestsPort(async (request, onStage) => {
        onStage?.("asking");
        writes.push({ by: address, request });
        const queued = failures.get(address)?.shift();
        if (queued) return queued;
        onStage?.("sent");
        return apply(address, request) ? accepted : rejected;
      });
    },
    register(name, address, kind, field = "none") {
      const key = nameKey(name);
      if (!key.ok) throw new Error(name);
      const code = kind === "business" ? FIELDS_OF_WORK.codeOf(field) : 0;
      names.set(name, { address, kind: kind === "business" ? KIND_BUSINESS : KIND_PERSON, field: code, key: key.value });
      const mk = nameMappingKey(name);
      if (!mk.ok) throw new Error(name);
      set(NAMES_PROGRAM, "owner_of", mk.value, address);
      set(NAMES_PROGRAM, "info", mk.value, `{\n  kind: ${kind === "business" ? KIND_BUSINESS : KIND_PERSON}u8,\n  field_of_work: ${code}u8,\n  registered_at: 100u32\n}`);
      set(NAMES_PROGRAM, "name_of", address, `${key.value}field`);
    },
    plantBadAt(field) {
      const key = "77";
      set(REQUESTS_PROGRAM, "requests", `${key}field`, "{ status: 9u8 }");
      const n = counts.field.get(field) ?? 0;
      set(REQUESTS_PROGRAM, "field_at", requestFieldSlotText(field, n) as string, `${key}field`);
      counts.field.set(field, n + 1);
      set(REQUESTS_PROGRAM, "field_count", lit(field, "u8"), lit(n + 1, "u32"));
    },
    plantAnswerGap(request, account) {
      const n = answerCount.get(request) ?? 0;
      set(REQUESTS_PROGRAM, "answer_at", answerSlotText(BigInt(request), n) as string, account);
      answerCount.set(request, n + 1);
      set(REQUESTS_PROGRAM, "answer_count", `${request}field`, lit(n + 1, "u32"));
    },
    failNext(address, ...results) {
      failures.set(address, [...(failures.get(address) ?? []), ...results]);
    },
  };
  return fake;
}

export const FAILED_IN_WALLET = { outcome: "failed", walletStatus: "Failed", checked: [] } as unknown as WriteResult;
export const UNKNOWN = { outcome: "unknown", why: "time_limit", handle: "h", transactionId: null, checked: [] } as unknown as WriteResult;

let clock = 1_800_000_000_000;
export const now = () => (clock += 1000);
export const randomBytes = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

export type Party = { readonly deps: RequestsDeps; readonly session: VaultSession; readonly me: RequestsMe; readonly ctx: VaultContext; readonly username: string; readonly role: "business" | "customer" };

/** An account with its own vault, over the fake. */
export async function party(fake: FakeRequests, address: string, username: string, kind: AccountKind, fee: PrivateFeeAbility = "unknown"): Promise<Party> {
  const ctx = memoryVault();
  const role = kind === "business" ? "business" : "customer";
  const made = await createAccount(ctx, { username, role, passphrase: PASSPHRASE });
  if (!made.ok) throw new Error(made.reason);
  const me: RequestsMe = { address, name: username as RequestsMe["name"], kind };
  return { ctx, username, role, session: made.session, me, deps: { session: made.session, chain: fake.chain, port: fake.port(address), me, now, random: randomBytes, privateFee: async () => fee } };
}
