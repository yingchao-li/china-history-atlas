import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createScrubber } from "./scrub";

function setup(idleMs = 140) {
  const previews: (number | null)[] = [];
  const commits: number[] = [];
  const s = createScrubber({ onPreview: (y) => previews.push(y), onCommit: (y) => commits.push(y), idleMs });
  return { s, previews, commits };
}

describe("timeline scrubber", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("a drag commits once, at the end, and never fetches on the way", () => {
    const { s, previews, commits } = setup();
    s.down(100, 1000);
    for (let i = 1; i <= 50; i++) s.move(100 + i * 6, 1000 + i * 10); // fast: always inside the idle window
    vi.advanceTimersByTime(100);
    expect(commits).toEqual([]);
    s.up();
    expect(commits).toEqual([1500]);
    expect(previews.at(-1)).toBeNull();
    expect(previews.filter((p) => p !== null)).toHaveLength(51);
  });

  it("releasing a drag that started on a period block does NOT jump to the block's start (II-A bug)", () => {
    const { s, commits } = setup();
    s.down(200, 1985, -770); // pressed on a block whose own year is -770
    s.move(180, 1960);
    s.move(150, 1900);
    s.up();
    expect(commits).toEqual([1900]);
  });

  it("a click without movement on a jump target commits the target's year", () => {
    const { s, commits } = setup();
    s.down(200, 1985, 618);
    s.move(201, 1986); // jitter below the threshold
    s.up();
    expect(commits).toEqual([618]);
  });

  it("a click on empty timeline seeks to the pointer's year", () => {
    const { s, commits } = setup();
    s.down(200, 1234);
    s.up();
    expect(commits).toEqual([1234]);
  });

  it("pausing mid-drag commits the preview year so the map can catch up", () => {
    const { s, commits } = setup(140);
    s.down(0, 100);
    s.move(50, 200);
    vi.advanceTimersByTime(139);
    expect(commits).toEqual([]);
    vi.advanceTimersByTime(2);
    expect(commits).toEqual([200]);
    s.move(80, 260); // still dragging
    s.up();
    expect(commits).toEqual([200, 260]);
  });

  it("cancel drops the gesture without committing", () => {
    const { s, commits, previews } = setup();
    s.down(0, 100);
    s.move(50, 200);
    s.cancel();
    vi.advanceTimersByTime(1000);
    expect(commits).toEqual([]);
    expect(previews.at(-1)).toBeNull();
    s.move(60, 300); // ignored: not active
    s.up();
    expect(commits).toEqual([]);
  });
});
