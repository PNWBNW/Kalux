import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { PRODUCT_NAME, PRODUCT_URL } from "@kalux/core";
import { type ShieldState, ShieldProvider, createFakeShield } from "@kalux/wallet";
import type { Role, VaultContext, VaultSession } from "@kalux/vault";
import { DOOR_ORDER } from "../../account/doors";
import { checkTypedName } from "../../account/names";
import { NEW_SETUP, SETUP_STEPS, type SetupFacts, setupStep } from "../../account/setup";
import { type AccountState, makeAccount, readAccountState } from "../../account/store";
import { NAMES_LIVE, PASSPHRASE, memoryVault, scriptedExplorer } from "../../account/test_support";
import { walletView } from "../../account/wallet_view";
import { EM_DASH, FISHING, readable, spoken, strings } from "../copy_rules";
import { Account, savedFileName } from "./AccountPage";
import { AccountStep } from "./AccountStep";
import * as copy from "./copy";
import { DoorStep } from "./DoorStep";
import { TextField } from "./Field";
import { EmptyState } from "./EmptyState";
import { LoginForms } from "./LoginPage";
import { NameStep, typedNameNote } from "./NameStep";
import { RecoveryStep } from "./RecoveryStep";
import { type AccountContext, AccountContextProvider } from "./session";
import { SideFor, Unfinished } from "./SidePage";
import { Progress } from "./StepFrame";
import { WalletStep } from "./WalletStep";

// The app's words and pages, checked without a browser: every string in copy.ts, and the
// markup of each step, side and form for each door, with the names program closed and open.

const { explorer } = scriptedExplorer();
const opened: Partial<Record<Role, { vault: VaultContext; session: VaultSession; state: AccountState }>> = {};

beforeAll(async () => {
  for (const role of DOOR_ORDER) {
    const vault = memoryVault();
    const made = await makeAccount(vault, { username: `sample-${role}`, role, passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!made.ok) throw new Error(`not made: ${made.reason}`);
    const read = await readAccountState(made.session);
    if (!read.ok) throw new Error("not read");
    opened[role] = { vault, session: made.session, state: read.state };
  }
}, 60_000);

function contextFor(role: Role, open: boolean, extra: Partial<AccountContext> = {}): AccountContext {
  const o = opened[role];
  if (!o) throw new Error("no account");
  const facts: SetupFacts = { door: role, setup: o.state.setup, profile: { name: o.state.profile.name, fieldOfWork: o.state.profile.fieldOfWork }, namesOpen: open };
  const nothing = async () => {};
  return {
    status: "in",
    vault: o.vault,
    chain: open ? { explorer, table: NAMES_LIVE } : { explorer },
    session: o.session,
    state: o.state,
    problem: null,
    rememberedUntil: null,
    door: role,
    secret: null,
    hasRecoveryKey: false,
    namesOpen: open,
    step: setupStep(facts),
    facts,
    pickDoor: () => {},
    open: nothing,
    reload: nothing,
    forgetSecret: () => {},
    logOut: nothing,
    ...extra,
  };
}

function render(node: ReactNode, role: Role = "worker", open = false, extra: Partial<AccountContext> = {}): string {
  return renderToStaticMarkup(
    <ShieldProvider explorer={explorer} appName={PRODUCT_NAME} port={createFakeShield()}>
      <AccountContextProvider value={contextFor(role, open, extra)}>{node}</AccountContextProvider>
    </ShieldProvider>,
  );
}

// Every string copy.ts holds, with each function called on a sample value.
function copyStrings(value: unknown): string[] {
  if (typeof value === "function") {
    const out = (value as (...a: string[]) => unknown)("Sample", "Sample");
    return typeof out === "string" ? [out] : [];
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([name, inner]) => (name === "key" ? [] : copyStrings(inner)));
  }
  return strings(value);
}

const STATES: readonly ShieldState[] = [
  { status: "looking" },
  { status: "missing", getShieldUrl: "https://example.org/shield" },
  { status: "ready" },
  { status: "connecting" },
  { status: "connected", address: "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px" },
  { status: "refused" },
  { status: "connect_failed", message: "Sample" },
  { status: "wrong_network", address: "aleo1rhgdu77hgyqd3xjj8ucu3jj9r2krwz6mnzyd80gncr5fxcwlh5rsvzp9px", expected: "testnet", found: "mainnet" },
  { status: "dropped", cause: "disconnected" },
  { status: "dropped", cause: "account_changed" },
];

