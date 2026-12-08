// For the tests only: a fake chain that holds letter records, and a letters port over it for one
// account. Nothing shipped imports this file.
//
// The fake follows the letters program as chain's bindings describe it: a short letter gives the
// recipient a record and gives the signer a copy; a page gives only the recipient a record; a hello
// gives both a record that names the signer as `from`. A record's plaintext is written the way the
// wallet hands it over, so chain's decoder reads it.

import { HELLO_FIELDS, type LettersCall, decodeLetterRecord } from "@kalux/chain";
import type { AccountKind, LocalId, Name } from "@kalux/core";
import { localIdFrom, parseName } from "@kalux/core";
import type { AccountRecord, BlobRow, VaultContext, VaultSession } from "@kalux/vault";
import type { LettersPort, SendOutcome, SendStage } from "./letters";
import type { Me, NameLookup } from "./incoming";

/** Whether a call is the hello function's: four inputs, a body of a hello's 256 fields. */
export const isHelloCall = (inputs: readonly string[]): boolean => inputs.length === 4 && (inputs[3] ?? "").split(", ").length === HELLO_FIELDS;

/**
 * The plaintext of one record, from the inputs of the call that made it, owned by `owner`. A hello
 * record names `from`, the signer; the program writes it, so a test passes the sending account.
 */
export function recordText(inputs: readonly string[], owner: string, from?: string): string {
  const priv = (v: string) => (v.startsWith("[") ? `[\n${v.slice(1, -1).split(", ").map((x) => `    ${x}.private`).join(",\n")}\n  ]` : `${v}.private`);
  const page = inputs.length === 6;
  const hello = from !== undefined;
  const names = page ? ["owner", "lookup", "page", "pages", "length", "body"] : hello ? ["owner", "from", "lookup", "length", "body"] : ["owner", "lookup", "length", "body"];
  const values = hello ? [owner, from as string, ...inputs.slice(1)] : [owner, ...inputs.slice(1)];
  const members: [string, string][] = names.map((n, i) => [n, priv(values[i] as string)]);
  return `{\n${[...members, ["_nonce", "72037856912846704071group.public"], ["_version", "1u8.public"]].map(([n, v]) => `  ${n}: ${v}`).join(",\n")}\n}`;
}

export type ChainRecord = { readonly owner: string; readonly text: string; shown: boolean; readonly from: string; readonly page: boolean };

export type FakeChain = {
  readonly log: ChainRecord[];
  /** The port for the account at `address`. */
  port(address: string): LettersPort & { readonly sent: LettersCall[] };
  /** The next sends by `address` end this way instead of landing (one per send). */
  failNext(address: string, ...outcomes: SendOutcome[]): void;
  /** Adds a record as anyone could, owned by `owner`. */
  plant(owner: string, text: string): void;
  /** Records made from now on are held back until shown. */
  holding: boolean;
  showAll(): void;
};

export function fakeChain(): FakeChain {
  const log: ChainRecord[] = [];
  const failures = new Map<string, SendOutcome[]>();
  const chain: FakeChain = {
    log,
    holding: false,
    port(address) {
      const sent: LettersCall[] = [];
      return {
        sent,
        async send(call: LettersCall, onStage?: (stage: SendStage) => void): Promise<SendOutcome> {
          onStage?.("checking");
          onStage?.("asking");
          const queued = failures.get(address);
          const failure = queued?.shift();
          if (failure) return failure;
          sent.push(call);
          onStage?.("sent");
          const to = call.inputs[0] as string;
          const page = call.inputs.length === 6;
          const signed = isHelloCall(call.inputs) ? address : undefined;
          log.push({ owner: to, text: recordText(call.inputs, to, signed), shown: !chain.holding, from: address, page });
          if (!page) log.push({ owner: address, text: recordText(call.inputs, address, signed), shown: !chain.holding, from: address, page });
          return { kind: "on_chain" };
        },
        async records() {
          return { ok: true as const, records: log.filter((r) => r.owner === address && r.shown).map((r) => r.text) };
        },
      };
    },
    failNext(address, ...outcomes) {
      failures.set(address, [...(failures.get(address) ?? []), ...outcomes]);
    },
    plant(owner, text) {
      log.push({ owner, text, shown: true, from: "someone", page: false });
    },
    showAll() {
      for (const r of log) r.shown = true;
    },
  };
  return chain;
}

/** The names program as a table: name to owner and kind. */
export function namesTable(entries: Record<string, { address: string; kind: AccountKind }>): NameLookup & { asked: string[] } {
  const asked: string[] = [];
  const lookup = async (name: Name) => {
    asked.push(name);
    return entries[name] ?? null;
  };
  return Object.assign(lookup, { asked });
}

export const name = (n: string): Name => {
  const p = parseName(n);
  if (!p.ok) throw new Error(n);
  return p.value;
};

export const me = (address: string, n: string, kind: AccountKind): Me => ({ address, name: name(n), kind });

export const randomBytes = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

export const localId = (): LocalId => {
  const id = localIdFrom(randomBytes(16));
  if (!id.ok) throw new Error("id");
  return id.value;
};

/** Whether a record's plaintext decodes as a letter record at all. */
export const decodes = (text: string): boolean => decodeLetterRecord(text).ok;

/** Three more valid Aleo addresses. */
export const ADDRESS_C = "aleo1qnr4dkkvkgfqph0vzc3y6z2eu975wnpz2925ntjccd5cfqxtyu8s7pyjh9";

/**
 * Spoils one collection's stored row, past the vault's own code, the way a damaged disk or an
 * older copy put back would. The collection is written again with the same value (a new
 * ciphertext), and the row that changed is the collection's. `"damaged"` then turns one bit of
 * that ciphertext over, so reading it throws the vault's DAMAGED; `"rolled_back"` puts the
 * ciphertext from before the write back, so reading it throws ROLLED_BACK. Every other row is
 * left as it was.
 */
export async function spoilCollection(ctx: VaultContext, session: VaultSession, collection: string, how: "damaged" | "rolled_back"): Promise<void> {
  const value = await session.read(collection);
  if (value === undefined) throw new Error(`nothing kept in ${collection}`);
  const before = (await ctx.store.snapshot(session.id)) as { account: AccountRecord; rows: BlobRow[] } | null;
  await session.write(collection, value);
  const after = (await ctx.store.snapshot(session.id)) as { account: AccountRecord; rows: BlobRow[] } | null;
  if (!before || !after) throw new Error("no account");
  const nonce = (r: BlobRow) => Array.from(r.nonce).join(",");
  const changed = after.rows.filter((r) => r.row !== "head" && before.rows.find((b) => b.row === r.row && nonce(b) === nonce(r)) === undefined);
  const row = changed[0];
  const old = row && before.rows.find((b) => b.row === row.row);
  if (changed.length !== 1 || !row || !old) throw new Error(`the row of ${collection} was not found`);
  const data = new Uint8Array(row.data);
  data[data.length >> 1]! ^= 1;
  const spoilt: BlobRow = how === "damaged" ? { ...row, data } : old;
  const stopped = await ctx.store.replaceAccount(after.account, after.rows.map((r) => (r.row === row.row ? spoilt : r)));
  if (stopped.length > 0) throw new Error("not replaced");
}
