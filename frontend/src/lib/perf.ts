/**
 * Opt-in performance instrumentation. Everything here is inert unless the page is opened with `?perf=1`
 * (or `localStorage.atlasPerf = "1"`), so it costs one boolean check in normal use.
 *
 * The benchmark runner (frontend/tests/perf/bench.mjs) reads `window.__atlasPerf` to learn:
 *   - how many map instances were created / destroyed,
 *   - how many GeoJSON `setData` calls happened, per source,
 *   - React commits and actual render time per component (needs the profiling build: `npm run build:profile`),
 *   - when a year's data finished rendering (map `idle`) relative to when the year was requested.
 */
import { Profiler, createElement, type ReactNode } from "react";
import type { Map as MLMap } from "maplibre-gl";

export interface PerfState {
  enabled: boolean;
  mapInits: number;
  mapRemoves: number;
  setData: Record<string, number>;
  setDataFeatures: number;
  renders: Record<string, { commits: number; actualMs: number; maxMs: number }>;
  marks: { name: string; t: number; detail?: unknown }[];
  map: MLMap | null;
  [k: string]: unknown;
}

declare global {
  interface Window {
    __atlasPerf?: PerfState;
  }
}

function detect(): boolean {
  try {
    if (typeof window === "undefined") return false;
    if (new URLSearchParams(window.location.search).get("perf") === "1") return true;
    return window.localStorage?.getItem("atlasPerf") === "1";
  } catch {
    return false;
  }
}

export const perfEnabled = detect();

export const perfState: PerfState = {
  enabled: perfEnabled,
  mapInits: 0,
  mapRemoves: 0,
  setData: {},
  setDataFeatures: 0,
  renders: {},
  marks: [],
  map: null,
};

if (perfEnabled && typeof window !== "undefined") window.__atlasPerf = perfState;

export function perfMark(name: string, detail?: unknown) {
  if (!perfEnabled) return;
  perfState.marks.push({ name, t: performance.now(), detail });
  if (perfState.marks.length > 5000) perfState.marks.splice(0, 1000);
}

export function perfCount(key: "mapInits" | "mapRemoves") {
  if (perfEnabled) perfState[key] += 1;
}

export function perfSetData(source: string, data: unknown) {
  if (!perfEnabled) return;
  perfState.setData[source] = (perfState.setData[source] ?? 0) + 1;
  // size is only estimated for non-trivial payloads to keep the probe itself cheap
  const f = (data as { features?: unknown[] } | null | undefined)?.features;
  if (f && f.length) perfState.setDataFeatures += f.length;
}

/** Per-layer cache accounting for /api/map: layers served from the cache vs downloaded, and evicted-while-in-flight refetches. */
export function perfLayerLoad(reused: number, fetched: number, refetches: number) {
  if (!perfEnabled) return;
  const s = perfState as unknown as Record<string, number>;
  s.layersReused = (s.layersReused ?? 0) + reused;
  s.layersFetched = (s.layersFetched ?? 0) + fetched;
  s.layerRefetches = (s.layerRefetches ?? 0) + refetches;
}

/** Number of `setData` calls skipped because the layer's geometry object had not changed. */
export function perfSetDataSkipped(source: string) {
  if (!perfEnabled) return;
  const s = perfState as unknown as { setDataSkipped?: Record<string, number> };
  const m = (s.setDataSkipped ??= {});
  m[source] = (m[source] ?? 0) + 1;
}

/** `<PerfProfiler id="x">…</PerfProfiler>` — counts commits per component when perf is on. */
export function PerfProfiler({ id, children }: { id: string; children: ReactNode }) {
  if (!perfEnabled) return children as never;
  return createElement(
    Profiler,
    {
      id,
      onRender: (_id: string, _phase: string, actualDuration: number) => {
        const r = (perfState.renders[id] ??= { commits: 0, actualMs: 0, maxMs: 0 });
        r.commits += 1;
        r.actualMs += actualDuration;
        r.maxMs = Math.max(r.maxMs, actualDuration);
      },
    },
    children,
  );
}
