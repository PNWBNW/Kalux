import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PRODUCT_NAME } from "@kalux/core";
import { ShieldProvider, createFakeShield } from "@kalux/wallet";
import { type Role, type VaultContext, exportAccount, importAccount, unlockAll, vaultIdFor } from "@kalux/vault";
import { loginOutcome } from "../../account/login";
import { loginProblemScreen } from "../../account/problem";
import { makeAccount } from "../../account/store";
import { PASSPHRASE, memoryVault, scriptedExplorer } from "../../account/test_support";
import { EM_DASH, FISHING, readable, strings } from "../copy_rules";
import { ProblemView } from "./AccountProblem";
import { LOGIN } from "./copy";
import { LoginForms } from "./LoginPage";
import { ACCOUNT_PROBLEM } from "./problem_copy";
import { type AccountContext, AccountContextProvider } from "./session";

// Logging in to an account a newer version of this app saved. The vault says NEWER_VERSION only
// once the passphrase has opened the account's key slot; the login page then shows the
// newer-version screen in place of the forms. A wrong passphrase or username still gets "do not
// open an account on this device", and nothing offers to remove or replace what is stored.

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push: () => {} }), usePathname: () => "/login/" }));

const WRONG = "velvet anchor museum thirty";

/** An account made by this version, then marked as saved by version 2 of the format. */
async function savedByNewer(vault: VaultContext, username: string, role: Role): Promise<void> {
  const made = await makeAccount(vault, { username, role, passphrase: PASSPHRASE, stayLoggedIn: false });
  if (!made.ok) throw new Error(made.reason);
  made.session.lock();
  const id = await vaultIdFor(role, username);
  const record = (await vault.store.getAccount(id)) as { rev: number };
  await vault.store.putAccount({ ...record, version: 2 } as never, record.rev);
}

function renderLogin(vault: VaultContext, problem: "newer_version" | null): string {
  const { explorer } = scriptedExplorer();
  const nothing = async () => {};
  const facts = { door: null, setup: null, profile: null, namesOpen: false };
  const context: AccountContext = {
    status: "out",
    vault,
    chain: { explorer },
    session: null,
    state: null,
    problem: null,
    rememberedUntil: null,
    door: null,
    secret: null,
    hasRecoveryKey: null,
    namesOpen: false,
    step: "door",
    facts,
    pickDoor: () => {},
    open: nothing,
    reload: nothing,
    forgetSecret: () => {},
    logOut: nothing,
  };
  return renderToStaticMarkup(
    <ShieldProvider explorer={explorer} appName={PRODUCT_NAME} port={createFakeShield()}>
      <AccountContextProvider value={context}>
        <LoginForms problem={problem} />
      </AccountContextProvider>
    </ShieldProvider>,
  );
}

