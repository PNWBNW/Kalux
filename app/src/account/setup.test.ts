import { type Name, readCollection } from "@kalux/core";
import { describe, expect, it } from "vitest";
import { DOOR_ORDER, doorFrom, kindOfRole, roleFitsKind } from "./doors";
import {
  NEW_SETUP,
  PLACE_PATHS,
  SETUP_COLLECTION,
  SETUP_PATH,
  type SetupFacts,
  type SetupRecord,
  chooseRecovery,
  isUnfinished,
  linkWallet,
  placeRedirect,
  putOffName,
  putOffWallet,
  readSetupRecord,
  resumeSetup,
  setupRedirect,
  setupStep,
} from "./setup";
import { ADDRESS_A } from "./test_support";

// The setup state machine: door, account, recovery, wallet, name, done; and an unfinished account
// kept on setup once the names program is live.

const NAME = "orchard-crew" as Name;

function facts(over: Partial<SetupFacts> = {}): SetupFacts {
  return { door: "worker", setup: NEW_SETUP, profile: { name: null, fieldOfWork: "none" }, namesOpen: false, ...over };
}

function apply(setup: SetupRecord, move: { ok: boolean; setup?: SetupRecord; reason?: string }): SetupRecord {
  expect(move.ok, move.reason).toBe(true);
  return move.setup as SetupRecord;
}

describe("the doors", () => {
  it("asks the three in one fixed order, and the door decides the vault role and the kind on chain", () => {
    expect(DOOR_ORDER).toEqual(["worker", "business", "customer"]);
    expect(DOOR_ORDER.map(kindOfRole)).toEqual(["person", "business", "person"]);
    expect(roleFitsKind("worker", "person")).toBe(true);
    expect(roleFitsKind("customer", "business")).toBe(false);
    expect(roleFitsKind("business", "person")).toBe(false);
  });

  it("takes only a role from outside", () => {
    expect(doorFrom("business")).toBe("business");
    for (const bad of ["Business", "admin", "", null, 3, {}]) expect(doorFrom(bad)).toBeNull();
  });
});

describe("the steps in order", () => {
  it("starts at the door, then the account", () => {
    expect(setupStep(facts({ door: null, setup: null, profile: null }))).toBe("door");
    expect(setupStep(facts({ setup: null, profile: null }))).toBe("account");
  });

  it("walks a worker through recovery, wallet and name to done", () => {
    let s = NEW_SETUP;
    const open = { namesOpen: true };
    expect(setupStep(facts({ setup: s, ...open }))).toBe("recovery");
    s = apply(s, chooseRecovery(s, "made"));
    expect(setupStep(facts({ setup: s, ...open }))).toBe("wallet");
    s = apply(s, linkWallet(s, ADDRESS_A));
    expect(setupStep(facts({ setup: s, ...open }))).toBe("name");
    const done = facts({ setup: s, profile: { name: NAME, fieldOfWork: "none" }, ...open });
    expect(setupStep(done)).toBe("done");
    expect(isUnfinished(done)).toBe(false);
  });

  it("asks a business for its field of work at the name step, and a person for none", () => {
    const s: SetupRecord = { ...NEW_SETUP, recovery: "skipped", wallet: ADDRESS_A };
    expect(setupStep(facts({ door: "business", setup: s, profile: { name: NAME, fieldOfWork: "none" }, namesOpen: true }))).toBe("name");
    expect(setupStep(facts({ door: "business", setup: s, profile: { name: NAME, fieldOfWork: "plumbing" }, namesOpen: true }))).toBe("done");
    // A person's profile with a field of work is not one setup made.
    expect(setupStep(facts({ door: "customer", setup: s, profile: { name: NAME, fieldOfWork: "plumbing" }, namesOpen: true }))).toBe("name");
  });

  it("takes the recovery answer once", () => {
    const s = apply(NEW_SETUP, chooseRecovery(NEW_SETUP, "skipped"));
    expect(s.recovery).toBe("skipped");
    expect(chooseRecovery(s, "made")).toEqual({ ok: false, reason: "already_chosen" });
  });

  it("refuses to link something that is not an Aleo address", () => {
    expect(linkWallet(NEW_SETUP, "aleo1notanaddress")).toEqual({ ok: false, reason: "bad_address" });
    expect(linkWallet(NEW_SETUP, ADDRESS_A.replace(/.$/, "q"))).toEqual({ ok: false, reason: "bad_address" });
  });
});

