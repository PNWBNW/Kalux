// ---------------------------------------------------------------------------
// The hello handshake between two accounts that have not talked before.
//
// Each side sends a hello: its name, its kind of account and a fresh public
// key. Once both hellos are in, each side agrees the same pair key from its
// own private key and the other's public one, and the two are connected.
//
//   stranger    no hello either way
//   requested   one hello is in; `by` says whose
//   connected   both are in
//   blocked     this side blocked the other: nothing of theirs is taken.
//               `was` is the state the block was made from, and unblocking
//               goes back to it, so a connected pair is still connected (and
//               its pair key still the one in use) after an unblock.
//
// Every event not in the table below is refused. In particular a hello that
// arrives once the two are connected is refused, not taken as a new start: a
// fresh key arriving in an old conversation is what someone posing as the
// other side would send. Blocking and unblocking never make a connected pair
// strangers again, so they cannot open that door either.
// ---------------------------------------------------------------------------

import { type Result, fail, ok } from "./result";

/** A state that is not blocked. */
export type OpenHelloState =
  | { readonly status: "stranger" }
  | { readonly status: "requested"; readonly by: "me" | "them" }
  | { readonly status: "connected" };

export type HelloState = OpenHelloState | { readonly status: "blocked"; readonly was: OpenHelloState };

export type HelloStatus = HelloState["status"];

export const HELLO_EVENTS = ["my_hello", "their_hello", "decline", "block", "unblock"] as const;
export type HelloEvent = (typeof HELLO_EVENTS)[number];

export const STRANGER: OpenHelloState = { status: "stranger" };
export const CONNECTED: OpenHelloState = { status: "connected" };
const REQUESTED_BY_ME: OpenHelloState = { status: "requested", by: "me" };
const REQUESTED_BY_THEM: OpenHelloState = { status: "requested", by: "them" };

/** The state after blocking from `was`. */
export const blockedFrom = (was: OpenHelloState): HelloState => ({ status: "blocked", was });

const OPEN_STATES: readonly OpenHelloState[] = [STRANGER, REQUESTED_BY_ME, REQUESTED_BY_THEM, CONNECTED];

/** Every state, one per row of the table: the four open ones, then each of them blocked. */
export const HELLO_STATES: readonly HelloState[] = [...OPEN_STATES, ...OPEN_STATES.map(blockedFrom)];

const keyOf = (s: OpenHelloState): string => (s.status === "requested" ? `requested_by_${s.by}` : s.status);

/**
 * The open states' moves. Blocking and unblocking are the same from every
 * state and are handled in `helloStep`. A missing entry is a refused event.
 *
 * | From                | my_hello  | their_hello         | decline  | block           | unblock  |
 * |---------------------|-----------|---------------------|----------|-----------------|----------|
 * | stranger            | req. (me) | req. (them)         |          | blocked         |          |
 * | requested (me)      |           | connected           |          | blocked         |          |
 * | requested (them)    | connected | requested (them)    | stranger | blocked         |          |
 * | connected           |           |                     |          | blocked         |          |
 * | blocked (was X)     |           | blocked (swallowed) |          |                 | X        |
 */
const OPEN_TABLE: ReadonlyMap<string, ReadonlyMap<HelloEvent, OpenHelloState>> = new Map([
  ["stranger", new Map<HelloEvent, OpenHelloState>([["my_hello", REQUESTED_BY_ME], ["their_hello", REQUESTED_BY_THEM]])],
  ["requested_by_me", new Map<HelloEvent, OpenHelloState>([["their_hello", CONNECTED]])],
  ["requested_by_them", new Map<HelloEvent, OpenHelloState>([["my_hello", CONNECTED], ["their_hello", REQUESTED_BY_THEM], ["decline", STRANGER]])],
  ["connected", new Map<HelloEvent, OpenHelloState>()],
]);

export const isHelloEvent = (v: unknown): v is HelloEvent => typeof v === "string" && (HELLO_EVENTS as readonly string[]).includes(v);

export function helloStep(state: HelloState, event: HelloEvent): Result<HelloState, "illegal_transition"> {
  if (!isHelloEvent(event)) return fail("illegal_transition");
  if (state.status === "blocked") {
    if (event === "their_hello") return ok(state);
    if (event === "unblock") return ok(state.was);
    return fail("illegal_transition");
  }
  if (event === "block") return ok(blockedFrom(state));
  const next = OPEN_TABLE.get(keyOf(state))?.get(event);
  return next ? ok(next) : fail("illegal_transition");
}

function isOpenHelloState(raw: unknown): raw is OpenHelloState {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  const keys = Object.keys(r).sort().join(",");
  if (r.status === "requested") return keys === "by,status" && (r.by === "me" || r.by === "them");
  return keys === "status" && (r.status === "stranger" || r.status === "connected");
}

export function isHelloState(raw: unknown): raw is HelloState {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  if (r.status === "blocked") return Object.keys(r).sort().join(",") === "status,was" && isOpenHelloState(r.was);
  return isOpenHelloState(raw);
}
