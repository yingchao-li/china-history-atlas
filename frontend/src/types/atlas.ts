import type { Feature, FeatureCollection, Geometry } from "geojson";

export type ControlType =
  | "direct_administrative"
  | "military_administration"
  | "indirect_administration"
  | "jimi_administration"
  | "feudal_territory"
  | "vassal_state"
  | "tributary_relationship"
  | "disputed_territory"
  | "unknown_control";

export type ResolutionMode = "exact_snapshot" | "carried_forward" | "interval" | "gap_fill" | "unavailable";

export interface Resolution {
  requested_year: number;
  source_id: string | null;
  layer: string;
  snapshot_id: string | null;
  valid_from: number | null;
  valid_to: number | null;
  data_year: number | null;
  mode: ResolutionMode;
  gap_years: number | null;
  temporal_precision: string | null;
  caption_zh: string | null;
  note_zh: string | null;
  research_only: boolean;
}

export interface TerritoryProps {
  id: string;
  source_id: string;
  snapshot_id: string;
  name_zh: string;
  name_en: string | null;
  polity_name_zh: string | null;
  polity_name_en: string | null;
  parent_polity_zh: string | null;
  role_raw: string;
  control_type: ControlType;
  control_basis: string;
  is_main: boolean;
  color: string | null;
  valid_from: number | null;
  valid_to: number | null;
  confidence_level: string;
  area_km2: number | null;
  label?: [number, number];
  label_issue?: string | null;
  notes?: string | null;
  [k: string]: unknown;
}

export type FC<P = Record<string, unknown>> = FeatureCollection<Geometry, P> & {
  resolution?: Resolution;
  [k: string]: unknown;
};
export type Feat<P = Record<string, unknown>> = Feature<Geometry, P>;

export interface Citation {
  work?: string;
  work_zh?: string;
  work_en?: string;
  kind?: string;
  loc?: string;
  url?: string | null;
  note?: string | null;
}

export interface YellowRiverEvent {
  id: string;
  year: number;
  date?: string | null;
  era_zh?: string;
  type: string;
  course_change: boolean;
  name_zh: string;
  name_en: string;
  place_zh: string;
  lon: number;
  lat: number;
  location_precision: string;
  description_zh: string;
  description_en: string;
  citations: Citation[];
  confidence: string;
  dispute?: string;
  notes?: string;
}

export interface YellowRiverPeriod {
  id: string;
  valid_from: number;
  valid_to: number;
  name_zh: string;
  name_en: string;
  mouth_zh: string;
  starts_with_event: string | null;
  dispute_zh?: string;
  geometry: { status: string; source_id: string | null; river_key: string | null; note_zh: string; style_existing_as?: string };
}

export interface YellowRiverCourse {
  year: number;
  period: YellowRiverPeriod | null;
  geometry_status: string;
  features: FC;
  mouths: { lon: number; lat: number; source_id: string; method: string; style: string }[];
  events_so_far: string[];
  current_period_events: YellowRiverEvent[];
  conflicts: { kind: string; message_zh: string; event_id?: string }[];
  legend: Record<string, string>;
}

export interface ModernMap {
  year: number;
  available: boolean;
  view?: string;
  claim?: FC;
  control?: FC;
  disputed?: FC;
  maritime_claim?: FC;
  notice_zh?: string;
  note_zh?: string;
  timeline_notes_zh?: string[];
  inset?: { name_zh: string; bbox: number[] };
}

export interface MapPayload {
  year: number;
  territories: FC<TerritoryProps> | null;
  modern?: ModernMap;
  regions?: FC;
  rivers?: FC & { note_zh?: string };
  yellow_river?: YellowRiverCourse;
  lakes?: FC & { vanished_zh?: string[]; note_zh?: string };
  coastlines?: FC & { note_zh?: string };
  walls?: FC;
  canals?: FC;
  routes?: FC;
  cities?: FC;
  events?: FC;
}

export interface Period {
  key: string;
  name_zh: string;
  name_en: string;
  start: number;
  end: number;
  lane: number;
  kind: string;
  note_zh?: string;
}

export interface YearsInfo {
  min_year: number;
  max_year: number;
  count: number;
  has_year_zero: boolean;
  modern_from_year: number;
  periods: Period[];
  sources: string[];
  auto_sources: string[];
}

export interface SourceInfo {
  id: string;
  name: string;
  url: string | null;
  author: string;
  format: string;
  spatial_resolution: string;
  temporal_coverage: string;
  licence: string;
  redistributable: boolean;
  reliability: string;
  access: string;
  role: string;
  known_issues: string[];
  has_territories: boolean;
  research_only: boolean;
  territory_snapshots?: number;
  territory_range?: [number, number];
}

export interface PopulationRecord {
  year: number;
  era_zh: string;
  polity_key: string;
  polity_zh: string;
  households: number | null;
  persons: number;
  count_type: string;
  source: string;
  alt?: string;
  notes?: string;
  confidence?: string;
  offset_years?: number;
}

export interface PolitySummary {
  name_zh: string;
  name_en: string | null;
  canonical_key: string | null;
  source_id: string;
  is_main: boolean;
  feature_ids: string[];
  units: string[];
  area_by_control_km2: Record<string, number>;
  direct_area_km2: number | null;
  influence_area_km2: number;
  area_note_zh: string | null;
  population: PopulationRecord | null;
  population_density_per_km2: number | null;
  capitals: { name_zh: string; modern_name_zh?: string; lon: number; lat: number }[];
  rulers: { ruler_zh: string; ruler_en: string; role_zh: string; valid_from: number; valid_to: number; source_id: string }[];
  confidence_level: string;
  color: string | null;
  existence: Period | null;
}

export interface CoverageInfo {
  sources: Record<string, { snapshot_id: string; valid_from: number; valid_to: number; data_year: number | null; temporal_precision: string }[]>;
  yellow_river_periods: YellowRiverPeriod[];
}

export interface TimelineEvent {
  id: string;
  year: number;
  name_zh: string;
  category: string;
  course_change: boolean;
}
