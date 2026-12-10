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
  /** upstream English name when the Chinese label corrects a known error of the source */
  label_corrected_from?: string | null;
  /** shown from a carried-forward snapshot although the polity does not exist in the requested year */
  stale?: boolean;
  stale_since?: number;
  stale_kind?: "ended" | "not_yet" | "mislabelled";
  stale_note_zh?: string;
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
  /** content version of every feature layer (`modern.claim` for nested ones); see lib/layerCache.ts */
  versions?: Record<string, string>;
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
  // provenance (Phase II-D)
  source_id?: string;
  source_url?: string;
  citation?: string;
  license?: string;
  valid_from?: number;
  valid_to?: number;
  temporal_precision?: string;
  spatial_precision?: string;
  confidence_level?: string;
  reconstruction_method?: string;
  data_label?: string;
}

/** One division of a regional population record (GeoJSON properties). */
export interface RegionProps {
  region: string;
  code: string | null;
  snapshot_id: string;
  area_km2: number;
  label: [number, number];
  status: "recorded" | "no_record";
  persons: number | null;
  households: number | null;
  density: number | null;
  households_density?: number | null;
  share?: number;
  name_in_source?: string | null;
  note_zh?: string | null;
  reason_zh?: string;
  in_national_total?: boolean;
  source_id?: string | null;
  components?: { name_zh: string; households: number; persons: number }[] | null;
}

export interface RegionalSnapshot {
  id: string;
  year: number;
  era_zh: string;
  label_zh: string;
  label_en: string;
  count_type: "registered" | "census";
  persons_unit_zh: string;
  density_unit_zh: string;
  geometry: { kind: string; snapshot_id?: string };
  valid_from: number;
  valid_to: number;
  temporal_precision: string;
  spatial_precision: string;
  confidence_level: "high" | "medium" | "low";
  data_label: string;
  reconstruction_method: string;
  source_ids: string[];
  national_total: { households: number | null; persons: number; note_zh?: string; unallocated_persons?: number; source_discrepancy_persons?: number };
  notes_zh?: string;
  display_window: [number, number];
  outline_validity: [number, number];
  centre: { lon: number; lat: number } | null;
  recorded_persons: number;
  coverage_of_national: number | null;
  recorded_area_km2: number;
  density_range: [number, number] | null;
  regions: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, RegionProps>;
}

export interface RegionalComparison {
  from: string;
  to: string;
  basis_zh: string;
  years: [number, number];
  rows: { region: string; code: string | null; from_persons: number; to_persons: number; change_pct: number; from_density: number; to_density: number; from_share?: number; to_share?: number }[];
}

export interface RegionalPopulation {
  meta: { title_zh: string; warning_zh: string; display_rule: string; centre_rule: string; window_years: number; license: string };
  sources: Record<string, { kind: string; title: string; url: string; citation: string; license: string }>;
  snapshots: RegionalSnapshot[];
  comparisons: RegionalComparison[];
  centre_track: { snapshot_id: string; year: number; lon: number; lat: number }[];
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
  stale?: boolean;
  stale_note_zh?: string | null;
  label_corrected_from?: string | null;
  label_note_zh?: string | null;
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

// ---------------------------------------------------------------- foreign spheres of influence (late Qing)

export type ForeignPowerId = "britain" | "russia" | "germany" | "france" | "japan" | "portugal" | "shared";
export type SphereKind = "sphere" | "railway_sphere" | "divided" | "interest" | "treaty_restraint";
export type ForeignPointKind = "cession" | "leased_territory" | "treaty_administration" | "treaty_port";

export interface ForeignPower {
  name_zh: string;
  name_en: string;
  color: string;
}

export interface ForeignInstrument {
  id: string;
  date: string;
  name_zh: string;
  name_en: string;
  parties: string[];
  type: string;
  summary_zh: string;
  sources: string[];
}

export interface ForeignSource {
  kind: string;
  title: string;
  url: string;
  citation: string;
}

/** Provenance fields shared by every feature of the layer (see data/curated/foreign_influence.json). */
export interface ForeignProvenance {
  id: string;
  name_zh: string;
  name_en: string;
  valid_from: number;
  valid_to: number;
  notes_zh: string | null;
  instrument_ids?: string[];
  temporal_precision: string;
  spatial_precision: string;
  confidence_level: string;
  reconstruction_method: string;
  data_label: string;
  is_territory: false;
  control_type: null;
  counts_in_polity_area: false;
  source_id: string;
  source_ids: string[];
  source_url: string;
  citation: string;
  license: string;
}

export interface SphereProps extends ForeignProvenance {
  layer: "foreign_sphere";
  kind: SphereKind;
  power: ForeignPowerId;
  powers: ForeignPowerId[];
  provinces: string[];
  partial_provinces: string[];
  basis_zh: string;
  /** A point inside the polygon, for the label. */
  label: [number, number];
}

export interface ForeignPhase {
  from: number;
  to: number;
  holder: ForeignPowerId;
  status_zh: string;
}

export interface ForeignPointProps extends ForeignProvenance {
  layer: "foreign_territory" | "treaty_port";
  kind: ForeignPointKind;
  /** Leased / ceded territories only. */
  phases?: ForeignPhase[];
  area_km2?: number | null;
  area_source?: string | null;
  /** Treaty ports only. */
  treaty?: string;
  treaty_year?: number;
  effective_year?: number | null;
  year_basis?: string;
  /** Filled in by `foreignForYear` for the selected year. */
  holder?: ForeignPowerId;
  status_zh?: string;
}

export interface ForeignInfluence {
  meta: {
    id: string;
    title_zh: string;
    title_en: string;
    version: string;
    verified_on: string;
    scope_zh: string;
    warning_zh: string;
    warning_en: string;
    year_rule: string;
    license: string;
    data_labels: string[];
  };
  year_range: [number, number];
  powers: Record<ForeignPowerId, ForeignPower>;
  instruments: Record<string, ForeignInstrument>;
  sources: Record<string, ForeignSource>;
  geometry_snapshot: string;
  spheres: FeatureCollection<Geometry, SphereProps>;
  points: FeatureCollection<Geometry, ForeignPointProps>;
}

/** The slice of `ForeignInfluence` that is valid in one year. */
export interface ForeignYear {
  /** Reference data for popups and the legend (shared with the cached payload, not copied). */
  powers: ForeignInfluence["powers"];
  instruments: ForeignInfluence["instruments"];
  sources: ForeignInfluence["sources"];
  warning_zh: string;
  spheres: FeatureCollection<Geometry, SphereProps & { _color: string }>;
  points: FeatureCollection<Geometry, ForeignPointProps & { _color: string }>;
  /** Powers that have at least one sphere / point on the map this year (legend). */
  spherePowers: ForeignPowerId[];
  pointPowers: ForeignPowerId[];
  hasPorts: boolean;
  hasTerritories: boolean;
}
