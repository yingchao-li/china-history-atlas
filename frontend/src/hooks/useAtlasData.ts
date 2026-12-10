import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { createYearThrottle, Ema, Prefetcher } from "@/lib/prefetcher";
import { api } from "@/services/api";
import { loadMap } from "@/services/mapLoader";
import { useAtlas } from "@/stores/atlasStore";
import { stepYear } from "@/lib/years";
import { FOREIGN_END_YEAR, FOREIGN_FIRST_YEAR, foreignForYear, foreignSignature } from "@/lib/foreign";
import type { ForeignYear } from "@/types/atlas";

const STATIC = { staleTime: Infinity, gcTime: Infinity } as const;

export const useYears = () => useQuery({ queryKey: ["years"], queryFn: api.years, ...STATIC });
export const useSources = () => useQuery({ queryKey: ["sources"], queryFn: api.sources, ...STATIC });
export const useCoverage = () => useQuery({ queryKey: ["coverage"], queryFn: api.coverage, ...STATIC });
export const useBasemap = () => useQuery({ queryKey: ["basemap"], queryFn: api.basemap, ...STATIC });
export const useReference = () => useQuery({ queryKey: ["reference"], queryFn: api.reference, ...STATIC });
export const useEventTimeline = () => useQuery({ queryKey: ["event-timeline"], queryFn: api.eventTimeline, ...STATIC });
export const useYellowRiverEvents = () => useQuery({ queryKey: ["yr-events"], queryFn: api.yellowRiverEvents, ...STATIC });
export const useYellowRiverCourses = () => useQuery({ queryKey: ["yr-courses"], queryFn: api.yellowRiverCourses, ...STATIC });
export const usePopulation = () => useQuery({ queryKey: ["population"], queryFn: api.population, ...STATIC });
/** Regional records (≈100 KB gzipped, static): fetched once, only where `enabled` (population mode or page). */
export const usePopulationRegional = (enabled = true) =>
  useQuery({ queryKey: ["population-regional"], queryFn: api.populationRegional, enabled, ...STATIC });
/** Late-Qing spheres of influence, leased territories and treaty ports. One small static payload
 *  (~36 KB gzip) for all years; it is only requested once a visible layer needs it. */
export const useForeignInfluence = (enabled: boolean) =>
  useQuery({ queryKey: ["foreign-influence"], queryFn: api.foreignInfluence, enabled, ...STATIC });
/** The foreign-influence features valid in `year`, or null. The result keeps its identity while the set of
 *  features is unchanged, so stepping through years does not re-upload identical data to the map. */
export function useForeignYear(year: number): ForeignYear | null {
  const layers = useAtlas((s) => s.layers);
  const wanted = layers.foreign_spheres.visible || layers.foreign_territories.visible || layers.treaty_ports.visible;
  const q = useForeignInfluence(wanted && year >= FOREIGN_FIRST_YEAR && year < FOREIGN_END_YEAR);
  const last = useRef<{ sig: string; data: unknown; value: ForeignYear | null }>({ sig: "none", data: undefined, value: null });
  return useMemo(() => {
    const next = foreignForYear(q.data, year);
    const sig = foreignSignature(next);
    if (last.current.sig === sig && last.current.data === q.data) return last.current.value;
    last.current = { sig, data: q.data, value: next };
    return next;
  }, [q.data, year]);
}

export const useAreaSeries = (source = "jiangshan") =>
  useQuery({ queryKey: ["area-series", source], queryFn: () => api.areaSeries(source), ...STATIC });

/** Cadence of foreground map requests and what the last ones cost; shared by all `useMapData` users. */
const loadMs = new Ema(0.3);
const prefetcher = new Prefetcher({ concurrency: 2 });
/** parsed map payloads kept (they share geometry through the layer cache, so this bounds memory, not requests) */
const KEEP_MAP_QUERIES = 48;

const mapKey = (y: number, source: string, modernView: string) => ["map", y, source, modernView] as const;
const keyStr = (y: number, source: string, modernView: string) => `${y}|${source}|${modernView}`;

function trimMapQueries(qc: QueryClient) {
  const idle = qc
    .getQueryCache()
    .findAll({ queryKey: ["map"] })
    .filter((q) => q.getObserversCount() === 0 && q.state.data !== undefined)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
  for (const q of idle.slice(KEEP_MAP_QUERIES)) qc.removeQueries({ queryKey: q.queryKey, exact: true });
}

