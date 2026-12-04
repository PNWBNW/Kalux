import { MemoryStore, type VaultContext, addRecoveryKey, resetWithRecoveryKey, resumeSession, unlockAll, vaultContext } from "@kalux/vault";
import { afterEach, describe, expect, it } from "vitest";
import { type SessionControl, type SessionSnapshot, channelName, createSessionControl, keepsSecret } from "./session_control";
import { chooseRecovery } from "./setup";
import { keepLoggedIn, makeAccount, saveMove } from "./store";
import { PASSPHRASE, memoryVault } from "./test_support";

// The open account below the screens: what is kept in memory, for how long, and what logging out
// does here and in another tab. Each test uses its own vault in memory and, for two tabs, a real
// BroadcastChannel (Node has one; it stores nothing).

const NOW = 1_700_000_000_000;
const made: SessionControl[] = [];
const channels: BroadcastChannel[] = [];

afterEach(() => {
  for (const c of made.splice(0)) c.dispose();
  for (const c of channels.splice(0)) c.close();
});

function control(vault: VaultContext, channel: BroadcastChannel | null = null): SessionControl {
  const c = createSessionControl(vault, { channel });
  made.push(c);
  return c;
}

function channel(name: string): BroadcastChannel {
  const c = new BroadcastChannel(name);
  channels.push(c);
  return c;
}

