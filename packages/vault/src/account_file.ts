// A saved account: the ".kalux" file.
//
// The file is the account exactly as it is stored: the key slots, the sealed head and every
// sealed collection the head names. Nothing in it is opened to make it, so it is as private as
// the stored account and no more: whoever has the file can guess at the passphrase offline, as
// they could with a copy of the device's storage.
//
// Opening a file checks everything before anything is written: that it is this app's format,
// that it is the account the person named, that their secret opens its key slot, that the head
// opens, and that every collection the head names is present, is the ciphertext the head names,
// and opens. A file from another account, another format or another app is refused. A file
// older than the account already on the device is refused unless the person says to go back.

import { type Role, normalizeUsername, unlockSecret, vaultIdFor } from "./account_id";
import type { VaultContext } from "./context";
import { VaultError } from "./errors";
import { ACCOUNT_FILE_FORMAT, ACCOUNT_FILE_VERSION, HEAD_ROW, dataAad, lockName } from "./format";
import { nonceOf } from "./head";
import { openMaterialSlot, openPassphraseSlot } from "./key_slots";
import { headOfAccount, startSession } from "./open";
import { type AccountRecord, type BlobRow, type FileRow, parseAccountRecord, parseBlobRow, rowFromFile, rowToFile } from "./record";
import { parseRecoveryCode } from "./recovery_code";
import { decoyDerivation, open } from "./sealed";
import { type VaultSession, sessionKey } from "./session";

type AccountFile = { format: typeof ACCOUNT_FILE_FORMAT; version: typeof ACCOUNT_FILE_VERSION; account: AccountRecord; head: FileRow; rows: FileRow[] };

export type ImportResult =
  | { ok: true; session: VaultSession; replaced: boolean }
  | {
      ok: false;
      reason:
        /** Not a saved account of this app: other text, another app's file, or a file changed by hand. */
        | "NOT_A_KALUX_FILE"
        /** A saved account from a newer version of this app. */
        | "NEWER_VERSION"
        /** A saved account, but not of the username and role given. */
        | "WRONG_ACCOUNT"
        /** The passphrase or recovery key does not open it. */
        | "NO_MATCH"
        /** The secret opens the key, but the contents are damaged, incomplete or were changed. */
        | "DAMAGED"
        /** The account is already on this device and `replace` was not asked for. */
        | "EXISTS"
        /** The account on this device is newer than the file and `acceptOlder` was not asked for. */
        | "OLDER_THAN_DEVICE";
    };

/**
 * The account as text for a ".kalux" file, still sealed. The stored rows are checked against
 * the head first, so a file is never written from an account that would not open again.
 */
export async function exportAccount(ctx: VaultContext, session: VaultSession): Promise<string> {
  const key = sessionKey(session);
  const stored = await ctx.store.snapshot(session.id);
  if (!stored) throw new VaultError("MISSING", "This account is no longer on this device");
  const account = parseAccountRecord(stored.account);
  const rows = new Map<string, BlobRow>();
  for (const raw of stored.rows) {
    const row = parseBlobRow(raw);
    if (row) rows.set(row.row, row);
  }
  const headRow = rows.get(HEAD_ROW) ?? null;
  const head = await headOfAccount(key, session.id, headRow);
  if (!account || account.id !== session.id || !headRow || !head) throw new VaultError("DAMAGED", "The stored account is damaged, so it was not saved to a file");
  const named: BlobRow[] = [];
  for (const entry of head.collections.values()) {
    const row = rows.get(entry.row);
    if (!row || nonceOf(row) !== entry.nonce) throw new VaultError("ROLLED_BACK", "The stored account is not the latest this account wrote, so it was not saved to a file");
    named.push(row);
  }
  const file: AccountFile = { format: ACCOUNT_FILE_FORMAT, version: ACCOUNT_FILE_VERSION, account, head: rowToFile(headRow), rows: named.map(rowToFile) };
  return JSON.stringify(file);
}

type Parsed = { account: AccountRecord; head: BlobRow; rows: Map<string, BlobRow> };