function pages(): Record<string, string> {
  const out: Record<string, string> = {
    doors: render(<DoorStep current={null} onPick={() => {}} />),
    empty: render(<EmptyState title="Sample" line="Sample" tag={copy.APP.beingBuilt} />),
    unfinishedNoWallet: render(<Unfinished noWallet onBack={() => {}} busy={false} />),
    unfinishedNoName: render(<Unfinished noWallet={false} onBack={() => {}} busy={false} />),
    loginPassphrase: render(<LoginForms initial="passphrase" />),
    loginRecovery: render(<LoginForms initial="recovery" />),
    loginFile: render(<LoginForms initial="file" />),
    loginStillRemembered: render(<LoginForms />, "worker", false, { status: "out", session: null, state: null, problem: "still_remembered" }),
  };
  for (const step of [...SETUP_STEPS, "done" as const]) out[`progress-${step}`] = render(<Progress step={step} />);
  for (const role of DOOR_ORDER) {
    out[`account-${role}`] = render(<AccountStep door={role} onChangeDoor={() => {}} />, role);
    out[`recovery-${role}`] = render(<RecoveryStep />, role);
    out[`recovery-again-${role}`] = render(<RecoveryStep />, role, false, { hasRecoveryKey: true });
    out[`profile-open-${role}`] = render(<Account />, role, true);
    out[`wallet-closed-${role}`] = render(<WalletStep />, role, false);
    out[`wallet-open-${role}`] = render(<WalletStep />, role, true);
    out[`name-closed-${role}`] = render(<NameStep />, role, false);
    out[`name-open-${role}`] = render(<NameStep />, role, true);
    out[`side-${role}`] = render(<SideFor role={role} field={role === "business" ? "plumbing" : "none"} />, role);
    out[`profile-${role}`] = render(<Account />, role);
  }
  return out;
}

let html: Record<string, string> = {};
let everything = "";
const words = copyStrings(copy);

beforeAll(() => {
  html = pages();
  everything = [...words, ...Object.values(html).flatMap((h) => [readable(h), ...spoken(h)])].join("\n").toLowerCase();
});

describe("the app's words", () => {
  it("has no em dash anywhere", () => {
    for (const text of words) expect(text.includes(EM_DASH), text).toBe(false);
    for (const [page, h] of Object.entries(html)) expect(h.includes(EM_DASH), page).toBe(false);
  });

  it("uses no word from fishing", () => {
    for (const word of FISHING) expect(word.exec(everything)?.[0], String(word)).toBeUndefined();
  });

  // Rule K-04: no protection that is not built, no claim that anything is live, no price, and
  // nothing about where data goes that the vault does not do.
  const FORBIDDEN: readonly (string | RegExp)[] = [
    "end-to-end",
    "anonymous",
    "untraceable",
    "unhackable",
    "military",
    "bank-grade",
    "guarantee",
    "100%",
    "trusted by",
    "live now",
    "now live",
    /(?<!nothing )is live/,
    "launched",
    "$",
    "per month",
    "our servers",
    "our server",
    "we store",
    "we keep",
    "synced",
    "backed up",
    "in the cloud",
    // No pay types on these pages (the payments slice decides them).
    /\bpayroll\b/,
    /\bhourly\b/,
    /\bsalar(y|ies)\b/,
    /\bwages?\b/,
    // Nothing about a person's activity (rule K-03).
    /\bactiv(e|ity)\b/,
  ];

  it("makes no claim of a protection, a launch, a price or a pay type", () => {
    for (const claim of FORBIDDEN) {
      const found = typeof claim === "string" ? everything.includes(claim) : claim.test(everything);
      expect(found, String(claim)).toBe(false);
    }
  });

  it("says plainly that names wait on the programs, and offers to finish for now", () => {
    for (const role of DOOR_ORDER) {
      const page = readable(html[`name-closed-${role}`] ?? "");
      expect(page, role).toContain(copy.NAME_STEP.closed);
      expect(page, role).toContain(copy.NAME_STEP.finishLater);
      expect(page, role).not.toContain(copy.NAME_STEP.register("Sample").slice(0, 8));
      const open = readable(html[`name-open-${role}`] ?? "");
      expect(open, role).not.toContain(copy.NAME_STEP.finishLater);
      expect(page, role).not.toContain(copy.NAME_STEP.outcome.registered("Sample").replace("Sample", ""));
    }
    expect(html["name-closed-business"]).toContain('id="field-of-work"');
    expect(html["name-closed-worker"]).not.toContain('id="field-of-work"');
  });

  it("lets Shield wait only while the programs are not live", () => {
    for (const role of DOOR_ORDER) {
      expect(readable(html[`wallet-closed-${role}`] ?? "")).toContain(copy.WALLET_STEP.laterDo);
      expect(readable(html[`wallet-open-${role}`] ?? "")).not.toContain(copy.WALLET_STEP.laterDo);
    }
  });

  it("shows each door its own side, each part an empty state", () => {
    expect(readable(html["side-worker"] ?? "")).toContain("The job board opens when the programs are live.");
    const business = readable(html["side-business"] ?? "");
    for (const part of [copy.SIDE.business.post, copy.SIDE.business.requests, copy.SIDE.business.applicants]) expect(business).toContain(part.heading);
    expect(business).toContain(copy.SIDE.business.post.empty);
    expect(readable(html["side-customer"] ?? "")).toContain(copy.SIDE.customer.empty);
    for (const role of DOOR_ORDER) expect(html[`side-${role}`], role).toContain(copy.APP.beingBuilt);
  });

  it("leaves stay logged in unticked, and says what it means", () => {
    for (const role of DOOR_ORDER) {
      const page = html[`account-${role}`] ?? "";
      const input = /<input[^>]*id="stay"[^>]*>/.exec(page)?.[0] ?? "";
      expect(input, role).not.toBe("");
      expect(input, role).not.toMatch(/\schecked/);
      expect(readable(page)).toContain(copy.STAY.hint);
    }
  });
});