async function until(test: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error("waited too long");
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function account(vault: VaultContext, username: string, stayLoggedIn = false) {
  const m = await makeAccount(vault, { username, role: "worker", passphrase: PASSPHRASE, stayLoggedIn });
  if (!m.ok) throw new Error(m.reason);
  return m;
}

/** A store that will not forget a remembered session. */
class StuckStore extends MemoryStore {
  override async clearRemembered(): Promise<void> {
    throw new Error("refused");
  }
}

/** A store that will not keep a remembered session. */
class NoRememberStore extends MemoryStore {
  override async saveRemembered(): Promise<void> {
    throw new Error("refused");
  }
}

describe("the passphrase kept for the recovery step", () => {
  it("is kept while the recovery step is unanswered, and dropped once it is", async () => {
    const vault = memoryVault();
    const m = await account(vault, "kept-one");
    const c = control(vault);
    await c.open(m.session, { secret: PASSPHRASE });
    expect(c.get().status).toBe("in");
    expect(c.get().secret).toBe(PASSPHRASE);
    await saveMove(m.session, (s) => chooseRecovery(s, "skipped"));
    await c.reload();
    expect(c.get().secret).toBeNull();
  });

  it("is never kept when an account whose recovery step is done logs in", async () => {
    const vault = memoryVault();
    const m = await account(vault, "done-one");
    await saveMove(m.session, (s) => chooseRecovery(s, "made"));
    m.session.lock();
    const all = await unlockAll(vault, { username: "done-one", passphrase: PASSPHRASE });
    if (!all.ok || !all.sessions[0]) throw new Error("not opened");
    const c = control(vault);
    await c.open(all.sessions[0], { secret: PASSPHRASE });
    expect(c.get().status).toBe("in");
    expect(c.get().secret).toBeNull();
    expect(keepsSecret(c.get().state)).toBe(false);
  });

  it("is dropped on log out, with the session locked and nothing remembered", async () => {
    const vault = memoryVault();
    const m = await account(vault, "leaving", true);
    expect(m.ok && m.rememberedUntil).toBe(NOW + 24 * 60 * 60 * 1000);
    const c = control(vault);
    await c.open(m.session, { secret: PASSPHRASE, rememberedUntil: m.rememberedUntil });
    await c.logOut();
    const after: SessionSnapshot = c.get();
    expect(after).toMatchObject({ status: "out", session: null, state: null, secret: null, rememberedUntil: null, problem: null });
    await expect(m.session.read("profile")).rejects.toThrow();
    expect(await resumeSession(vault)).toBeNull();
  });
});

describe("logging out", () => {
  it("says so when the kept session could not be confirmed gone", async () => {
    const vault = vaultContext({ store: new StuckStore(), now: () => NOW });
    const m = await account(vault, "stuck", true);
    const c = control(vault);
    await c.open(m.session, { rememberedUntil: m.ok ? m.rememberedUntil : null });
    await c.logOut();
    expect(c.get()).toMatchObject({ status: "out", session: null, secret: null, problem: "still_remembered" });
    await expect(m.session.read("profile")).rejects.toThrow();
  });

  it("logs the same account out in another tab, and leaves another account open", async () => {
    const vault = memoryVault();
    const name = channelName(`test-${Math.random().toString(36).slice(2)}`);
    const one = await account(vault, "two-tabs");
    await saveMove(one.session, (s) => chooseRecovery(s, "made"));
    const tab1 = control(vault, channel(name));
    await tab1.open(one.session);
    const again = await unlockAll(vault, { username: "two-tabs", passphrase: PASSPHRASE });
    if (!again.ok || !again.sessions[0]) throw new Error("not opened");
    const tab2Session = again.sessions[0];
    const tab2 = control(vault, channel(name));
    await tab2.open(tab2Session);
    const other = await account(vault, "someone-else");
    const tab3 = control(vault, channel(name));
    await tab3.open(other.session);
    expect(tab2.get().status).toBe("in");

    await tab1.logOut();
    await until(() => tab2.get().status === "out");
    expect(tab2.get()).toMatchObject({ session: null, state: null, secret: null });
    await expect(tab2Session.read("profile")).rejects.toThrow();
    // A message that is not a log out, or names no account, changes nothing.
    expect(tab3.get().status).toBe("in");
    await expect(other.session.read("profile")).resolves.toBeDefined();
  });
});

describe("stay logged in", () => {
  it("gives a remembered session back on start, and nothing when there is none", async () => {
    const vault = memoryVault();
    const empty = control(vault);
    await empty.start();
    expect(empty.get().status).toBe("out");
    const m = await account(vault, "resumed", true);
    m.session.lock();
    const c = control(vault);
    await c.start();
    expect(c.get().status).toBe("in");
    expect(c.get().rememberedUntil).toBe(NOW + 24 * 60 * 60 * 1000);
    expect(c.get().secret).toBeNull();
  });

  it("reports nothing kept when the browser refuses it, and still makes the account", async () => {
    const vault = vaultContext({ store: new NoRememberStore(), now: () => NOW });
    const m = await account(vault, "no-keep", true);
    expect(m.ok && m.rememberedUntil).toBeNull();
    expect(await keepLoggedIn(vault, m.session)).toBeNull();
  });

  it("closing the signed-in pages locks the session and keeps what is remembered", async () => {
    const vault = memoryVault();
    const m = await account(vault, "closing", true);
    const c = control(vault);
    await c.open(m.session, { rememberedUntil: m.ok ? m.rememberedUntil : null });
    c.dispose();
    await expect(m.session.read("profile")).rejects.toThrow();
    const back = await resumeSession(vault);
    expect(back).not.toBeNull();
    back?.session.lock();
  });
});

describe("a recovery key made before a reload", () => {
  it("is seen by the session, and a second key stops the first one working", async () => {
    const vault = memoryVault();
    const m = await account(vault, "reload-bo");
    const c = control(vault);
    await c.open(m.session, { secret: PASSPHRASE });
    expect(c.get().hasRecoveryKey).toBe(false);
    const first = await addRecoveryKey(vault, { username: "reload-bo", role: "worker", passphrase: PASSPHRASE });
    if (!first.ok) throw new Error("no key");
    // The page reloads before Continue: the recovery step is still open, and the key is known.
    await c.reload();
    expect(c.get().state?.setup.recovery).toBeNull();
    expect(c.get().hasRecoveryKey).toBe(true);
    const second = await addRecoveryKey(vault, { username: "reload-bo", role: "worker", passphrase: PASSPHRASE });
    if (!second.ok) throw new Error("no key");
    const old = await resetWithRecoveryKey(vault, { username: "reload-bo", role: "worker", code: first.code, newPassphrase: "amber orchard stone valley" });
    expect(old.ok).toBe(false);
    const now = await resetWithRecoveryKey(vault, { username: "reload-bo", role: "worker", code: second.code, newPassphrase: "amber orchard stone valley" });
    expect(now.ok).toBe(true);
    if (now.ok) now.session.lock();
  });
});
