import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { api } from "@/services/api";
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

/** Map payload for one year. Previous data stays on screen while the next year loads,
 *  and neighbouring years are prefetched in the direction of travel. */
export function useMapData(yearOverride?: number, sourceOverride?: string) {
  const storeYear = useAtlas((s) => s.year);
  const storeSource = useAtlas((s) => s.source);
  const modernView = useAtlas((s) => s.modernView);
  const direction = useAtlas((s) => s.direction);
  const year = yearOverride ?? storeYear;
  const source = sourceOverride ?? storeSource;
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["map", year, source, modernView],
    queryFn: ({ signal }) => api.map(year, source, modernView, signal),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
  });
  useEffect(() => {
    for (const d of [direction, -direction, 2 * direction]) {
      const y = stepYear(year, d);
      qc.prefetchQuery({ queryKey: ["map", y, source, modernView], queryFn: ({ signal }) => api.map(y, source, modernView, signal), staleTime: Infinity });
    }
  }, [year, source, modernView, direction, qc]);
  return q;
}

export function usePolities(year: number, source: string) {
  return useQuery({
    queryKey: ["polities", year, source],
    queryFn: () => api.polities(year, source),
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });
}
