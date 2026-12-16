// Both state machines, table-driven: every state against every event, legal and illegal.
import { describe, expect, it } from "vitest";
import {
  ACCEPTANCE_RECORDS,
  ACCEPTED_FROM,
  APPLICATION_ACTIONS,
  type AcceptanceRecord,
  APPLICATION_STATES,
  type ApplicationAction,
  type ApplicationRole,
  type ApplicationState,
  FINAL_APPLICATION_STATES,
  applicationStep,
} from "./application_flow";
import { HELLO_EVENTS, HELLO_STATES, type HelloEvent, type HelloState, helloStep, isHelloState } from "./hello";

const name = (s: HelloState): string =>
  s.status === "blocked" ? `blocked(${name(s.was)})` : s.status === "requested" ? `requested(${s.by})` : s.status;

describe("the hello handshake", () => {
  // Every legal move. Everything else must be refused.
  const OPEN: Record<string, Partial<Record<HelloEvent, string>>> = {
    stranger: { my_hello: "requested(me)", their_hello: "requested(them)" },
    "requested(me)": { their_hello: "connected" },
    "requested(them)": { my_hello: "connected", their_hello: "requested(them)", decline: "stranger" },
    connected: {},
  };
  const LEGAL: Record<string, Partial<Record<HelloEvent, string>>> = {};
  for (const [from, moves] of Object.entries(OPEN)) {
    LEGAL[from] = { ...moves, block: `blocked(${from})` };
    // Blocked: their hellos are swallowed, and unblocking goes back to where the block was made.
    LEGAL[`blocked(${from})`] = { their_hello: `blocked(${from})`, unblock: from };
  }

  const cases = HELLO_STATES.flatMap((state) => HELLO_EVENTS.map((event) => [name(state), event, state, LEGAL[name(state)]?.[event] ?? "refused"] as const));

  it("covers all 40 pairs: four open states, each also blocked, and five events", () => {
    expect(HELLO_STATES).toHaveLength(8);
    expect(cases).toHaveLength(40);
  });

  it.each(cases)("%s + %s -> %s", (_, event, state, expected) => {
    const r = helloStep(state, event);
    expect(r.ok ? name(r.value) : "refused").toBe(expected);
  });

  it("refuses a hello once connected: a new key does not restart a conversation, even after a block and an unblock", () => {
    expect(helloStep({ status: "connected" }, "their_hello")).toEqual({ ok: false, reason: "illegal_transition" });
    const blocked = helloStep({ status: "connected" }, "block");
    const back = blocked.ok ? helloStep(blocked.value, "unblock") : blocked;
    expect(back).toEqual({ ok: true, value: { status: "connected" } });
  });

  it("refuses an event that is not one, even a name every object has", () => {
    for (const state of HELLO_STATES)
      for (const event of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf", ""])
        expect(helloStep(state, event as HelloEvent)).toEqual({ ok: false, reason: "illegal_transition" });
  });

  it("reads back only the states it makes", () => {
    for (const s of HELLO_STATES) expect(isHelloState(JSON.parse(JSON.stringify(s)))).toBe(true);
    for (const v of [
      null,
      {},
      [],
      { status: "requested" },
      { status: "requested", by: "you" },
      { status: "connected", by: "me" },
      { status: "friends" },
      { status: "blocked" },
      { status: "blocked", was: { status: "blocked", was: { status: "stranger" } } },
      { status: "blocked", was: { status: "stranger" }, extra: 1 },
    ])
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

  it("covers every state, action and role: 9 x 7 x 2", () => {
    expect(cases).toHaveLength(126);
    expect(cases.filter((c) => c[3] !== "refused")).toHaveLength(Object.keys(LEGAL).length);
  });

  it.each(cases)("%s + %s by %s -> %s", (state, action, by, expected) => {
    const r = applicationStep(state, { action: action as ApplicationAction, by });
    expect(r.ok ? r.value : "refused").toBe(expected);
  });

  it("no message leaves a final state", () => {
    for (const state of FINAL_APPLICATION_STATES)
      for (const action of APPLICATION_ACTIONS) for (const by of ROLES) expect(applicationStep(state, { action, by }).ok).toBe(false);
  });

  it("only the applicant sends, accepts and withdraws; only the business answers, invites, offers and closes", () => {
    for (const state of APPLICATION_STATES) {
      for (const action of ["send", "withdraw"] as const) expect(applicationStep(state, { action, by: "business" }).ok).toBe(false);
      for (const action of ["seen", "interview", "offer", "close"] as const) expect(applicationStep(state, { action, by: "applicant" }).ok).toBe(false);
    }
  });

  it("no message accepts: there is no accept action", () => {
    expect(APPLICATION_ACTIONS).not.toContain("accept");
    for (const state of APPLICATION_STATES)
      for (const by of ROLES) expect(applicationStep(state, { action: "accept" as ApplicationAction, by })).toEqual({ ok: false, reason: "illegal_transition" });
  });

  describe("reaches accepted from a record read on chain", () => {
    const RECORDS: AcceptanceRecord[] = ["ReviewTicket", "JobAccepted"];
    // Legal: the acceptor reads its ticket, the business its JobAccepted, from any state but the draft.
    const recordCases = APPLICATION_STATES.flatMap((state) =>
      RECORDS.flatMap((record) =>
        ROLES.map((side) => {
          const mine = (side === "applicant" && record === "ReviewTicket") || (side === "business" && record === "JobAccepted");
          return [state, record, side, mine && state !== "drafted" ? "accepted" : "refused"] as const;
        }),
      ),
    );

    it("covers every state, record and side: 9 x 2 x 2", () => {
      expect(recordCases).toHaveLength(36);
      expect(recordCases.filter((c) => c[3] === "accepted")).toHaveLength(16);
      expect(ACCEPTANCE_RECORDS).toEqual({ applicant: "ReviewTicket", business: "JobAccepted" });
      expect([...ACCEPTED_FROM].sort()).toEqual(APPLICATION_STATES.filter((s) => s !== "drafted").sort());
    });

    it.each(recordCases)("%s + %s read by the %s -> %s", (state, record, side, expected) => {
      const r = applicationStep(state, { record, side });
      expect(r.ok ? r.value : "refused").toBe(expected);
    });

    it("a final state moves to accepted when the record is read, since a message cannot undo the chain; reading again changes nothing", () => {
      for (const state of FINAL_APPLICATION_STATES) expect(applicationStep(state, { record: "JobAccepted", side: "business" })).toEqual({ ok: true, value: "accepted" });
      expect(applicationStep("accepted", { record: "ReviewTicket", side: "applicant" })).toEqual({ ok: true, value: "accepted" });
    });

    it("refuses a record or a side that is not one, even a name every object has", () => {
      for (const state of APPLICATION_STATES) {
        for (const side of ["constructor", "toString", "__proto__", "hasOwnProperty", ""]) expect(applicationStep(state, { record: "ReviewTicket", side: side as ApplicationRole }).ok).toBe(false);
        for (const record of ["Accepted", "JobOffer", "OfferCopy", "", "toString"]) expect(applicationStep(state, { record: record as AcceptanceRecord, side: "applicant" }).ok).toBe(false);
      }
    });
  });
});
