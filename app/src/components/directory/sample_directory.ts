// A made-up chain for the directory's tests and for the sample build, never for the real one.
//
// It keeps the names, listings and cards programs' public mappings in memory, in exactly the form
// the programs store them, and answers the explorer's requests from them, so every page reads it
// through @kalux/chain's own readers. `apply` runs a call the way the programs would (the same
// refusals), so a test can send a write through the wallet's real write path and a fake Shield and
// then read the result back. Every business name starts with "sample-", every headline with
// "Sample".
//
// The real build never holds this file: only sample_source.ts and the tests import it, and
// sample_source.ts is used only in the browser tests' throwaway copy of the app
// (directory.test.tsx holds that).

import {
  type ChainContext,
  CARDS_PROGRAM,
  type Explorer,
  type FetchLike,
  LISTINGS_PROGRAM,
  NAMES_PROGRAM,
  NETWORKS,
  type ProgramTable,
  buildProgramTable,
  createExplorer,
  issueCardInputs,
  listingBusinessSlotText,
  listingFieldSlotText,
  listingKeyText,
  nameInput,
  nameMappingKey,
  packBytes,
  parseValue,
  publishListingInputs,
  setCardShownInputs,
  updateListingInputs,
  withdrawListingInputs,
} from "@kalux/chain";
import { ACCOUNT_KINDS, type AccountKind, FIELDS_OF_WORK, type FieldOfWork } from "@kalux/core";
import { packListingText } from "../../directory/listing_text";
import { sampleBlockAnswer } from "../when/sample_blocks";

