// Both state machines, table-driven: every state against every event, legal and illegal.
import { describe, expect, it } from "vitest";
import {
  APPLICATION_ACTIONS,
  APPLICATION_STATES,
  type ApplicationAction,
  type ApplicationRole,
  type ApplicationState,
  FINAL_APPLICATION_STATES,
  applicationStep,
} from "./application_flow";
import { HELLO_EVENTS, HELLO_STATES, type HelloEvent, type HelloState, helloStep, isHelloState } from "./hello";

const name = (s: HelloState) => (s.status === "requested" ? `requested(${s.by})` : s.status);

describe("the hello handshake", () => {
  // Every legal move. Everything else must be refused.
  const LEGAL: Record<string, Partial<Record<HelloEvent, string>>> = {
    stranger: { my_hello: "requested(me)", their_hello: "requested(them)", block: "blocked" },
    "requested(me)": { their_hello: "connected", block: "blocked" },
    "requested(them)": { my_hello: "connected", their_hello: "requested(them)", decline: "stranger", block: "blocked" },
    connected: { block: "blocked" },
    blocked: { their_hello: "blocked", unblock: "stranger" },
  };

  const cases = HELLO_STATES.flatMap((state) => HELLO_EVENTS.map((event) => [name(state), event, state, LEGAL[name(state)]?.[event] ?? "refused"] as const));

  it("covers all 25 pairs", () => {
    expect(cases).toHaveLength(25);
  });

  it.each(cases)("%s + %s -> %s", (_, event, state, expected) => {
    const r = helloStep(state, event);
    expect(r.ok ? name(r.value) : "refused").toBe(expected);
  });

  it("refuses a hello once connected: a new key does not restart a conversation", () => {
    expect(helloStep({ status: "connected" }, "their_hello")).toEqual({ ok: false, reason: "illegal_transition" });
  });

  it("reads back only the states it makes", () => {
    for (const s of HELLO_STATES) expect(isHelloState(JSON.parse(JSON.stringify(s)))).toBe(true);
    for (const v of [null, {}, { status: "requested" }, { status: "requested", by: "you" }, { status: "connected", by: "me" }, { status: "friends" }])
      expect(isHelloState(v)).toBe(false);
  });
});

describe("an application", () => {
  const LEGAL: Record<string, ApplicationState> = {
    "drafted send applicant": "sent",
    "sent seen business": "seen",
    "sent interview business": "interview",
    "seen interview business": "interview",
    "interview interview business": "interview",
    "sent offer business": "offered",
    "seen offer business": "offered",
    "interview offer business": "offered",
    "offered offer business": "offered",
    "offered accept applicant": "accepted",
    "sent decline business": "declined",
    "seen decline business": "declined",
    "interview decline business": "declined",
    "offered decline business": "declined",
    "interview decline applicant": "declined",
    "offered decline applicant": "declined",
    "sent withdraw applicant": "withdrawn",
    "seen withdraw applicant": "withdrawn",
    "interview withdraw applicant": "withdrawn",
    "offered withdraw applicant": "withdrawn",
    "sent close business": "closed",
    "seen close business": "closed",
    "interview close business": "closed",
    "offered close business": "closed",
  };

  const ROLES: ApplicationRole[] = ["applicant", "business"];
  const cases = APPLICATION_STATES.flatMap((state) =>
    APPLICATION_ACTIONS.flatMap((action) => ROLES.map((by) => [state, action, by, LEGAL[`${state} ${action} ${by}`] ?? "refused"] as const)),
  );

  it("covers every state, action and role: 9 x 8 x 2", () => {
    expect(cases).toHaveLength(144);
    expect(cases.filter((c) => c[3] !== "refused")).toHaveLength(Object.keys(LEGAL).length);
  });

  it.each(cases)("%s + %s by %s -> %s", (state, action, by, expected) => {
    const r = applicationStep(state, { action: action as ApplicationAction, by });
    expect(r.ok ? r.value : "refused").toBe(expected);
  });

  it("nothing leaves a final state", () => {
    for (const state of FINAL_APPLICATION_STATES)
      for (const action of APPLICATION_ACTIONS) for (const by of ROLES) expect(applicationStep(state, { action, by }).ok).toBe(false);
  });

  it("only the applicant sends, accepts and withdraws; only the business answers, invites, offers and closes", () => {
    for (const state of APPLICATION_STATES) {
      for (const action of ["send", "accept", "withdraw"] as const) expect(applicationStep(state, { action, by: "business" }).ok).toBe(false);
      for (const action of ["seen", "interview", "offer", "close"] as const) expect(applicationStep(state, { action, by: "applicant" }).ok).toBe(false);
    }
  });
});
