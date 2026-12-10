/**
 * Background prefetch scheduler for the map payloads.
 *
 * Rules (II-B):
 *  - a foreground request always wins: `cancelAll()` aborts every prefetch in flight and empties the queue;
 *  - at most `concurrency` prefetches run at once (default 2) — they must never starve a foreground request of
 *    connections or server time;
 *  - the same key is never requested twice (dedupe against the queue, the running set and `isCached`);
 *  - the caller decides *what* to prefetch (1–2 years in the direction of travel) and *when* (only when idle,
 *    never while scrubbing or holding a key); this class only enforces the limits and the cancellation.
 */
export interface PrefetchJob {
  key: string;
  run: (signal: AbortSignal) => Promise<unknown>;
}

export interface PrefetcherOptions {
  concurrency?: number;
  /** already loaded / loading in the foreground → skip */
  isCached?: (key: string) => boolean;
}

export class Prefetcher {
  private queue: PrefetchJob[] = [];
  private running = new Map<string, AbortController>();
  private readonly concurrency: number;
  private readonly isCached: (key: string) => boolean;
  /** counters, for the perf report */
  stats = { started: 0, completed: 0, aborted: 0, skippedCached: 0 };

  constructor(o: PrefetcherOptions = {}) {
    this.concurrency = o.concurrency ?? 2;
    this.isCached = o.isCached ?? (() => false);
  }

  get inflight() {
    return this.running.size;
  }
  get queued() {
    return this.queue.length;
  }

  /** Replace the wish list. Jobs already running that are still wanted keep running; the rest are aborted. */
  want(jobs: PrefetchJob[]) {
    const keys = new Set(jobs.map((j) => j.key));
    for (const [k, ac] of this.running) {
      if (!keys.has(k)) {
        ac.abort();
        this.running.delete(k);
        this.stats.aborted++;
      }
    }
    this.queue = jobs.filter((j) => !this.running.has(j.key));
    this.pump();
  }

  /**
   * The foreground now wants this very key (it joined the running request): stop managing it, so neither
   * `want` nor `cancelAll` can abort a request somebody is waiting for.
   */
  release(key: string) {
    this.running.delete(key);
    this.queue = this.queue.filter((j) => j.key !== key);
  }

  /** Abort everything: called as soon as a foreground request starts. */
  cancelAll() {
    this.queue = [];
    for (const ac of this.running.values()) {
      ac.abort();
      this.stats.aborted++;
    }
    this.running.clear();
  }

  private pump() {
    while (this.running.size < this.concurrency && this.queue.length) {
      const job = this.queue.shift()!;
      if (this.running.has(job.key)) continue;
      if (this.isCached(job.key)) {
        this.stats.skippedCached++;
        continue;
      }
      const ac = new AbortController();
      this.running.set(job.key, ac);
      this.stats.started++;
      job
        .run(ac.signal)
        .then(() => {
          if (!ac.signal.aborted) this.stats.completed++;
        })
        .catch(() => {
          /* aborted or failed: a prefetch is only an optimisation */
        })
        .finally(() => {
          // a newer job may have taken this key after an abort; only release our own slot
          if (this.running.get(job.key) === ac) this.running.delete(job.key);
          this.pump();
        });
    }
  }
}

/**
 * Exponential moving average used to adapt the request cadence to how long loads really take.
 * `alpha` weights the newest sample.
 */
export class Ema {
  private v: number | null = null;
  constructor(private readonly alpha = 0.3) {}
  push(x: number) {
    this.v = this.v === null ? x : this.v + this.alpha * (x - this.v);
  }
  get value(): number | null {
    return this.v;
  }
}

/**
 * Leading + trailing throttle with backpressure for the foreground year.
 *  - the first change goes out immediately;
 *  - changes arriving faster than `gap()` ms collapse into one trailing update carrying the latest value
 *    (key-repeat, scrubbing);
 *  - while `canFire()` is false (a request is still in flight) nothing is emitted; call `kick()` when it clears.
 * So there is never more than one outstanding foreground request, and the one that goes out next is always the
 * newest year, not a stale intermediate one. `now`/`set`/`clear` are injectable for tests.
 */
export function createYearThrottle(
  emit: (year: number) => void,
  gap: () => number,
  canFire: () => boolean = () => true,
  clock: { now: () => number; set: (fn: () => void, ms: number) => unknown; clear: (h: unknown) => void } = {
    now: () => performance.now(),
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  },
) {
  let last = -Infinity;
  let pending: number | null = null;
  let handle: unknown = null;
  const fire = () => {
    const y = pending!;
    pending = null;
    last = clock.now();
    emit(y);
  };
  const clearTimer = () => {
    if (handle !== null) clock.clear(handle);
    handle = null;
  };
  const tryFire = () => {
    if (pending === null || !canFire()) return;
    const wait = last + gap() - clock.now();
    if (wait <= 0) {
      clearTimer();
      fire();
    } else if (handle === null) {
      handle = clock.set(() => {
        handle = null;
        tryFire();
      }, wait);
    }
  };
  return {
    push(y: number) {
      pending = y;
      tryFire();
    },
    /** the blocking condition may have cleared (the in-flight request finished) */
    kick: tryFire,
    /** emit the pending value now (e.g. on pointer release), ignoring the gap but not the backpressure */
    flush() {
      clearTimer();
      if (pending !== null && canFire()) fire();
    },
    cancel() {
      clearTimer();
      pending = null;
    },
    get pending() {
      return pending;
    },
  };
}
