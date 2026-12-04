// A concurrency limit: at most `max` holders at once, the rest wait in order. A waiter whose
// signal aborts leaves the queue without ever holding a place.

export type Limiter = {
  /** Resolves with a release function once a place is free, or with null if `signal` aborts first. */
  acquire(signal?: AbortSignal): Promise<(() => void) | null>;
  /** How many hold a place now, and how many wait. For tests and diagnostics. */
  readonly active: number;
  readonly waiting: number;
};

export function createLimiter(max: number): Limiter {
  let active = 0;
  const queue: { grant: () => void }[] = [];

  const release = () => {
    const next = queue.shift();
    if (next) next.grant();
    else active--;
  };

  const once = () => {
    let used = false;
    return () => {
      if (used) return;
      used = true;
      release();
    };
  };

  return {
    get active() {
      return active;
    },
    get waiting() {
      return queue.length;
    },
    acquire(signal) {
      if (signal?.aborted) return Promise.resolve(null);
      if (active < max) {
        active++;
        return Promise.resolve(once());
      }
      return new Promise((resolve) => {
        const entry = {
          grant: () => {
            signal?.removeEventListener("abort", onAbort);
            resolve(once());
          },
        };
        const onAbort = () => {
          const at = queue.indexOf(entry);
          if (at !== -1) queue.splice(at, 1);
          resolve(null);
        };
        queue.push(entry);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    },
  };
}
