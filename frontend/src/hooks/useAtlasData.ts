import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "@/services/api";
import { useAtlas } from "@/stores/atlasStore";
import { stepYear } from "@/lib/years";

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
