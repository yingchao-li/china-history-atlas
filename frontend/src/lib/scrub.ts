/**
 * Timeline scrubbing: what a drag, a click and a pause mean.
 *
 *  - While the pointer moves, only a *preview* year changes (cursor, year text, label chip). Nothing is
 *    fetched, so a drag across 800 years costs no requests until the user stops.
 *  - If the pointer rests for `idleMs` the preview year is committed, so the map catches up while the
 *    drag is still in progress.
 *  - On release the final year is committed once.
 *  - A press-and-release without movement on a "jump" target (a period block, a river event) commits that
 *    target's own year. Anything that moved is a drag and never counts as a click on what it started on
 *    (this was the "year jumps back to the start of the dynasty" bug of Phase II-A).
 */
export interface ScrubOptions {
  /** `null` ends the preview. */
  onPreview: (year: number | null) => void;
  onCommit: (year: number) => void;
  idleMs?: number;
  /** Pointer travel (px) below which a press is still a click. */
  moveThresholdPx?: number;
}

export interface Scrubber {
  down: (x: number, year: number, jumpYear?: number | null) => void;
  move: (x: number, year: number) => void;
  up: () => void;
  cancel: () => void;
  readonly active: boolean;
  readonly moved: boolean;
}

export function createScrubber(o: ScrubOptions): Scrubber {
  const idleMs = o.idleMs ?? 140;
  const thr = o.moveThresholdPx ?? 4;
  let active = false;
  let moved = false;
  let startX = 0;
  let last: number | null = null;
  let jump: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  return {
    get active() { return active; },
    get moved() { return moved; },
    down(x, year, jumpYear = null) {
      clear();
      active = true;
      moved = false;
      startX = x;
      last = year;
      jump = jumpYear;
      o.onPreview(year);
    },
    move(x, year) {
      if (!active) return;
      if (!moved && Math.abs(x - startX) >= thr) moved = true;
      if (!moved) return;
      if (year !== last) {
        last = year;
        o.onPreview(year);
      }
      clear();
      timer = setTimeout(() => {
        if (active && last !== null) o.onCommit(last);
      }, idleMs);
    },
    up() {
      if (!active) return;
      active = false;
      clear();
      const target = !moved && jump !== null ? jump : last;
      if (target !== null) o.onCommit(target);
      o.onPreview(null);
    },
    cancel() {
      if (!active) return;
      active = false;
      clear();
      o.onPreview(null);
    },
  };
}