function parseAccountFile(text: string): Parsed | "NOT_A_KALUX_FILE" | "NEWER_VERSION" {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return "NOT_A_KALUX_FILE";
  }
  const file = json as Partial<Record<keyof AccountFile, unknown>> | null;
  if (typeof file !== "object" || file === null || file.format !== ACCOUNT_FILE_FORMAT) return "NOT_A_KALUX_FILE";
  if (typeof file.version === "number" && Number.isInteger(file.version) && file.version > ACCOUNT_FILE_VERSION) return "NEWER_VERSION";
  if (file.version !== ACCOUNT_FILE_VERSION || !Array.isArray(file.rows)) return "NOT_A_KALUX_FILE";
  const account = parseAccountRecord(file.account);
  const head = rowFromFile(file.head);
  if (!account || !head || head.row !== HEAD_ROW) return "NOT_A_KALUX_FILE";
  const rows = new Map<string, BlobRow>();
  for (const raw of file.rows as unknown[]) {
    const row = rowFromFile(raw);
    if (!row || row.row === HEAD_ROW || rows.has(row.row)) return "NOT_A_KALUX_FILE";
    rows.set(row.row, row);
  }
  return { account, head, rows };
}

/** What opens the file: the account's passphrase, or its recovery key. */
export type FileSecret = { passphrase: string } | { recoveryCode: string };

/**
 * Opens a saved account and stores it on this device. `replace` lets it take the place of the
 * same account already here; `acceptOlder` lets it do so even when the one here is newer.
 * Opened with a recovery key, the account keeps the passphrase the file was saved with: set a
 * new one with resetWithRecoveryKey.
 */
export async function importAccount(
  ctx: VaultContext,
  request: { file: string; username: string; role: Role } & FileSecret,
  options: { replace?: boolean; acceptOlder?: boolean } = {},
): Promise<ImportResult> {
  const parsed = parseAccountFile(request.file);
  if (typeof parsed === "string") return { ok: false, reason: parsed };
  const { account, head: headRow, rows } = parsed;

  const username = normalizeUsername(request.username);
  const id = username ? await vaultIdFor(request.role, username) : null;
  if (!username || id !== account.id) return { ok: false, reason: "WRONG_ACCOUNT" };

  let key: CryptoKey | null = null;
  if ("passphrase" in request) {
    key = await openPassphraseSlot(account, unlockSecret(username, request.passphrase), false);
  } else {
    const secret = await parseRecoveryCode(request.recoveryCode);
    if (secret && account.slots.recovery) key = await openMaterialSlot(id, account.slots.recovery, "recovery", secret, false);
    secret?.fill(0);
    // Checking a recovery key is almost free, so a wrong one is made to cost a slow derivation.
    if (!key) await decoyDerivation(ctx.iterations);
  }
  if (!key) return { ok: false, reason: "NO_MATCH" };

  const head = await headOfAccount(key, id, headRow);
  if (!head) return { ok: false, reason: "DAMAGED" };
  // Exactly the rows the head names, each the ciphertext it names, each opening as that collection.
  if (rows.size !== head.collections.size) return { ok: false, reason: "DAMAGED" };
  for (const [name, entry] of head.collections) {
    const row = rows.get(entry.row);
    if (!row || nonceOf(row) !== entry.nonce || !(await open(key, row, dataAad(id, name)))) return { ok: false, reason: "DAMAGED" };
  }

  return ctx.serialise(lockName(id), async (): Promise<ImportResult> => {
    const existing = await ctx.store.snapshot(id);
    if (existing && !options.replace) return { ok: false, reason: "EXISTS" };
    let rev = account.rev;
    if (existing) {
      // When the account here opens under the same key, its head says which of the two is newer.
      const stored = existing.rows.map(parseBlobRow).find((row) => row?.row === HEAD_ROW) ?? null;
      const here = await headOfAccount(key, id, stored);
      if (here && here.seq > head.seq && !options.acceptOlder) return { ok: false, reason: "OLDER_THAN_DEVICE" };
      rev = Math.max(rev, parseAccountRecord(existing.account)?.rev ?? 0) + 1;
    }
    await ctx.store.replaceAccount({ ...account, rev }, [headRow, ...rows.values()]);
    const session = await startSession(ctx, id, key, ctx.now());
    if (!session) throw new VaultError("DAMAGED", "The saved account did not open after it was stored");
    return { ok: true, session, replaced: existing !== null };
  });
}