describe("what the pages say about keys and storage", () => {
  it("leaves stay logged in unticked on every login form", () => {
    for (const [page, id] of [["loginPassphrase", "login-stay"], ["loginRecovery", "rec-stay"], ["loginFile", "file-stay"]] as const) {
      const input = new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(html[page] ?? "")?.[0] ?? "";
      expect(input, page).not.toBe("");
      expect(input, page).not.toMatch(/\schecked/);
      expect(readable(html[page] ?? ""), page).toContain(copy.STAY.hint);
    }
  });

  it("warns on the recovery step when the account already has a key, and offers to keep it", () => {
    for (const role of DOOR_ORDER) {
      const again = readable(html[`recovery-again-${role}`] ?? "");
      expect(again, role).toContain(copy.RECOVERY_STEP.existing);
      expect(again, role).toContain(copy.RECOVERY_STEP.keep);
      const first = readable(html[`recovery-${role}`] ?? "");
      expect(first, role).not.toContain(copy.RECOVERY_STEP.existing);
      expect(first, role).not.toContain(copy.RECOVERY_STEP.keep);
    }
  });

  it("tells a person logged out whose kept session may remain, and nobody else", () => {
    expect(readable(html.loginStillRemembered ?? "")).toContain(copy.LOGIN.stillRemembered);
    expect(readable(html.loginPassphrase ?? "")).not.toContain(copy.LOGIN.stillRemembered);
    // Clearing site data deletes the account too; the warning says so rather than sending people to do it blind.
    expect(copy.LOGIN.stillRemembered).toContain("deletes the account");
  });

  it("names a saved-account file without the username or the kind of account", () => {
    const name = savedFileName(Date.UTC(2026, 11, 4));
    expect(name).toBe(`${PRODUCT_NAME.toLowerCase()}-account-2026-12-04.kalux`);
    for (const role of DOOR_ORDER) {
      expect(name).not.toContain(role);
      expect(name).not.toContain(opened[role]?.session.username ?? "sample");
    }
    expect(copy.PROFILE.stored.saveHint).toContain("does not say whose account");
  });

  it("says what leaves the device only once names are open", () => {
    for (const role of DOOR_ORDER) {
      expect(readable(html[`profile-${role}`] ?? ""), role).toContain(copy.PROFILE.stored.text);
      const open = readable(html[`profile-open-${role}`] ?? "");
      expect(open, role).toContain(copy.PROFILE.stored.textOpen);
      expect(open, role).not.toContain(copy.PROFILE.stored.text);
    }
  });
});

describe("what the name step says is public", () => {
  it("lists a business's field of work among what a name makes public", () => {
    expect(copy.NAME_STEP.publicText).toContain("field of work");
    expect(copy.NAME_STEP.publicText).toContain("kind of account stays on record");
  });

  it("tags the field of work as public, next to the field", () => {
    for (const open of ["closed", "open"]) {
      const page = html[`name-${open}-business`] ?? "";
      const hint = /<p id="field-of-work-hint"[^>]*>([\s\S]*?)<\/p>/.exec(page)?.[1] ?? "";
      expect(readable(hint), open).toContain(copy.NAME_STEP.public);
      expect(page.indexOf('id="field-of-work-hint"'), open).toBeLessThan(page.indexOf('id="field-of-work"'));
    }
  });

  it("asks for no name while names are closed", () => {
    for (const role of DOOR_ORDER) {
      expect(html[`name-closed-${role}`], role).not.toContain('id="name"');
      expect(html[`name-open-${role}`], role).toContain('id="name"');
    }
  });
});

