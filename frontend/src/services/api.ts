import type {
  CoverageInfo, FC, ForeignInfluence, MapPayload, ModernMap, PolitySummary, PopulationRecord, RegionalPopulation, Resolution, SourceInfo,
  TimelineEvent, YearsInfo, YellowRiverCourse, YellowRiverEvent, YellowRiverPeriod,
} from "@/types/atlas";

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { signal });
  if (!r.ok) {
    let detail = r.statusText;
    try {
      detail = (await r.json()).detail ?? detail;
    } catch {
      /* not json */
    }
    throw new ApiError(r.status, typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return r.json() as Promise<T>;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new ApiError(r.status, (await r.text()).slice(0, 300));
  return r.json() as Promise<T>;
}

export const api = {
  years: () => get<YearsInfo>("/api/years"),
  sources: () => get<{ sources: SourceInfo[]; validation: Record<string, unknown> }>("/api/sources"),
  coverage: () => get<CoverageInfo>("/api/coverage"),
  basemap: () => get<{ land: FC; physical_regions: FC }>("/api/basemap?zoom=4"),
  reference: () => get<{ rivers: FC; lakes: FC; coastline: FC }>("/api/reference?zoom=5"),
  eventTimeline: () => get<{ events: TimelineEvent[] }>("/api/event-timeline"),
  /** `have`: `layer:version,…` the client already holds — the server then leaves those layers' geometry out. */
  map: (year: number, source: string, modernView: string, signal?: AbortSignal, have?: string) =>
    get<MapPayload>(
      `/api/map/${year}?source=${source}&zoom=5&modern_view=${modernView}&layers=territories,regions,rivers,yellow_river,lakes,paleo_sea,walls,canals,routes,cities,events` +
        (have ? `&have=${have}` : ""),
      signal,
    ),
  territories: (year: number, source: string) => get<FC & { resolution: Resolution }>(`/api/territories/${year}?source=${source}&zoom=5`),
  polities: (year: number, source: string) => get<{ year: number; resolution: Resolution; polities: PolitySummary[] }>(`/api/polities/${year}?source=${source}`),
  polityHistory: (name: string, source: string) =>
    get<{ name: string; series: { snapshot_id: string; valid_from: number; valid_to: number; direct_km2: number | null; influence_km2: number; by_control: Record<string, number> }[] }>(
      `/api/polity-history?name=${encodeURIComponent(name)}&source=${source}`,
    ),
  areaSeries: (source = "jiangshan") =>
    get<{ series: { snapshot_id: string; valid_from: number; valid_to: number; polity_zh: string | null; direct_km2: number; other_control_km2: number }[]; note_zh: string }>(
      `/api/statistics/series?source=${source}`,
    ),
  population: () => get<{ meta: { warning_zh: string; data_label_note_zh?: string; title?: string }; records: PopulationRecord[] }>("/api/population"),
  populationRegional: () => get<RegionalPopulation>("/api/population/regional"),
  modern: (year: number, view: string) => get<ModernMap & { area?: Record<string, number | string> }>(`/api/modern/${year}?view=${view}&zoom=5`),
  yellowRiver: (year: number) => get<YellowRiverCourse>(`/api/yellow-river/${year}`),
  yellowRiverEvents: () => get<{ meta: Record<string, string>; events: YellowRiverEvent[] }>("/api/yellow-river/events"),
  yellowRiverCourses: () =>
    get<{ periods: YellowRiverPeriod[]; features: FC; statistics: { id: string; valid_from: number | null; valid_to: number | null; rank: number; length_km: number; mouth: { lon: number; lat: number } | null }[]; statistics_note_zh: string }>(
      "/api/yellow-river/courses",
    ),
  yellowRiverCompare: (a: number, b: number) => get<YellowRiverCompare>(`/api/yellow-river/compare?year_a=${a}&year_b=${b}`),
  compare: (body: CompareRequest) => post<CompareResult>("/api/compare", body),
  search: (q: string) => get<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(q)}`),
  foreignInfluence: () => get<ForeignInfluence>("/api/foreign-influence"),
  exportUrl: () => `${BASE}/api/export`,
};

export interface SearchResult {
  type: "period" | "city" | "event" | "polity";
  name_zh: string;
  modern_name_zh?: string;
  year: number;
  lon?: number;
  lat?: number;
}

export interface CompareSide {
  year: number;
  source: string;
  polity?: string | null;
  control_types?: string[] | null;
}
export interface CompareRequest {
  a: CompareSide;
  b: CompareSide;
}
export interface CompareResult {
  a: { request: CompareSide; resolution: Resolution; feature_ids: string[]; geometry: GeoJSON.Geometry | null };
  b: { request: CompareSide; resolution: Resolution; feature_ids: string[]; geometry: GeoJSON.Geometry | null };
  metrics: {
    available: boolean;
    reason?: string;
    area_a_km2?: number;
    area_b_km2?: number;
    intersection_km2?: number;
    union_km2?: number;
    symmetric_difference_km2?: number;
    only_a_km2?: number;
    only_b_km2?: number;
    iou?: number;
    geodesic_area_difference_km2?: number;
    hausdorff_km?: number;
    mean_boundary_distance_km?: number;
    geometries?: Record<string, GeoJSON.Geometry | null>;
    method?: string;
  };
  note_zh: string;
}

export interface YellowRiverCompare {
  year_a: number;
  year_b: number;
  period_a: YellowRiverPeriod | null;
  period_b: YellowRiverPeriod | null;
  course_a: YellowRiverCourse;
  course_b: YellowRiverCourse;
  same_geometry: boolean;
  events_between: YellowRiverEvent[];
  metrics: null | {
    length_a_km: number;
    length_b_km: number;
    hausdorff_km: number;
    mean_distance_a_to_b_km: number;
    buffer_km: number;
    buffer_overlap_ratio: number | null;
    mouth_shift_km?: number;
  };
  notes_zh: string[];
}
