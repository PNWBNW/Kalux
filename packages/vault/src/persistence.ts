// Asking the browser to keep this site's storage. By default it is "best effort": when the
// device runs short of space the browser may clear it without asking. A persistent grant keeps
// it until the person clears it themselves.
//
// What this cannot do: stop an app that embeds a browser from wiping its own browser's data, or
// make a browser grant persistence at all. The answer is for showing to the person, and a saved
// account file stays the real safety net.
//
// Nothing is stored or sent: the browser keeps the grant itself.

/** The part of the browser's storage manager this needs; passed in by tests. */
export type StorageManagerLike = { persisted?: () => Promise<boolean>; persist?: () => Promise<boolean> };

/** Whether this browser keeps the vault: granted, not granted (it may be cleared), or it cannot say. */
export type Persistence = "persistent" | "best_effort" | "unsupported";

const browserStorage = (): StorageManagerLike | undefined => (globalThis as { navigator?: { storage?: StorageManagerLike } }).navigator?.storage;

/** What this browser has granted, without asking for anything. */
export async function persistence(storage: StorageManagerLike | undefined = browserStorage()): Promise<Persistence> {
  if (!storage?.persisted) return "unsupported";
  try {
    return (await storage.persisted()) ? "persistent" : "best_effort";
  } catch {
    return "unsupported";
  }
}

/** Asks for a persistent grant when storage is not persistent yet. Quiet in most browsers; never throws. */
export async function requestPersistence(storage: StorageManagerLike | undefined = browserStorage()): Promise<Persistence> {
  const now = await persistence(storage);
  if (now !== "best_effort" || !storage?.persist) return now;
  try {
    return (await storage.persist()) ? "persistent" : "best_effort";
  } catch {
    return "best_effort";
  }
}
