// One write at a time per account. Sealing is asynchronous, so a write cannot stay inside one
// storage transaction from its read to its save; a lock around the whole read-change-save
// keeps two writes from working on the same starting point.
//
// Two layers: a queue inside this tab, and the browser's Web Locks across tabs where it has
// them. Where it does not, the store's own compare-and-write still refuses the second of two
// writes that started from the same head, and the session tries that one again.

export type Serialise = <T>(name: string, fn: () => Promise<T>) => Promise<T>;

/** The part of the browser's lock manager this needs; passed in by tests. */
export type LockManagerLike = { request<T>(name: string, callback: () => Promise<T>): Promise<T> };

const browserLocks = (): LockManagerLike | undefined => (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator?.locks;

/** A serialiser with a queue of its own. One per tab is what the app wants; tests make one per pretend tab. */
export function createSerialiser(locks: LockManagerLike | undefined = browserLocks()): Serialise {
  const tails = new Map<string, Promise<void>>();
  return <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    const before = tails.get(name) ?? Promise.resolve();
    const run = before.then(() => (locks ? locks.request(name, fn) : fn()));
    const tail = run.then(
      () => {},
      () => {},
    );
    tails.set(name, tail);
    void tail.then(() => {
      if (tails.get(name) === tail) tails.delete(name);
    });
    return run;
  };
}

/** The queue every context in this tab shares unless it is given another. */
export const tabSerialiser: Serialise = createSerialiser();
