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
//   blocked     this side blocked the other: nothing of theirs is taken
//
// Every event not in the table below is refused. In particular a hello that
// arrives once the two are connected is refused, not taken as a new start: a
// fresh key arriving in an old conversation is what someone posing as the
// other side would send.
// ---------------------------------------------------------------------------

import { type Result, fail, ok } from "./result";

export type HelloState =
  | { readonly status: "stranger" }
  | { readonly status: "requested"; readonly by: "me" | "them" }
  | { readonly status: "connected" }
  | { readonly status: "blocked" };

export type HelloStatus = HelloState["status"];

export const HELLO_EVENTS = ["my_hello", "their_hello", "decline", "block", "unblock"] as const;
export type HelloEvent = (typeof HELLO_EVENTS)[number];

export const STRANGER: HelloState = { status: "stranger" };
export const CONNECTED: HelloState = { status: "connected" };
export const BLOCKED: HelloState = { status: "blocked" };
const REQUESTED_BY_ME: HelloState = { status: "requested", by: "me" };
const REQUESTED_BY_THEM: HelloState = { status: "requested", by: "them" };

/** The states a test or a screen can list, one per row of the table. */
export const HELLO_STATES: readonly HelloState[] = [STRANGER, REQUESTED_BY_ME, REQUESTED_BY_THEM, CONNECTED, BLOCKED];

const keyOf = (s: HelloState): string => (s.status === "requested" ? `requested_by_${s.by}` : s.status);

/**
 * The whole machine. A missing entry is a refused event.
 *
 * | From                | my_hello  | their_hello         | decline  | block   | unblock  |
 * |---------------------|-----------|---------------------|----------|---------|----------|
 * | stranger            | req. (me) | req. (them)         |          | blocked |          |
 * | requested (me)      |           | connected           |          | blocked |          |
 * | requested (them)    | connected | requested (them)    | stranger | blocked |          |
 * | connected           |           |                     |          | blocked |          |
 * | blocked             |           | blocked (swallowed) |          |         | stranger |
 */
const TABLE: Readonly<Record<string, Partial<Record<HelloEvent, HelloState>>>> = {
  stranger: { my_hello: REQUESTED_BY_ME, their_hello: REQUESTED_BY_THEM, block: BLOCKED },
  requested_by_me: { their_hello: CONNECTED, block: BLOCKED },
  requested_by_them: { my_hello: CONNECTED, their_hello: REQUESTED_BY_THEM, decline: STRANGER, block: BLOCKED },
  connected: { block: BLOCKED },
  blocked: { their_hello: BLOCKED, unblock: STRANGER },
};

export function helloStep(state: HelloState, event: HelloEvent): Result<HelloState, "illegal_transition"> {
  const next = TABLE[keyOf(state)]?.[event];
  return next ? ok(next) : fail("illegal_transition");
}

export function isHelloState(raw: unknown): raw is HelloState {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  const keys = Object.keys(r).sort().join(",");
  if (r.status === "requested") return keys === "by,status" && (r.by === "me" || r.by === "them");
  return keys === "status" && (r.status === "stranger" || r.status === "connected" || r.status === "blocked");
}