describe("the app's fields", () => {
  it("points aria-describedby only at what is on the page", () => {
    const withError = renderToStaticMarkup(<TextField id="x" label="Sample" error="Sample" note="Sample" />);
    expect(withError).not.toContain("x-note");
    const withNote = renderToStaticMarkup(<TextField id="y" label="Sample" note="Sample" />);
    expect(withNote).toContain('aria-describedby="y-note"');
    expect(withNote).toContain('id="y-note"');
    for (const [page, h] of Object.entries(html)) {
      for (const m of h.matchAll(/aria-(?:describedby|controls|labelledby)="([^"]+)"/g)) {
        for (const id of (m[1] ?? "").split(" ")) expect(h.includes(`id="${id}"`), `${page}: ${id}`).toBe(true);
      }
    }
  });

  it("gives every field a label", () => {
    for (const [page, h] of Object.entries(html)) {
      for (const field of h.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
        const tag = field[0];
        const before = h.slice(0, field.index);
        if (before.lastIndexOf("<label") > before.lastIndexOf("</label>")) continue;
        if (/type="hidden"/.test(tag)) continue;
        const id = /\sid="([^"]+)"/.exec(tag)?.[1];
        const named = /\saria-label="[^"]+"/.test(tag) || /\saria-labelledby="[^"]+"/.test(tag);
        expect(Boolean(id && h.includes(`for="${id}"`)) || named, `${page}: ${tag}`).toBe(true);
      }
    }
  });

  it("asks for the door first, in a fixed order", () => {
    const page = readable(html.doors ?? "");
    const at = DOOR_ORDER.map((role) => page.indexOf(copy.DOORS[role].title));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});

describe("what the pages derive", () => {
  it("gives every Shield state a message and a next step", () => {
    for (const state of STATES) {
      const view = walletView(state, copy.WALLET_STEP.states);
      expect(view.message.length, state.status).toBeGreaterThan(10);
      expect(view.message.includes(EM_DASH)).toBe(false);
      if (state.status === "missing") expect(view).toMatchObject({ action: "get_shield", href: state.getShieldUrl });
      if (state.status === "connected") expect(view.action).toBe("link");
      if (state.status === "ready" || state.status === "refused" || state.status === "connect_failed") expect(view.action).toBe("connect");
    }
  });

  it("says what is wrong with a typed name, next to the field", () => {
    expect(typedNameNote(checkTypedName(""))).toBeNull();
    expect(typedNameNote(checkTypedName("ab"))?.kind).toBe("error");
    expect(typedNameNote(checkTypedName("Hello World"))?.kind).toBe("error");
    expect(typedNameNote(checkTypedName("admin"))?.kind).toBe("error");
    expect(typedNameNote(checkTypedName("river-works"))).toEqual({ kind: "ok", text: copy.NAME_STEP.fits("river-works") });
    expect(typedNameNote(checkTypedName("r1ver-works", ["river-works"]))?.kind).toBe("warning");
    expect(typedNameNote(checkTypedName("paypal"))).toEqual({ kind: "error", text: copy.NAME_STEP.business("paypal") });
    expect(typedNameNote(checkTypedName("paypa1"))).toEqual({ kind: "error", text: copy.NAME_STEP.businessClose("paypa1", "paypal") });
    expect(typedNameNote(checkTypedName("delta-plumbing"))?.kind).toBe("ok");
  });

  it("starts a new account at the recovery step", () => {
    for (const role of DOOR_ORDER) expect(contextFor(role, false).step).toBe("recovery");
    expect(NEW_SETUP.recovery).toBeNull();
  });
});

describe("the app's source", () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const folders = ["account", "components/app", "app/(app)"].map((f) => join(root, f));
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
  }
  const sources = folders.flatMap(files);

  it("takes the product's name and address from core, never writing them out", () => {
    const host = new URL(PRODUCT_URL).host;
    for (const path of sources) {
      if (path.endsWith(".test.ts") || path.endsWith(".test.tsx")) continue;
      const code = readFileSync(path, "utf8")
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join("\n");
      expect(/\bKalux\b/.test(code), path).toBe(false);
      expect(code.includes(host), path).toBe(false);
    }
  });

  it("holds no em dash", () => {
    for (const path of sources) expect(readFileSync(path, "utf8").includes(EM_DASH), path).toBe(false);
  });
});