/**
 * Foreground year for the map: follows the selected year, but a burst of changes (held arrow key, quick clicks)
 * produces at most one request per `gap` ms — the gap tracks how long loads actually take — and never a second
 * request while the first is still in flight (it is replaced by the newest year once it finishes), so abandoned
 * requests do not pile up on the server. `busy` is whether the foreground request is loading; a request that
 * has been loading for more than `STUCK_MS` no longer blocks, so a hung connection cannot freeze stepping.
 */
const STUCK_MS = 2500;
function useLoadYear(selected: number, enabled: boolean, busy: boolean) {
  const [loadYear, setLoadYear] = useState(selected);
  const busySince = useRef<number | null>(null);
  busySince.current = busy ? (busySince.current ?? performance.now()) : null;
  const throttle = useMemo(
    () =>
      createYearThrottle(
        setLoadYear,
        () => Math.min(250, Math.max(50, (loadMs.value ?? 0) * 0.8)),
        () => busySince.current === null || performance.now() - busySince.current > STUCK_MS,
      ),
    [],
  );
  useEffect(() => {
    if (enabled) throttle.push(selected);
  }, [selected, enabled, throttle]);
  useEffect(() => {
    if (!busy) throttle.kick();
  }, [busy, throttle]);
  useEffect(() => () => throttle.cancel(), [throttle]);
  return enabled ? loadYear : selected;
}

/** Map payload for one year. Previous data stays on screen while the next year loads. For the main map the
 *  next 1–2 years in the direction of travel are prefetched, but only when idle and never while scrubbing. */
export function useMapData(yearOverride?: number, sourceOverride?: string, enabled = true) {
  const storeYear = useAtlas((s) => s.year);
  const storeSource = useAtlas((s) => s.source);
  const modernView = useAtlas((s) => s.modernView);
  const direction = useAtlas((s) => s.direction);
  const main = enabled && yearOverride === undefined && sourceOverride === undefined;
  const source = sourceOverride ?? storeSource;
  const [busy, setBusy] = useState(false);
  const year = useLoadYear(yearOverride ?? storeYear, main, busy);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: mapKey(year, source, modernView),
    queryFn: async ({ signal }) => {
      const t0 = performance.now();
      const data = await loadMap(year, source, modernView, signal);
      loadMs.push(performance.now() - t0);
      return data;
    },
    placeholderData: keepPreviousData,
    // a page that is kept alive in the background (the Atlas map) stops loading while another page is shown
    enabled,
    // the payload shares its geometry with the per-layer cache; re-deriving it would copy that geometry
    structuralSharing: false,
    staleTime: Infinity,
    gcTime: 120_000,
  });

  const fetching = q.isFetching;
  useEffect(() => setBusy(fetching), [fetching]);

  // a foreground request always wins: stop every prefetch (except the one the foreground just joined)
  useEffect(() => {
    if (!main) return;
    prefetcher.release(keyStr(year, source, modernView));
    prefetcher.cancelAll();
  }, [main, year, source, modernView]);

  const idle = main && !q.isFetching && q.data?.year === year;
  useEffect(() => {
    if (!idle) return;
    trimMapQueries(qc);
    // wait for a quiet moment: nothing is prefetched while keys are held or the timeline is being dragged
    const timer = setTimeout(() => {
      if (useAtlas.getState().scrubYear !== null) return;
      const jobs = [1, 2]
        .map((i) => stepYear(year, direction * i))
        .filter((y) => y !== year && qc.getQueryState(mapKey(y, source, modernView))?.data === undefined)
        .map((y) => ({
          key: keyStr(y, source, modernView),
          run: (signal: AbortSignal) =>
            qc.prefetchQuery({ queryKey: mapKey(y, source, modernView), queryFn: () => loadMap(y, source, modernView, signal), staleTime: Infinity, gcTime: 120_000 }),
        }));
      prefetcher.want(jobs);
    }, 80);
    return () => clearTimeout(timer);
  }, [idle, year, source, modernView, direction, qc]);
  return q;
}

export function usePolities(year: number, source: string, enabled = true) {
  return useQuery({
    queryKey: ["polities", year, source],
    queryFn: () => api.polities(year, source),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    enabled,
  });
}