describe("finishing later while the programs are not live", () => {
  const recovered: SetupRecord = { ...NEW_SETUP, recovery: "made" };

  it("lets a person put off Shield and the name, and lands them on their side, unfinished", () => {
    let s = apply(recovered, putOffWallet(recovered, false));
    expect(setupStep(facts({ setup: s }))).toBe("name");
    s = apply(s, putOffName(s, false));
    const later = facts({ setup: s });
    expect(setupStep(later)).toBe("done");
    expect(isUnfinished(later)).toBe(true);
    expect(setupRedirect(setupStep(later), "/side/")).toBeNull();
  });

  it("still asks a business for its field of work before it may put off the name", () => {
    const s: SetupRecord = { ...recovered, walletLater: true, nameLater: true };
    expect(setupStep(facts({ door: "business", setup: s }))).toBe("name");
    expect(setupStep(facts({ door: "business", setup: s, profile: { name: null, fieldOfWork: "farming" } }))).toBe("done");
  });

  it("refuses to put either off once the names program is live", () => {
    expect(putOffWallet(recovered, true)).toEqual({ ok: false, reason: "programs_live" });
    expect(putOffName(recovered, true)).toEqual({ ok: false, reason: "programs_live" });
  });

  it("keeps an unfinished account on setup once the names program is live, whatever was put off", () => {
    const s: SetupRecord = { ...recovered, walletLater: true, nameLater: true };
    const live = facts({ setup: s, namesOpen: true });
    expect(setupStep(live)).toBe("wallet");
    for (const page of ["/side/", "/account/", "/"]) expect(setupRedirect(setupStep(live), page)).toBe(SETUP_PATH);
    expect(setupRedirect(setupStep(live), SETUP_PATH)).toBeNull();
    // Linked but with no name: still kept on setup.
    const linked = facts({ setup: { ...s, wallet: ADDRESS_A, walletLater: false }, namesOpen: true });
    expect(setupStep(linked)).toBe("name");
    expect(setupRedirect(setupStep(linked), "/side/")).toBe(SETUP_PATH);
  });

  it("goes back to setup from the side when the person asks", () => {
    const s = apply(recovered, resumeSetup({ ...recovered, walletLater: true, nameLater: true }));
    expect(s.walletLater).toBe(false);
    expect(s.nameLater).toBe(false);
    expect(setupStep(facts({ setup: s }))).toBe("wallet");
  });
});

describe("the stored record", () => {
  it("reads back exactly what a move writes", () => {
    const s: SetupRecord = { v: 1, recovery: "made", wallet: ADDRESS_A, walletLater: false, nameLater: true };
    expect(readSetupRecord(JSON.parse(JSON.stringify(s)))).toEqual({ ok: true, value: s });
    expect(readSetupRecord(NEW_SETUP)).toEqual({ ok: true, value: NEW_SETUP });
  });

  it("refuses anything else", () => {
    const bad: unknown[] = [
      null,
      [],
      "setup",
      { ...NEW_SETUP, extra: true },
      { v: 1, recovery: null, wallet: null, walletLater: false },
      { ...NEW_SETUP, recovery: "maybe" },
      { ...NEW_SETUP, wallet: "aleo1xyz" },
      { ...NEW_SETUP, walletLater: "yes" },
    ];
    for (const raw of bad) expect(readSetupRecord(raw), JSON.stringify(raw)).toEqual({ ok: false, reason: "damaged" });
  });

  it("says when a record was written by a newer version", () => {
    expect(readSetupRecord({ ...NEW_SETUP, v: 2 })).toEqual({ ok: false, reason: "newer_version" });
  });

  it("is core's collection, with chain's checksum on the linked wallet as well", () => {
    expect(readCollection(SETUP_COLLECTION, NEW_SETUP).ok).toBe(true);
    // Core checks an address's form; only chain can check its checksum.
    const misspelt = { ...NEW_SETUP, wallet: ADDRESS_A.replace(/.$/, "q") };
    expect(readCollection(SETUP_COLLECTION, misspelt).ok).toBe(true);
    expect(readSetupRecord(misspelt)).toEqual({ ok: false, reason: "damaged" });
  });
});

describe("where the shell sends each page", () => {
  const { side, account, login, setup } = PLACE_PATHS;

  it("moves nothing while the account is loading", () => {
    for (const place of ["inside", "setup", "out"] as const) for (const path of [side, account, login, setup]) expect(placeRedirect(place, "loading", "done", path)).toBeNull();
  });

  it("sends a closed account from its side or profile to log in, and leaves setup and log in alone", () => {
    expect(placeRedirect("inside", "out", "door", side)).toBe(login);
    expect(placeRedirect("inside", "out", "door", account)).toBe(login);
    expect(placeRedirect("setup", "out", "door", setup)).toBeNull();
    expect(placeRedirect("out", "out", "door", login)).toBeNull();
  });

  it("keeps an unfinished account on setup, whatever page it asks for", () => {
    for (const step of ["recovery", "wallet", "name"] as const) {
      expect(placeRedirect("inside", "in", step, side), step).toBe(setup);
      expect(placeRedirect("inside", "in", step, account), step).toBe(setup);
      expect(placeRedirect("out", "in", step, login), step).toBe(setup);
      expect(placeRedirect("setup", "in", step, setup), step).toBeNull();
    }
  });

  it("sends a finished account to its side from setup and log in (the back button included)", () => {
    expect(placeRedirect("setup", "in", "done", setup)).toBe(side);
    expect(placeRedirect("out", "in", "done", login)).toBe(side);
    expect(placeRedirect("inside", "in", "done", side)).toBeNull();
    expect(placeRedirect("inside", "in", "done", account)).toBeNull();
  });
});
