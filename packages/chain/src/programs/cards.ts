// The cards program: the card each account gets, shown on its profile (its section in
// programs/README.md). Its functions (from the function table), an input builder per function,
// and a reader of one card by name.
//
// A card is one public entry under a name's key: the account that issued it, the height it was
// issued at and whether its holder shows it. Neither function takes a name: each reads the
// caller's own name from the names program in its on-chain code. Nothing here counts anything an
// account does.

import type { ReadOptions } from "../explorer";
import { FUNCTIONS } from "../function_table";
import { CARDS_PROGRAM, NAMES_PROGRAM } from "../program_names";
import { type Result, fail, ok } from "../result";
import type { AleoValue } from "../value";
import { type Call, type ChainContext, type MappingSpec, type ReaderResult, addressIn, exactStruct, readMapping, smallIn } from "./binding";
import type { NameCheck } from "./jobs";
import { keyLiteral, nameMappingKey } from "./name_key";

/** Every function of the cards program, from the function table. Both take one public input. */
export const CARDS_FUNCTIONS = FUNCTIONS[CARDS_PROGRAM];

export type CardsFunction = keyof typeof CARDS_FUNCTIONS;
export type CardsCall = Call<typeof CARDS_PROGRAM, CardsFunction>;

/** The cards program's one mapping, key and value types as the program declares them. */
export const CARDS_MAPPINGS = {
  cards: { key: "field", value: "Card" },
} as const satisfies Record<string, MappingSpec>;

/** The program's struct: each member's name and Leo type, in the order the program declares them. */
export const CARD_STRUCT = { holder: "address", issued_at: "u32", shown: "bool" } as const;

const CARD_MEMBERS = Object.keys(CARD_STRUCT) as (keyof typeof CARD_STRUCT)[];

const call = (fn: CardsFunction, inputs: string[]): CardsCall => ({ program: CARDS_PROGRAM, function: fn, inputs });

/**
 * `issue(shown)`: the signer's card, for the name it holds now. On chain only: a signer with no
 * name, or one that already holds the card for its name. A card an earlier holder of the name
 * left is replaced.
 */
export function issueCardInputs(shown: boolean): Result<CardsCall, "bad_shown"> {
  return typeof shown === "boolean" ? ok(call("issue", [String(shown)])) : fail("bad_shown");
}

/** `set_shown(shown)`: show or hide the signer's card. On chain only: no name, a card that is not the signer's, a card already as asked. */
export function setCardShownInputs(shown: boolean): Result<CardsCall, "bad_shown"> {
  return typeof shown === "boolean" ? ok(call("set_shown", [String(shown)])) : fail("bad_shown");
}

export type CardParts = {
  readonly holder: string;
  readonly issuedAt: number;
  readonly shown: boolean;
};

export type ChainCard = CardParts & {
  /** `held` while `owner_of[key]` is the card's holder; `not_held` once it is not (draw nothing); `unchecked` when the names program could not be read. */
  readonly holderName: NameCheck;
};

/** A `Card` value, strictly: the three members and nothing else, each of its type. */
export function decodeCardValue(value: AleoValue): Result<CardParts, string> {
  const s = exactStruct(value, CARD_MEMBERS);
  if (!s.ok) return s;
  const holder = addressIn(s.value.holder);
  const issuedAt = smallIn(s.value.issued_at, "u32");
  const shown = s.value.shown;
  if (holder === null || issuedAt === null) return fail("wrong_type");
  if (shown === undefined || shown.kind !== "literal" || shown.literal.type !== "bool" || shown.visibility !== undefined) return fail("wrong_type");
  return ok({ holder, issuedAt, shown: shown.literal.value });
}

async function withHolder(context: ChainContext, key: Result<string, string>, card: CardParts, options?: ReadOptions): Promise<ChainCard> {
  const owner = await readMapping(context, NAMES_PROGRAM, "owner_of", key, (v) => {
    const a = addressIn(v);
    return a === null ? fail("not_an_address") : ok(a);
  }, options);
  if (!owner.ok) return { ...card, holderName: "unchecked" };
  return { ...card, holderName: owner.value === card.holder ? "held" : "not_held" };
}

/**
 * The card under a name, or null when none was issued, with whether its holder still owns the
 * name. The app draws a card only when it is `shown` and `held`.
 */
export async function readCard(context: ChainContext, name: string, options?: ReadOptions): Promise<ReaderResult<ChainCard | null, "bad_name">> {
  const key = nameMappingKey(name);
  const r = await readMapping(context, CARDS_PROGRAM, "cards", key.ok ? key : fail("bad_name" as const), decodeCardValue, options);
  if (!r.ok) return r;
  if (r.value === null) return ok(null);
  return ok(await withHolder(context, key, r.value, options));
}

/** The card under a name's key, for a key the caller already holds (the signer's own, from `readNameOf`). */
export async function readCardByKey(context: ChainContext, key: bigint, options?: ReadOptions): Promise<ReaderResult<ChainCard | null, "bad_key">> {
  const k = keyLiteral(key);
  const r = await readMapping(context, CARDS_PROGRAM, "cards", k, decodeCardValue, options);
  if (!r.ok) return r;
  if (r.value === null) return ok(null);
  return ok(await withHolder(context, k, r.value, options));
}
