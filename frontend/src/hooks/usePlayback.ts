import { useEffect, useRef } from "react";
import { useAtlas } from "@/stores/atlasStore";
import { MAX_YEAR, MIN_YEAR } from "@/lib/years";

/** Frame-locked playback: the next step happens only after the current year's data
 *  has loaded (``ready``), so the map never skips frames on a slow connection. */
export function usePlayback(ready: boolean) {
  const playing = useAtlas((s) => s.playing);
  const year = useAtlas((s) => s.year);
  const direction = useAtlas((s) => s.direction);
  const speed = useAtlas((s) => s.speed);
  const tickMs = useAtlas((s) => s.tickMs);
  const step = useAtlas((s) => s.step);
  const setPlaying = useAtlas((s) => s.setPlaying);
  const last = useRef(0);

  useEffect(() => {
    if (!playing || !ready) return;
    if ((direction > 0 && year >= MAX_YEAR) || (direction < 0 && year <= MIN_YEAR)) {
      setPlaying(false);
      return;
    }
    const wait = Math.max(0, tickMs - (performance.now() - last.current));
    const t = setTimeout(() => {
      last.current = performance.now();
      step(direction * speed);
    }, wait);
    return () => clearTimeout(t);
  }, [playing, ready, year, direction, speed, tickMs, step, setPlaying]);
}

/** Keyboard: ←/→ step one year (Shift = 10), space toggles playback. */
export function useKeyboardShortcuts() {
  const step = useAtlas((s) => s.step);
  const setPlaying = useAtlas((s) => s.setPlaying);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.key === "ArrowRight") step(e.shiftKey ? 10 : 1);
      else if (e.key === "ArrowLeft") step(e.shiftKey ? -10 : -1);
      else if (e.key === " ") {
        e.preventDefault();
        setPlaying(!useAtlas.getState().playing);
      } else return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, setPlaying]);
}
