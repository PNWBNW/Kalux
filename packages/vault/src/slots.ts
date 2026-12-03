// More ways to open an account than its passphrase: the recovery key, and key material that
// comes from somewhere else.
//
// The recovery key is 16 random bytes shown once as a code to write down. It is never stored:
// only a copy of the data key wrapped under it is. With it a forgotten passphrase is replaced.
// Making one takes the passphrase, so a session left open cannot make one; there is one
// recovery slot, so a new key replaces the old.
//
// An added slot wraps the data key under 32 bytes the caller brings (later: bytes worked out
// from a wallet signature). This package takes the bytes and nothing else; it imports no wallet
// code and cannot judge where they came from. They are not stretched, so they must be as
// unguessable as a key, and the same bytes must be produced again to unlock.

import { type Role, normalizeUsername, unlockSecret, vaultIdFor } from "./account_id";
import { type Credentials, NO_MATCH, type NoMatch, type UnlockResult, type WeakPassphrase, changeSlots } from "./accounts";
import { type Bytes, randomBytes } from "./bytes";
import { type VaultContext, kdfRounds } from "./context";
import { VaultError } from "./errors";
import { assertSlotLabel, externalSlotName, lockName } from "./format";
import { makeMaterialSlot, makePassphraseSlot, openMaterialSlot, openPassphraseSlot } from "./key_slots";
import { startSession, storedHead } from "./open";
import { checkNewPassphrase } from "./passphrase";
import { type MaterialSlot, nextRev, parseAccountRecord, storableRecord } from "./record";
import { RECOVERY_SECRET_BYTES, formatRecoveryCode, parseRecoveryCode } from "./recovery_code";
import { decoyDerivation } from "./sealed";
import type { VaultSession } from "./session";

/** How many bytes of key material an added slot takes. */
export const KEY_MATERIAL_BYTES = 32;
/** The most added slots one account may hold. */
export const MAX_EXTERNAL_SLOTS = 8;

// ---- recovery key ----------------------------------------------------------

/**
 * Makes a recovery key: a new code, and a slot holding the data key wrapped under it (replacing
 * any earlier one, whose code stops working). The code is returned once, to show; it is never
 * stored.
 */
export async function addRecoveryKey(ctx: VaultContext, credentials: Credentials): Promise<{ ok: true; code: string } | NoMatch> {
  let code = "";
  const changed = await changeSlots(ctx, credentials, async (record, dataKey) => {
    const secret = randomBytes(RECOVERY_SECRET_BYTES);
    const recovery = await makeMaterialSlot(record.id, dataKey, "recovery", secret, ctx.now());
    code = await formatRecoveryCode(secret);
    secret.fill(0);
    return { ...record.slots, recovery };
  });
  return "ok" in changed ? changed : { ok: true, code };
}

/** Takes the recovery key away; its code stops working here. */
export async function removeRecoveryKey(ctx: VaultContext, credentials: Credentials): Promise<{ ok: true } | NoMatch> {
  const changed = await changeSlots(ctx, credentials, async (record) => {
    const { recovery: _gone, ...rest } = record.slots;
    return rest;
  });
  return "ok" in changed ? changed : { ok: true };
}

/**
 * A forgotten passphrase replaced with the recovery key: the data key comes out of the recovery
 * slot and is wrapped under the new passphrase. No data is sealed again, and the recovery key
 * keeps working until a new one replaces it. NO_MATCH covers a mistyped code, a code for another
 * account, an account with no recovery key and no account at all, and each takes one slow key
 * derivation, because checking a code is otherwise almost free.
 *
 * Nothing is written until the key out of the recovery slot has opened the account's head. A
 * slot that opens but holds another key (an old record put back in part) gets DAMAGED and
 * leaves the passphrase slot, which may be the one copy of the key that works, as it was.
 */
export async function resetWithRecoveryKey(
  ctx: VaultContext,
  request: { username: string; role: Role; code: string; newPassphrase: string },
): Promise<UnlockResult | WeakPassphrase> {
  const username = normalizeUsername(request.username);
  const check = checkNewPassphrase(request.newPassphrase, username ?? "");
  if (!check.ok) return { ok: false, reason: "WEAK_PASSPHRASE", problems: check.problems };
  const noMatch = async (): Promise<NoMatch> => {
    await decoyDerivation(kdfRounds(ctx));
    return NO_MATCH;
  };
  if (!username) return noMatch();
  const id = await vaultIdFor(request.role, username);

  return ctx.serialise(lockName(id), async (): Promise<UnlockResult> => {
    const record = parseAccountRecord(await ctx.store.getAccount(id));
    const secret = await parseRecoveryCode(request.code);
    if (!record?.slots.recovery || !secret) return noMatch();
    const dataKey = await openMaterialSlot(id, record.slots.recovery, "recovery", secret, true);
    secret.fill(0);
    if (!dataKey) return noMatch();
    if (!(await storedHead(ctx, id, dataKey))) return { ok: false, reason: "DAMAGED" };

    const newSecret = unlockSecret(username, request.newPassphrase);
    const iterations = Math.max(record.slots.passphrase.kdf.iterations, kdfRounds(ctx));
    const next = storableRecord({ ...record, rev: nextRev(record.rev), slots: { ...record.slots, passphrase: await makePassphraseSlot(id, dataKey, newSecret, iterations) } });
    // The new slot is opened before it is stored: a slot that did not open would lock the account out.
    const key = await openPassphraseSlot(next, newSecret, false);
    if (!key) throw new VaultError("DAMAGED", "The new passphrase's key did not open");
    if (!(await ctx.store.putAccount(next, record.rev))) {
      throw new VaultError("BUSY", "The account's keys changed in another tab, so nothing was saved here. Try again.");
    }
    const session = await startSession(ctx, id, key, ctx.now());
    return session ? { ok: true, session } : { ok: false, reason: "DAMAGED" };
  });
}

