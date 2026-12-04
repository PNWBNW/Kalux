// ---------------------------------------------------------------------------
// Reading a stored collection back: versions and migrations.
//
// Every collection an account keeps in the vault is a JSON object with a
// version, `v`. Data from disk is untrusted (another tab, an older version
// of this app, a hand edit, a damaged file), so it is parsed on the way out
// and never trusted for its shape. Reading gives a typed answer, never a
// crash:
//
//   ok               the value, and whether it was migrated from an older version
//   damaged          not a value of this collection at its version
//   unknown_version  no version, or one this app never wrote
//   newer_version    written by a newer version of this app; left as it is
//   unknown_name     no collection of that name exists
//
// A migration turns version n into version n + 1. Reading an older value
// runs each step in turn and then parses the result as the current version.
// A step that throws or gives something the parser refuses reads as damaged.
// The migrated value is not written back here: that is the caller's choice.
// ---------------------------------------------------------------------------

import { type Result, isRecord } from "./result";

export type Migration = (old: Record<string, unknown>) => unknown;

export type Schema<T> = {
  /** The version this app writes. */
  readonly version: number;
  /** Checks a value at the current version. */
  readonly parse: (raw: unknown) => Result<T, "damaged">;
  /** `migrations[n]` turns version n into n + 1, for every n from the oldest kept version up to `version - 1`. */
  readonly migrations: Readonly<Record<number, Migration>>;
};

export type ReadFailure = "damaged" | "unknown_version" | "newer_version" | "unknown_name";
export type Read<T> = { readonly ok: true; readonly value: T; readonly migrated: boolean } | { readonly ok: false; readonly reason: ReadFailure };

export function readWith<T>(schema: Schema<T>, raw: unknown): Read<T> {
  if (!isRecord(raw)) return { ok: false, reason: "damaged" };
  const v = raw.v;
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1) return { ok: false, reason: "unknown_version" };
  if (v > schema.version) return { ok: false, reason: "newer_version" };
  let value: unknown = raw;
  for (let at = v; at < schema.version; at++) {
    const step = schema.migrations[at];
    if (!step) return { ok: false, reason: "unknown_version" };
    try {
      value = step(value as Record<string, unknown>);
    } catch {
      return { ok: false, reason: "damaged" };
    }
    if (!isRecord(value) || value.v !== at + 1) return { ok: false, reason: "damaged" };
  }
  const parsed = schema.parse(value);
  return parsed.ok ? { ok: true, value: parsed.value, migrated: v !== schema.version } : { ok: false, reason: "damaged" };
}

/** A schema with no migrations yet (its first version). */
export const firstVersion = <T>(parse: (raw: unknown) => Result<T, "damaged">): Schema<T> => ({ version: 1, parse, migrations: {} });