describe("logging in to an account a newer version saved", () => {
  it("shows the newer-version screen to the right username and passphrase, with no way to remove or replace it", async () => {
    const vault = memoryVault();
    await savedByNewer(vault, "newer", "worker");
    const outcome = loginOutcome(await unlockAll(vault, { username: "newer", passphrase: PASSPHRASE }));
    expect(outcome).toEqual({ kind: "newer_version" });
    if (outcome.kind !== "newer_version") return;

    const html = renderLogin(vault, outcome.kind);
    const text = readable(html);
    const words = ACCOUNT_PROBLEM.atLogin.newer_version;
    expect(html).toContain(`>${words.heading}</h1>`);
    for (const line of [words.text, words.safe, words.next]) expect(text, line).toContain(line);
    expect(words.safe).toMatch(/^Nothing is lost\./);
    expect(words.next).toMatch(/Reload this page/);
    const buttons = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => readable(m[1] ?? "").trim());
    expect(buttons).toEqual([ACCOUNT_PROBLEM.actions.reload, ACCOUNT_PROBLEM.actions.back]);
    // Not the wrong-passphrase line, not the open account's words, and nothing that removes or replaces.
    expect(text).not.toContain(LOGIN.noMatch);
    expect(text).not.toMatch(/Your account opened/);
    expect(text).not.toMatch(/\b(delete|remove|replace|start again|saved-account file)\b/i);
    expect(text).not.toContain(ACCOUNT_PROBLEM.actions.log_out);
  }, 60_000);

  it("keeps the one answer for a wrong passphrase and a wrong username: the form's own line, no screen", async () => {
    const vault = memoryVault();
    await savedByNewer(vault, "newer", "worker");
    for (const tried of [
      { username: "newer", passphrase: WRONG },
      { username: "newest", passphrase: PASSPHRASE },
    ]) {
      const outcome = loginOutcome(await unlockAll(vault, tried));
      expect(outcome, tried.username).toEqual({ kind: "error", error: "noMatch" });
      if (outcome.kind === "error") expect(LOGIN[outcome.error]).toBe("That username and passphrase do not open an account on this device.");
    }
    const form = readable(renderLogin(vault, null));
    expect(form).toContain(LOGIN.heading);
    expect(form).not.toContain(ACCOUNT_PROBLEM.atLogin.newer_version.heading);
  }, 60_000);

  it("opens an account of this version as before", async () => {
    const vault = memoryVault();
    const made = await makeAccount(vault, { username: "current", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!made.ok) throw new Error(made.reason);
    const outcome = loginOutcome(await unlockAll(vault, { username: "current", passphrase: PASSPHRASE }));
    expect(outcome.kind).toBe("open");
    if (outcome.kind === "open") expect(outcome.session.role).toBe("worker");
  }, 60_000);

  it("opens the account this version reads and names the newer one beside it", async () => {
    const vault = memoryVault();
    const made = await makeAccount(vault, { username: "both", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!made.ok) throw new Error(made.reason);
    await savedByNewer(vault, "both", "customer");
    const outcome = loginOutcome(await unlockAll(vault, { username: "both", passphrase: PASSPHRASE }));
    expect(outcome.kind).toBe("choose");
    if (outcome.kind !== "choose") return;
    expect(outcome.sessions.map((s) => s.role)).toEqual(["worker"]);
    expect(outcome.newer).toEqual(["customer"]);
    expect(ACCOUNT_PROBLEM.newerBeside("customer")).toMatch(/^Your customer account under this username was saved by a newer version/);
  }, 60_000);

  it("refuses a saved-account file over it, with replace, and says so", async () => {
    const source = memoryVault();
    const made = await makeAccount(source, { username: "filed", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
    if (!made.ok) throw new Error(made.reason);
    const file = await exportAccount(source, made.session);
    const vault = memoryVault();
    await savedByNewer(vault, "filed", "worker");
    const id = await vaultIdFor("worker", "filed");
    const before = await vault.store.snapshot(id);
    expect(await importAccount(vault, { file, username: "filed", role: "worker", passphrase: PASSPHRASE }, { replace: true })).toEqual({ ok: false, reason: "NEWER_ON_DEVICE" });
    expect(await vault.store.snapshot(id)).toEqual(before);
    expect(ACCOUNT_PROBLEM.newerOnDevice).toMatch(/nothing on this device was changed or replaced/);
  }, 60_000);
});

describe("the login problem screen", () => {
  it("renders without an account, and offers reload and back only", () => {
    const screen = loginProblemScreen("newer_version");
    expect(screen).toEqual({ problem: "newer_version", atLogin: true, leftAsItIs: true, actions: ["reload", "back"] });
    const html = renderToStaticMarkup(<ProblemView screen={screen} busy={false} onReload={() => {}} onBack={() => {}} />);
    expect(html.split("<h1").length - 1).toBe(1);
    expect(readable(html)).toContain(ACCOUNT_PROBLEM.atLogin.newer_version.next);
  });

  it("follows the copy rules: no em dash, no word from fishing", () => {
    const all = [...strings(ACCOUNT_PROBLEM.atLogin), ACCOUNT_PROBLEM.actions.back, ACCOUNT_PROBLEM.newerBeside("worker and customer"), ACCOUNT_PROBLEM.newerOnDevice];
    for (const text of all) {
      expect(text.includes(EM_DASH), text).toBe(false);
      for (const word of FISHING) expect(word.exec(text.toLowerCase())?.[0], text).toBeUndefined();
    }
  });
});