// ---- slots from other key material -------------------------------------------

function checkedMaterial(material: Uint8Array): Bytes {
  if (!(material instanceof Uint8Array) || material.length !== KEY_MATERIAL_BYTES) {
    throw new VaultError("BAD_VALUE", `Key material for a slot is exactly ${KEY_MATERIAL_BYTES} bytes`);
  }
  return new Uint8Array(material);
}

/**
 * Adds a slot that `material` opens, under `label` (replacing a slot with the same label).
 * Takes the passphrase, as every change to the slots does.
 */
export async function addKeySlot(ctx: VaultContext, credentials: Credentials, label: string, material: Uint8Array): Promise<{ ok: true } | NoMatch> {
  const name = externalSlotName(label);
  const bytes = checkedMaterial(material);
  const changed = await changeSlots(ctx, credentials, async (record, dataKey) => {
    const external: Record<string, MaterialSlot> = { ...record.slots.external };
    external[label] = await makeMaterialSlot(record.id, dataKey, name, bytes, ctx.now());
    if (Object.keys(external).length > MAX_EXTERNAL_SLOTS) throw new VaultError("TOO_MANY", `An account holds at most ${MAX_EXTERNAL_SLOTS} added key slots`);
    return { ...record.slots, external };
  });
  bytes.fill(0);
  return "ok" in changed ? changed : { ok: true };
}

/** Removes an added slot. Resolves whether there was one under that label. */
export async function removeKeySlot(ctx: VaultContext, credentials: Credentials, label: string): Promise<{ ok: true; removed: boolean } | NoMatch> {
  assertSlotLabel(label);
  let removed = false;
  const changed = await changeSlots(ctx, credentials, async (record) => {
    const { [label]: _gone, ...kept } = record.slots.external ?? {};
    removed = Object.hasOwn(record.slots.external ?? {}, label);
    const { external: _old, ...rest } = record.slots;
    return Object.keys(kept).length === 0 ? rest : { ...rest, external: kept };
  });
  return "ok" in changed ? changed : { ok: true, removed };
}

/**
 * Opens an account with the key material of one of its added slots. A miss runs no decoy
 * derivation: the material is 32 random bytes that cannot be guessed at, and how long a miss
 * takes says only what `rolesHeld` and the stored data already say.
 */
export async function unlockWithKeySlot(ctx: VaultContext, request: { username: string; role: Role; label: string; material: Uint8Array }): Promise<UnlockResult> {
  const name = externalSlotName(request.label);
  const bytes = checkedMaterial(request.material);
  try {
    const username = normalizeUsername(request.username);
    if (!username) return NO_MATCH;
    const id = await vaultIdFor(request.role, username);
    const record = parseAccountRecord(await ctx.store.getAccount(id));
    const external = record?.slots.external;
    const slot = external && Object.hasOwn(external, request.label) ? external[request.label] : undefined;
    if (!slot) return NO_MATCH;
    const key = await openMaterialSlot(id, slot, name, bytes, false);
    if (!key) return NO_MATCH;
    const session = await startSession(ctx, id, key, ctx.now());
    return session ? { ok: true, session } : { ok: false, reason: "DAMAGED" };
  } finally {
    bytes.fill(0);
  }
}

/** Which slots an open account has besides its passphrase, for a settings page. Nothing secret. */
export async function describeKeySlots(ctx: VaultContext, session: VaultSession): Promise<{ recovery: { createdAt: number } | null; external: { label: string; createdAt: number }[] }> {
  const record = parseAccountRecord(await ctx.store.getAccount(session.id));
  if (!record) throw new VaultError("MISSING", "This account is no longer on this device");
  return {
    recovery: record.slots.recovery ? { createdAt: record.slots.recovery.createdAt } : null,
    external: Object.entries(record.slots.external ?? {})
      .map(([label, slot]) => ({ label, createdAt: slot.createdAt }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
