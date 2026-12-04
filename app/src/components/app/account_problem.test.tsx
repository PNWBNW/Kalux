import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PRODUCT_NAME } from "@kalux/core";
import { ShieldProvider, createFakeShield } from "@kalux/wallet";
import type { VaultSession } from "@kalux/vault";
import { problemScreen } from "../../account/problem";
import { type SessionControl, createSessionControl } from "../../account/session_control";
import { NEW_SETUP, SETUP_COLLECTION, placeRedirect, setupStep } from "../../account/setup";
import { PROFILE_COLLECTION, makeAccount, newProfile } from "../../account/store";
import { PASSPHRASE, memoryVault, scriptedExplorer } from "../../account/test_support";
import { EM_DASH, FISHING, readable, strings } from "../copy_rules";
import { AccountProblem, ProblemView } from "./AccountProblem";
import { ACCOUNT_PROBLEM } from "./problem_copy";
import { type AccountContext, AccountContextProvider } from "./session";

// An account that opened but was last saved by a newer version of this app: where the person
// meets it (setup, after log in or a remembered session), what the screen says, and that nothing
// stored is changed.

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, push: () => {} }), usePathname: () => "/start/" }));

const made: SessionControl[] = [];
afterEach(() => {
  for (const c of made.splice(0)) c.dispose();
});

const NEWER_SETUP = { ...NEW_SETUP, v: 2, recovery: "made" };

async function newerAccount() {
  const vault = memoryVault();
  const account = await makeAccount(vault, { username: "newer", role: "worker", passphrase: PASSPHRASE, stayLoggedIn: false });
  if (!account.ok) throw new Error(account.reason);
  await account.session.transaction(async (tx) => {
    tx.write(SETUP_COLLECTION, NEWER_SETUP);
  });
  return { vault, session: account.session };
}

function renderProblem(session: VaultSession, vault: ReturnType<typeof memoryVault>, problem: AccountContext["problem"]): string {
  const { explorer } = scriptedExplorer();
  const nothing = async () => {};
  const facts = { door: session.role, setup: null, profile: null, namesOpen: false };
  const context: AccountContext = {
    status: "in",
    vault,
    chain: { explorer },
    session,
    state: null,
    problem,
    rememberedUntil: null,
    door: session.role,
    secret: null,
    hasRecoveryKey: null,
    namesOpen: false,
    step: setupStep(facts),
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
        <AccountProblem problem={problem} />
      </AccountContextProvider>
    </ShieldProvider>,
  );
}

describe("an account saved by a newer version", () => {
  it("opens with the problem named, and sends the person to setup, where the screen is", async () => {
    const { vault, session } = await newerAccount();
    const control = createSessionControl(vault);
    made.push(control);
    await control.open(session);
    const snapshot = control.get();
    expect(snapshot.status).toBe("in");
    expect(snapshot.problem).toBe("newer_version");
    expect(snapshot.state).toBeNull();
    // With no state, the step is "account", and every place but setup sends the person there.
    const step = setupStep({ door: session.role, setup: null, profile: null, namesOpen: false });
    expect(placeRedirect("inside", "in", step, "/side/")).toBe("/start/");
    expect(placeRedirect("out", "in", step, "/login/")).toBe("/start/");
    expect(placeRedirect("setup", "in", step, "/start/")).toBeNull();
  }, 60_000);

  it("changes nothing stored, so the newer version can still open it", async () => {
    const { vault, session } = await newerAccount();
    const profile = await session.read(PROFILE_COLLECTION);
    const control = createSessionControl(vault);
    made.push(control);
    await control.open(session);
    await control.reload();
    expect(await session.read(SETUP_COLLECTION)).toEqual(NEWER_SETUP);
    expect(await session.read(PROFILE_COLLECTION)).toEqual(profile);
    expect(profile).toEqual(newProfile("worker"));
  }, 60_000);

  it("says what happened, that nothing is lost, and the way on, with a button for each", async () => {
    const { vault, session } = await newerAccount();
    const html = renderProblem(session, vault, "newer_version");
    const text = readable(html);
    const words = ACCOUNT_PROBLEM.newer_version;
    expect(html).toContain(`>${words.heading}</h1>`);
    for (const line of [words.text, words.safe, words.next]) expect(text, line).toContain(line);
    expect(words.text).toMatch(/newer version/);
    expect(words.safe).toMatch(/^Nothing is lost\./);
    // The way on is here: the account lives in this browser for this site alone, so the newer
    // version that saved it ran here, and there is no other place to open it.
    expect(words.next).toMatch(/^A newer version of .+ saved this account in this browser, on this site\./);
    expect(words.next).toMatch(/Reload this page/);
    expect(words.next).toMatch(/log out and try again later/);
    expect(words.next).not.toMatch(/where you used|another device|elsewhere/);
    const buttons = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => readable(m[1] ?? "").trim());
    expect(buttons).toEqual([ACCOUNT_PROBLEM.actions.reload, ACCOUNT_PROBLEM.actions.log_out]);
    // Not the damaged account's advice: a saved-account file is no way back from a newer version.
    expect(text).not.toMatch(/saved-account file/i);
    expect(text).not.toMatch(/damaged/i);
    // No progress list: the person is not on a setup step.
    expect(html).not.toContain('aria-current="step"');
  }, 60_000);

  it("keeps the damaged account's own words for a damaged one", async () => {
    const { vault, session } = await newerAccount();
    const text = readable(renderProblem(session, vault, "damaged"));
    expect(text).toContain(ACCOUNT_PROBLEM.damaged.next);
    expect(text).not.toContain(ACCOUNT_PROBLEM.newer_version.safe);
  }, 60_000);
});

describe("the problem screens", () => {
  it("has a screen for every problem met with the account open, and none for the others", () => {
    expect(problemScreen(null)).toBeNull();
    expect(problemScreen("still_remembered")).toBeNull();
    expect(problemScreen("newer_version")).toEqual({ problem: "newer_version", leftAsItIs: true, actions: ["reload", "log_out"] });
    for (const problem of ["damaged", "wrong_kind", "storage"] as const) {
      const screen = problemScreen(problem);
      expect(screen?.actions).toContain("log_out");
    }
  });

  it("renders each without a router or an account, for the screenshots", () => {
    for (const problem of ["newer_version", "damaged", "wrong_kind", "storage"] as const) {
      const screen = problemScreen(problem);
      if (!screen) throw new Error(problem);
      const html = renderToStaticMarkup(<ProblemView screen={screen} busy={false} onReload={() => {}} onLogOut={() => {}} />);
      expect(html.split("<h1").length - 1).toBe(1);
      expect(readable(html)).toContain(ACCOUNT_PROBLEM[problem].next);
    }
  });

  it("follows the copy rules: no em dash, no word from fishing", () => {
    const all = strings(ACCOUNT_PROBLEM);
    expect(all.length).toBeGreaterThan(15);
    for (const text of all) {
      expect(text.includes(EM_DASH), text).toBe(false);
      for (const word of FISHING) expect(word.exec(text.toLowerCase())?.[0], text).toBeUndefined();
    }
    expect(ACCOUNT_PROBLEM.fileNewer).toMatch(/Nothing was changed/);
  });
});