/** A table in which the names, listings and cards programs are present. The editions and hashes are made up: nothing here is ever signed. */
export const SAMPLE_TABLE: ProgramTable = buildProgramTable("testnet", {
  [NAMES_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [LISTINGS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
  [CARDS_PROGRAM]: { edition: 0, sha256: "0".repeat(64) },
});

type Prog = typeof NAMES_PROGRAM | typeof LISTINGS_PROGRAM | typeof CARDS_PROGRAM;

const idOf = (table: ProgramTable, program: Prog): string => {
  const entry = table[program];
  if (!entry.present) throw new Error("not in the sample table");
  return entry.id;
};

const must = <T>(r: { ok: true; value: T } | { ok: false; reason: string }, what: string): T => {
  if (!r.ok) throw new Error(`sample: ${what}: ${r.reason}`);
  return r.value;
};

// Each function by the name chain's builders give it (rule K-09): nothing here writes one out.
const ONE_BYTE = new Uint8Array([1]);
const PUBLISH = must(publishListingInputs(1n, "sample-name", true, ONE_BYTE), "publish").function;
const UPDATE = must(updateListingInputs(1n, true, ONE_BYTE), "update").function;
const WITHDRAW = must(withdrawListingInputs(1n), "withdraw").function;
const ISSUE = must(issueCardInputs(true), "issue").function;
/** The cards program's show-or-hide function, by the name chain's table gives it. */
const SET_SHOWN = must(setCardShownInputs(true), "set shown").function;

const struct = (members: Record<string, string>) => `{\n${Object.entries(members).map(([n, v]) => `  ${n}: ${v}`).join(",\n")}\n}`;

type NameEntry = { owner: string; kind: AccountKind; field: number; registeredAt: number };
type ListingEntry = { name: string; poster: string; field: number; taking: boolean; listedAt: number; updatedAt: number; status: 1 | 2 | 3; body: string };
type CardEntry = { holder: string; issuedAt: number; shown: boolean };

export type Applied = { readonly ok: true } | { readonly ok: false; readonly reason: string };

export type FakeOptions = {
  readonly table?: ProgramTable;
  readonly height?: number;
  /** Program texts and editions the explorer serves, for the wallet's pinned-edition check. */
  readonly programs?: Readonly<Record<string, { readonly text: string; readonly edition: number }>>;
  /** Milliseconds before each answer, so a loading state can be seen. */
  readonly delayMs?: number;
  /** The moment the latest block was made, in seconds (now when left out). */
  readonly nowSeconds?: number;
};

/** The three programs' public state, in memory. */
export class FakeDirectory {
  readonly table: ProgramTable;
  height: number;
  readonly names = new Map<string, NameEntry>();
  readonly listings = new Map<string, ListingEntry>();
  readonly board: string[] = [];
  readonly byField = new Map<number, string[]>();
  readonly byBusiness = new Map<string, bigint[]>();
  readonly open = new Map<string, number>();
  readonly settings = new Map<number, bigint>();
  readonly cards = new Map<string, CardEntry>();
  /** Names the admin kept for one account (`reserved_for`), by name. */
  readonly keptFor = new Map<string, string>();
  readonly transactions = new Map<string, "accepted" | "rejected">();
  /** Paths answered with this value in place of the state's (a malformed entry). */
  readonly overrides = new Map<string, unknown>();
  /** Paths answered with this HTTP status. */
  readonly statuses = new Map<string, number>();
  /** Every path asked, in order. */
  readonly asked: string[] = [];
  readonly programs: Readonly<Record<string, { readonly text: string; readonly edition: number }>>;
  readonly delayMs: number;
  /** The moment the latest block was made, in seconds: block times count back from it. */
  readonly nowSeconds: number;

  constructor(options: FakeOptions = {}) {
    this.nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    this.table = options.table ?? SAMPLE_TABLE;
    this.height = options.height ?? 16_000_000;
    this.programs = options.programs ?? {};
    this.delayMs = options.delayMs ?? 0;
  }

  base(program: Prog): string {
    return `program/${idOf(this.table, program)}/mapping/`;
  }

  // Setting up

  register(name: string, owner: string, kind: AccountKind, field: FieldOfWork | "none" = "none", registeredAt = this.height - 1000): void {
    const code = FIELDS_OF_WORK.byKey(field)?.code ?? 0;
    for (const [n, e] of this.names) if (e.owner === owner && n !== name) this.names.delete(n);
    this.names.set(name, { owner, kind, field: code, registeredAt });
  }

  /** The name released and taken again, by `owner`, in another field of work (or passed to another account). */
  hop(name: string, owner: string, field: FieldOfWork | "none", kind: AccountKind = "business"): void {
    this.names.delete(name);
    this.register(name, owner, kind, field, this.height);
  }

  nameOf(account: string): string | null {
    for (const [n, e] of this.names) if (e.owner === account) return n;
    return null;
  }

  /** Stores a listing as the program would, without the program's checks (for the sample's own cases). */
  async put(poster: string, name: string, id: bigint, text: { headline: string; area: string; description: string }, options: { taking?: boolean; listedAt?: number; status?: 1 | 2 | 3; field?: number } = {}): Promise<string> {
    const packed = await packListingText(text);
    if (!packed.ok) throw new Error(`sample body does not fit: ${text.headline}`);
    const body = bodyText(packed.bytes);
    const field = options.field ?? this.names.get(name)?.field ?? 0;
    return this.store(poster, name, id, field, options.taking ?? true, body, options.listedAt ?? this.height, options.status ?? 1);
  }

  private store(poster: string, name: string, id: bigint, field: number, taking: boolean, body: string, at: number, status: 1 | 2 | 3): string {
    const key = listingKeyText(poster, id);
    if (key === null) throw new Error("bad sample key");
    this.listings.set(key, { name, poster, field, taking, listedAt: at, updatedAt: at, status, body });
    this.board.push(key);
    this.byField.set(field, [...(this.byField.get(field) ?? []), key]);
    this.byBusiness.set(poster, [...(this.byBusiness.get(poster) ?? []), id]);
    if (status === 1) this.open.set(poster, (this.open.get(poster) ?? 0) + 1);
    return key;
  }

  issueCard(name: string, holder: string, shown: boolean, issuedAt = this.height): void {
    const key = must(nameMappingKey(name), "name");
    this.cards.set(key, { holder, issuedAt, shown });
  }

  // Running a call as the programs would

  /** Runs one call signed by `signer`, with the programs' own refusals. */
  apply(signer: string, programId: string, fn: string, inputs: readonly string[]): Applied {
    const program = ([NAMES_PROGRAM, LISTINGS_PROGRAM, CARDS_PROGRAM] as Prog[]).find((p) => idOf(this.table, p) === programId);
    const no = (reason: string): Applied => ({ ok: false, reason });
    const lit = (text: string | undefined) => {
      const v = text === undefined ? null : parseValue(text);
      return v && v.ok && v.value.kind === "literal" ? v.value.literal.value : null;
    };
    if (program === LISTINGS_PROGRAM) {
      const id = lit(inputs[0]);
      if (typeof id !== "bigint") return no("bad_id");
      const key = listingKeyText(signer, id);
      if (key === null) return no("bad_key");
      if (fn === PUBLISH) {
        const business = [...this.names.keys()].find((n) => {
          const i = nameInput(n);
          return i.ok && i.value === inputs[1];
        });
        const taking = lit(inputs[2]);
        if (business === undefined) return no("name_not_held");
        const entry = this.names.get(business) as NameEntry;
        if ((this.settings.get(1) ?? 0n) !== 0n) return no("fee_not_zero");
        if (entry.owner !== signer) return no("name_not_held");
        if (entry.kind !== "business") return no("not_business");
        if (this.listings.has(key)) return no("id_used");
        if ((this.open.get(signer) ?? 0) >= Number(this.settings.get(0) ?? 5n)) return no("over_cap");
        if (typeof taking !== "boolean" || inputs[3] === undefined) return no("bad_input");
        this.height++;
        this.store(signer, business, id, entry.field, taking, inputs[3], this.height, 1);
        return { ok: true };
      }
      const l = this.listings.get(key);
      if (!l) return no("not_found");
      if (l.status !== 1) return no("not_listed");
      if (fn === UPDATE) {
        const n = this.names.get(l.name);
        if (!n || n.owner !== signer || n.field !== l.field) return no("name_not_held");
        const taking = lit(inputs[1]);
        if (typeof taking !== "boolean" || inputs[2] === undefined) return no("bad_input");
        this.height++;
        this.listings.set(key, { ...l, taking, body: inputs[2], updatedAt: this.height });
        return { ok: true };
      }
      if (fn === WITHDRAW) {
        this.height++;
        this.listings.set(key, { ...l, status: 2, updatedAt: this.height });
        this.open.set(signer, Math.max(0, (this.open.get(signer) ?? 1) - 1));
        return { ok: true };
      }
      return no("unknown_function");
    }
    if (program === CARDS_PROGRAM) {
      const shown = lit(inputs[0]);
      if (typeof shown !== "boolean") return no("bad_input");
      const name = this.nameOf(signer);
      if (name === null) return no("no_name");
      const key = must(nameMappingKey(name), "name");
      const card = this.cards.get(key);
      if (fn === ISSUE) {
        if (card && card.holder === signer) return no("already_issued");
        this.height++;
        this.cards.set(key, { holder: signer, issuedAt: this.height, shown });
        return { ok: true };
      }
      if (fn === SET_SHOWN) {
        if (!card || card.holder !== signer) return no("no_card");
        if (card.shown === shown) return no("already_so");
        this.height++;
        this.cards.set(key, { ...card, shown });
        return { ok: true };
      }
      return no("unknown_function");
    }
    return no("unknown_program");
  }

  // Answering the explorer

  /** The JSON value the explorer would answer for `path` (null when nothing is there). */
  serve(path: string): unknown {
    if (this.overrides.has(path)) return this.overrides.get(path);
    const block = sampleBlockAnswer(path, this.height, this.nowSeconds);
    if (block !== undefined) return block;
    if (path === "block/height/latest") return this.height;
    const tx = /^transaction\/confirmed\/(at1[a-z0-9]+)$/.exec(path);
    if (tx) {
      const s = this.transactions.get(tx[1] as string);
      return s ? { status: s, type: "execute" } : null;
    }
    const prog = /^program\/([a-z0-9_]+\.aleo)(\/latest_edition)?$/.exec(path);
    if (prog) {
      const p = this.programs[prog[1] as string];
      if (!p) return null;
      return prog[2] ? p.edition : p.text;
    }
    const names = this.base(NAMES_PROGRAM);
    const listings = this.base(LISTINGS_PROGRAM);
    const cards = this.base(CARDS_PROGRAM);
    if (path.startsWith(names)) return this.serveNames(path.slice(names.length));
    if (path.startsWith(listings)) return this.serveListings(path.slice(listings.length));
    if (path.startsWith(cards)) return this.serveCards(path.slice(cards.length));
    return null;
  }

  private byKey(key: string): [string, NameEntry] | null {
    for (const [n, e] of this.names) {
      const k = nameMappingKey(n);
      if (k.ok && k.value === key) return [n, e];
    }
    return null;
  }

  private serveNames(rest: string): unknown {
    const [mapping, key] = split(rest);
    if (mapping === "owner_of") return this.byKey(key)?.[1].owner ?? null;
    if (mapping === "info") {
      const e = this.byKey(key)?.[1];
      return e ? struct({ kind: `${ACCOUNT_KINDS.byKey(e.kind)?.code ?? 0}u8`, field_of_work: `${e.field}u8`, registered_at: `${e.registeredAt}u32` }) : null;
    }
    if (mapping === "reserved_for") {
      for (const [n, account] of this.keptFor) {
        const k = nameMappingKey(n);
        if (k.ok && k.value === key) return account;
      }
      return null;
    }
    if (mapping === "name_of") {
      const n = this.nameOf(key);
      return n === null ? null : must(nameMappingKey(n), "name");
    }
    return null;
  }

  private serveListings(rest: string): unknown {
    const [mapping, key] = split(rest);
    switch (mapping) {
      case "listings": {
        const l = this.listings.get(key);
        if (!l) return null;
        return struct({
          business: must(nameInput(l.name), "name"),
          business_key: must(nameMappingKey(l.name), "name"),
          poster: l.poster,
          field_of_work: `${l.field}u8`,
          taking_clients: String(l.taking),
          listed_at: `${l.listedAt}u32`,
          updated_at: `${l.updatedAt}u32`,
          status: `${l.status}u8`,
        });
      }
      case "bodies":
        return this.listings.get(key)?.body ?? null;
      case "board_count":
        return key === "0u8" && this.board.length > 0 ? `${this.board.length}u32` : null;
      case "board_at": {
        const k = this.board[Number.parseInt(key, 10)];
        return k === undefined ? null : keyStruct(this.listings.get(k) as ListingEntry, k);
      }
      case "field_count": {
        const list = this.byField.get(Number.parseInt(key, 10));
        return list && list.length > 0 ? `${list.length}u32` : null;
      }
      case "field_at": {
        for (const [field, list] of this.byField) {
          for (const [i, k] of list.entries()) if (listingFieldSlotText(field, i) === key) return keyStruct(this.listings.get(k) as ListingEntry, k);
        }
        return null;
      }
      case "business_count": {
        const list = this.byBusiness.get(key);
        return list && list.length > 0 ? `${list.length}u32` : null;
      }
      case "business_at": {
        for (const [poster, ids] of this.byBusiness) {
          for (const [i, id] of ids.entries()) if (listingBusinessSlotText(poster, i) === key) return `${id}field`;
        }
        return null;
      }
      case "open_count": {
        const n = this.open.get(key);
        return n === undefined ? null : `${n}u32`;
      }
      case "settings": {
        const v = this.settings.get(Number.parseInt(key, 10));
        return v === undefined ? null : `${v}u64`;
      }
      default:
        return null;
    }
  }

  private serveCards(rest: string): unknown {
    const [mapping, key] = split(rest);
    if (mapping !== "cards") return null;
    const c = this.cards.get(key);
    return c ? struct({ holder: c.holder, issued_at: `${c.issuedAt}u32`, shown: String(c.shown) }) : null;
  }

  /** An explorer over this state, and the context to read it by. */
  context(): ChainContext & { explorer: Explorer } {
    const base = `${NETWORKS.testnet.explorerBase}/`;
    const fetch: FetchLike = async (url, init) => {
      const path = decodeURIComponent(url.startsWith(base) ? url.slice(base.length) : url);
      this.asked.push(path);
      if (this.delayMs > 0) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, this.delayMs);
          init.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      }
      const status = this.statuses.get(path);
      if (status !== undefined) return new Response(JSON.stringify({ message: "scripted" }), { status, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify(this.serve(path)), { status: 200, headers: { "content-type": "application/json" } });
    };
    const explorer = createExplorer({ network: NETWORKS.testnet, fetch, random: () => 0.5, maxAttempts: 1, cacheMs: { mapping: 0, height: 0 } });
    return { explorer, table: this.table };
  }
}

function split(rest: string): [string, string] {
  const slash = rest.indexOf("/");
  return slash < 0 ? [rest, ""] : [rest.slice(0, slash), rest.slice(slash + 1)];
}

function keyStruct(l: ListingEntry, keyText: string): string {
  const id = /id: ([0-9]+)field/.exec(keyText)?.[1] ?? "0";
  return struct({ poster: l.poster, id: `${id}field` });
}

/** A body as the program's `Body` struct: its length and 48 fields, through chain's own packing. */
export function bodyText(bytes: Uint8Array): string {
  const packed = must(packBytes(bytes, 48), "body");
  return struct({ length: `${packed.length}u16`, words: `[${packed.fields.map((f) => `${f}field`).join(", ")}]` });
}

// The sample directory: listings from five businesses, with one of each case the directory must
// handle (words that cannot be read, a name no longer held in its field, a withdrawn and a removed
// listing), and cards: shown, hidden, and one an earlier holder of the name left.

/** Five valid Aleo addresses that belong to nobody this app knows. */
export const SAMPLE_ACCOUNTS = [
  "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px",
  "aleo1lqmly7ez2k48ajf5hs92ulphaqr05qm4n8qwzj8v0yprmasgpqgsez59gg",
  "aleo1g8686979e8cc0fs0hyqcqjrpjde4np3yx40duhkqu0l70xlyuqxq8aela6",
  "aleo1ncruukxn5w0rk5hk657y8pheajyhzz2e757p08sc9cn2ygts0yzqjzs37e",
  "aleo1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3ljyzc",
] as const;

const [CEDAR, HARBOR, VALLEY, CLINIC, MILL] = SAMPLE_ACCOUNTS;

/** The sample's height now. */
export const SAMPLE_HEIGHT = 16_000_000;
const DAY = 28_800;

type Line = [name: string, poster: string, headline: string, area: string, ago: number, extra?: { taking?: boolean; status?: 1 | 2 | 3; broken?: boolean }];

const LINES: readonly Line[] = [
  ["sample-cedar-roofing", CEDAR, "Sample: cedar shake and metal roofs, repairs and new", "Bend and Redmond, Oregon", 60 * DAY],
  ["sample-harbor-cafe", HARBOR, "Sample: breakfast and lunch catering for small events", "Astoria, Oregon", 55 * DAY],
  ["sample-valley-farms", VALLEY, "Sample: orchard pruning and harvest help", "Hood River, Oregon", 50 * DAY, { taking: false }],
  ["sample-old-mill", MILL, "Sample: rough-sawn lumber cut to order", "Coos Bay, Oregon", 45 * DAY],
  ["sample-north-clinic", CLINIC, "Sample: home care visits for older adults", "Tacoma, Washington", 40 * DAY],
  ["sample-cedar-roofing", CEDAR, "Sample: gutter cleaning and repair", "Bend, Oregon", 35 * DAY, { status: 2 }],
  ["sample-harbor-cafe", HARBOR, "Sample: wedding cakes and dessert tables", "Seaside, Oregon", 30 * DAY, { broken: true }],
  ["sample-valley-farms", VALLEY, "Sample: farm stand produce boxes", "Hood River, Oregon", 25 * DAY, { status: 3 }],
  ["sample-north-clinic", CLINIC, "Sample: medication reminders and errands", "Olympia, Washington", 20 * DAY, { taking: false }],
  ["sample-cedar-roofing", CEDAR, "Sample: skylight installs and flashing repair", "Sisters, Oregon", 14 * DAY],
  ["sample-harbor-cafe", HARBOR, "Sample: boxed lunches for work crews", "Warrenton, Oregon", 9 * DAY],
  ["sample-valley-farms", VALLEY, "Sample: irrigation checks before the season", "The Dalles, Oregon", 6 * DAY],
  ["sample-north-clinic", CLINIC, "Sample: overnight respite care", "Tacoma, Washington", 3 * DAY],
  ["sample-cedar-roofing", CEDAR, "Sample: free roof checks after a storm", "Bend, Oregon", 2 * DAY],
  ["sample-harbor-cafe", HARBOR, "Sample: coffee cart for markets and fairs", "Astoria, Oregon", DAY],
];

const DESCRIPTION = (headline: string) =>
  `This is a sample listing, made up to show how the directory reads. ${headline}.\n\nNothing here is on the network, and no business is behind it.`;

/** The account whose own listings and card the sample shows when the account has no linked Shield account. */
export const SAMPLE_BUSINESS = CEDAR;
export const SAMPLE_BUSINESS_NAME = "sample-cedar-roofing";

/** A sample listing id from a small number, so samples are easy to tell apart. */
export const sampleListingId = (n: number): bigint => (BigInt(n) << 200n) | 0x5a5a5an;

/** The sample directory, as state. */
export async function sampleDirectory(options: FakeOptions = {}): Promise<FakeDirectory> {
  const d = new FakeDirectory({ height: SAMPLE_HEIGHT, ...options });
  d.register("sample-cedar-roofing", CEDAR, "business", "roofing", SAMPLE_HEIGHT - 400 * DAY);
  d.register("sample-harbor-cafe", HARBOR, "business", "catering", SAMPLE_HEIGHT - 200 * DAY);
  d.register("sample-valley-farms", VALLEY, "business", "farming", SAMPLE_HEIGHT - 120 * DAY);
  d.register("sample-north-clinic", CLINIC, "business", "home-care", SAMPLE_HEIGHT - 90 * DAY);
  d.register("sample-old-mill", MILL, "business", "carpentry", SAMPLE_HEIGHT - 300 * DAY);
  for (const [i, [name, poster, headline, area, ago, extra]] of LINES.entries()) {
    const key = await d.put(poster, name, sampleListingId(i + 1), { headline, area, description: DESCRIPTION(headline.replace(/^Sample: /, "")) }, {
      listedAt: SAMPLE_HEIGHT - ago,
      ...(extra?.taking !== undefined ? { taking: extra.taking } : {}),
      ...(extra?.status ? { status: extra.status } : {}),
    });
    if (extra?.broken) d.overrides.set(`${d.base(LISTINGS_PROGRAM)}bodies/${key}`, bodyText(new Uint8Array([0x00, 0x09, 0x01, 0x02])));
  }
  // The old mill's name was released and taken again in another field: its listing stays under the old one, so it is hidden.
  d.hop("sample-old-mill", MILL, "masonry");
  d.issueCard("sample-cedar-roofing", CEDAR, true, SAMPLE_HEIGHT - 380 * DAY);
  d.issueCard("sample-harbor-cafe", HARBOR, true, SAMPLE_HEIGHT - 190 * DAY);
  d.issueCard("sample-valley-farms", VALLEY, false, SAMPLE_HEIGHT - 100 * DAY);
  // An earlier holder's card: the clinic's name card was issued by another account.
  d.issueCard("sample-north-clinic", MILL, true, SAMPLE_HEIGHT - 500 * DAY);
  return d;
}

/** The sample directory, ready to read. */
export async function sampleChain(options: FakeOptions = {}): Promise<ChainContext> {
  return (await sampleDirectory(options)).context();
}
