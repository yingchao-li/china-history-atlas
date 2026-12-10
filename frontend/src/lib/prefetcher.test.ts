import { describe, expect, it } from "vitest";
import { createYearThrottle, Ema, Prefetcher, type PrefetchJob } from "./prefetcher";

/** a job whose completion the test controls; records whether it was aborted */
function job(key: string) {
  let resolve!: () => void;
  const j: PrefetchJob & { aborted: boolean; started: boolean } = {
    key, aborted: false, started: false,
    run: (signal) =>
      new Promise((res, rej) => {
        j.started = true;
        resolve = () => res(key);
        signal.addEventListener("abort", () => {
          j.aborted = true;
          rej(new DOMException("aborted", "AbortError"));
        });
      }),
  };
  return Object.assign(j, { finish: () => resolve() });
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("Prefetcher", () => {
  it("runs at most `concurrency` jobs and starts the next one when a slot frees up", async () => {
    const p = new Prefetcher({ concurrency: 2 });
    const [a, b, c] = [job("a"), job("b"), job("c")];
    p.want([a, b, c]);
    expect([a.started, b.started, c.started]).toEqual([true, true, false]);
    expect(p.inflight).toBe(2);
    a.finish();
    await tick();
    expect(c.started).toBe(true);
    expect(p.stats.completed).toBe(1);
  });

  it("cancelAll aborts everything in flight and drops the queue", async () => {
    const p = new Prefetcher({ concurrency: 1 });
    const [a, b] = [job("a"), job("b")];
    p.want([a, b]);
    p.cancelAll();
    await tick();
    expect(a.aborted).toBe(true);
    expect(b.started).toBe(false);
    expect(p.inflight).toBe(0);
    expect(p.queued).toBe(0);
  });

  it("a new wish list keeps still-wanted running jobs, aborts the rest, and never duplicates a key", async () => {
    const p = new Prefetcher({ concurrency: 2 });
    const [a, b, c] = [job("a"), job("b"), job("c")];
    p.want([a, b]);
    const a2 = job("a");
    p.want([a2, c]); // b is no longer wanted; a keeps running (the duplicate is not started again)
    await tick();
    expect(b.aborted).toBe(true);
    expect(a.aborted).toBe(false);
    expect(a2.started).toBe(false);
    expect(c.started).toBe(true);
  });

  it("release hands a running job over to the foreground: later cancellations leave it alone", async () => {
    const p = new Prefetcher({ concurrency: 2 });
    const [a, b] = [job("a"), job("b")];
    p.want([a, b]);
    p.release("a"); // the user stepped onto year "a": the foreground now waits for this request
    p.cancelAll();
    await tick();
    expect(a.aborted).toBe(false);
    expect(b.aborted).toBe(true);
  });

  it("skips keys that are already cached or loading in the foreground", () => {
    const p = new Prefetcher({ isCached: (k) => k === "hot" });
    const [hot, cold] = [job("hot"), job("cold")];
    p.want([hot, cold]);
    expect(hot.started).toBe(false);
    expect(cold.started).toBe(true);
    expect(p.stats.skippedCached).toBe(1);
  });
});

describe("Ema", () => {
  it("starts at the first sample and moves towards new ones", () => {
    const e = new Ema(0.5);
    expect(e.value).toBeNull();
    e.push(100);
    e.push(200);
    expect(e.value).toBe(150);
  });
});

describe("createYearThrottle", () => {
  function setup(gap = 100, canFire: () => boolean = () => true) {
    let t = 0;
    const timers: { at: number; fn: () => void; id: number }[] = [];
    let id = 0;
    const out: number[] = [];
    const th = createYearThrottle((y) => out.push(y), () => gap, () => canFire(), {
      now: () => t,
      set: (fn, ms) => {
        timers.push({ at: t + ms, fn, id: ++id });
        return id;
      },
      clear: (h) => {
        const i = timers.findIndex((x) => x.id === h);
        if (i >= 0) timers.splice(i, 1);
      },
    });
    const advance = (ms: number) => {
      t += ms;
      for (const x of [...timers].sort((a, b) => a.at - b.at)) if (x.at <= t) { timers.splice(timers.indexOf(x), 1); x.fn(); }
    };
    return { th, out, advance };
  }

  it("emits the first change immediately and collapses a burst into one trailing update with the latest year", () => {
    const { th, out, advance } = setup(100);
    th.push(1);
    expect(out).toEqual([1]);
    for (let y = 2; y <= 6; y++) { advance(10); th.push(y); } // key repeat, 10 ms apart
    expect(out).toEqual([1]);
    advance(100);
    expect(out).toEqual([1, 6]);
  });

  it("goes out immediately again after a quiet period", () => {
    const { th, out, advance } = setup(100);
    th.push(1);
    advance(500);
    th.push(2);
    expect(out).toEqual([1, 2]);
  });

  it("flush emits the pending year at once; cancel drops it", () => {
    const { th, out, advance } = setup(100);
    th.push(1);
    advance(5);
    th.push(2);
    th.flush();
    expect(out).toEqual([1, 2]);
    advance(5);
    th.push(3);
    th.cancel();
    advance(500);
    expect(out).toEqual([1, 2]);
  });

  it("backpressure: nothing goes out while a request is in flight; kick() sends only the newest year", () => {
    let busy = false;
    const { th, out, advance } = setup(50, () => !busy);
    th.push(1);
    expect(out).toEqual([1]);
    busy = true; // year 1 is loading
    for (let y = 2; y <= 9; y++) { advance(30); th.push(y); }
    advance(1000);
    expect(out).toEqual([1]);
    busy = false;
    th.kick();
    expect(out).toEqual([1, 9]);
  });

  it("backpressure respects the gap: a kick right after an emission waits for the gap to elapse", () => {
    let busy = false;
    const { th, out, advance } = setup(100, () => !busy);
    th.push(1);
    busy = true;
    advance(10);
    th.push(2);
    busy = false;
    th.kick();
    expect(out).toEqual([1]);
    advance(100);
    expect(out).toEqual([1, 2]);
  });
});
