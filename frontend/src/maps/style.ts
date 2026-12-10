import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import { CONFIDENCE_COLORS, CONTROL_STYLES, PRC_RED, WATER } from "@/lib/colors";
import type { ControlType } from "@/types/atlas";

/** Offline base style: no tiles, no glyph server. Land and water come from the API. */
export function baseStyle(): StyleSpecification {
  return {
    version: 8,
    name: "China History Atlas",
    sources: {},
    layers: [{ id: "background", type: "background", paint: { "background-color": WATER.sea } }],
  };
}

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export const SOURCE_IDS = [
  "land", "physical", "ref-rivers", "ref-lakes", "ref-coast", "territories", "regions", "paleo-sea", "lakes-hist",
  "rivers-hist", "yellow-river", "yr-mouths", "walls", "canals", "routes", "modern-claim", "modern-control",
  "modern-disputed", "maritime", "foreign-spheres", "foreign-points", "overlay-a", "overlay-b", "overlay-diff",
] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export function emptySources() {
  return Object.fromEntries(
    SOURCE_IDS.map((id) => [id, { type: "geojson" as const, data: EMPTY, promoteId: id === "territories" ? "id" : undefined }]),
  );
}

const controlMatch = (pick: (c: (typeof CONTROL_STYLES)[ControlType]) => number): ExpressionSpecification =>
  [
    "match", ["get", "control_type"],
    ...Object.entries(CONTROL_STYLES).flatMap(([k, v]) => [k, pick(v)]),
    0.35,
  ] as unknown as ExpressionSpecification;

export const FILL_OPACITY_BY_CONTROL = controlMatch((c) => c.fillOpacity);

export const PATTERN_BY_CONTROL = [
  "match", ["get", "control_type"],
  ...Object.entries(CONTROL_STYLES).flatMap(([k, v]) => (v.pattern === "none" ? [] : [k, `pat-${v.pattern}`])),
  "pat-diag",
] as unknown as ExpressionSpecification;

export const PATTERNED_CONTROLS = Object.entries(CONTROL_STYLES)
  .filter(([, v]) => v.pattern !== "none")
  .map(([k]) => k);

export const CONFIDENCE_COLOR: ExpressionSpecification = [
  "match", ["get", "confidence_level"],
  "high", CONFIDENCE_COLORS.high, "medium", CONFIDENCE_COLORS.medium, "low", CONFIDENCE_COLORS.low,
  CONFIDENCE_COLORS.unknown,
];

const POWER_KEYS = ["britain", "russia", "germany", "france", "japan", "portugal", "shared"] as const;
const SPHERE_HATCH = [
  "match", ["get", "power"],
  ...POWER_KEYS.flatMap((k) => [k, `pat-fi-${k}`]),
  "pat-fi-shared",
] as unknown as ExpressionSpecification;
const IS_TERRITORY_POINT: ExpressionSpecification = ["==", ["get", "layer"], "foreign_territory"];
const IS_PORT: ExpressionSpecification = ["==", ["get", "layer"], "treaty_port"];
/** Dotted outline for claims that are weaker than a sphere (special interest, mutual restraint). */
const SOFT_SPHERE: ExpressionSpecification = ["in", ["get", "kind"], ["literal", ["interest", "treaty_restraint"]]];

export const FOREIGN_FILL_OPACITY = { wash: 0.1, hatch: 0.7 } as const;
export const FOREIGN_CLICK_LAYERS = ["fi-terr-ring", "fi-terr-solid", "fi-port", "fi-sphere-wash"] as const;

/** All map layers, grouped by the LayerId that controls them (see atlasStore). */
export function layerSpecs(): Record<string, LayerSpecification[]> {
  return {
    base: [
      { id: "land-fill", type: "fill", source: "land", paint: { "fill-color": "#eef0ea" } },
      { id: "land-line", type: "line", source: "land", paint: { "line-color": "#b7c0bb", "line-width": 0.6 } },
    ],
    physical_regions: [
      {
        id: "phys-fill", type: "fill", source: "physical",
        paint: {
          "fill-color": ["match", ["get", "featurecla"], "Desert", "#e6dcc2", "Range/mtn", "#d7d6c6", "Plateau", "#dedbc9", "#e3e3d6"],
          "fill-opacity": 0.6,
        },
      },
    ],
    paleo_sea: [
      { id: "paleo-fill", type: "fill", source: "paleo-sea", paint: { "fill-color": "#cfdfeb", "fill-opacity": 1 } },
      { id: "paleo-line", type: "line", source: "paleo-sea", paint: { "line-color": "#6a93b8", "line-width": 1.1, "line-dasharray": [3, 1.5] } },
    ],
    territories: [
      {
        id: "terr-fill", type: "fill", source: "territories",
        paint: { "fill-color": ["get", "_color"], "fill-opacity": FILL_OPACITY_BY_CONTROL },
      },
      {
        id: "terr-pattern", type: "fill", source: "territories",
        filter: ["in", ["get", "control_type"], ["literal", PATTERNED_CONTROLS]],
        paint: { "fill-pattern": PATTERN_BY_CONTROL, "fill-opacity": 0.55 },
      },
      {
        id: "terr-line", type: "line", source: "territories",
        paint: {
          "line-color": ["case", ["boolean", ["feature-state", "hover"], false], "#1e2a2f", "#56646a"],
          "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2.2, 0.9],
          "line-opacity": 0.85,
        },
      },
      {
        id: "terr-line-dashed", type: "line", source: "territories",
        filter: ["!", ["in", ["get", "control_type"], ["literal", ["direct_administrative", "unknown_control"]]]],
        paint: { "line-color": "#3b4a52", "line-width": 1.2, "line-dasharray": [3, 2] },
      },
      {
        id: "terr-selected", type: "line", source: "territories", filter: ["==", ["get", "polity_name_zh"], "__none__"],
        paint: { "line-color": "#1e2a2f", "line-width": 2.6 },
      },
      {
        id: "modern-claim-fill", type: "fill", source: "modern-claim",
        paint: {
          "fill-color": ["case", ["boolean", ["get", "is_prc_official"], false], PRC_RED, "#d6d3c8"],
          "fill-opacity": ["case", ["boolean", ["get", "is_prc_official"], false], 0.42, 0.5],
        },
      },
      {
        id: "modern-claim-line", type: "line", source: "modern-claim",
        paint: { "line-color": ["case", ["boolean", ["get", "is_prc_official"], false], "#8f3a30", "#8a8f86"], "line-width": 0.9 },
      },
      {
        id: "modern-control-fill", type: "fill", source: "modern-control",
        paint: { "fill-color": ["get", "_color"], "fill-opacity": 0.35 },
      },
      { id: "modern-control-line", type: "line", source: "modern-control", paint: { "line-color": "#4b5960", "line-width": 1 } },
      {
        id: "modern-disputed-fill", type: "fill", source: "modern-disputed",
        paint: { "fill-pattern": "pat-disputed-red", "fill-opacity": 0.9 },
      },
      {
        id: "modern-disputed-line", type: "line", source: "modern-disputed",
        paint: { "line-color": "#b23a2f", "line-width": 1.2, "line-dasharray": [2, 2] },
      },
      {
        id: "maritime-line", type: "line", source: "maritime",
        paint: { "line-color": "#a0352b", "line-width": 2.4 },
        layout: { "line-cap": "butt" },
      },
    ],
    foreign_spheres: [
      // spheres of influence are diplomatic claims, not territory: hatching + dashed outline, never a solid fill
      { id: "fi-sphere-wash", type: "fill", source: "foreign-spheres", paint: { "fill-color": ["get", "_color"], "fill-opacity": FOREIGN_FILL_OPACITY.wash } },
      { id: "fi-sphere-hatch", type: "fill", source: "foreign-spheres", paint: { "fill-pattern": SPHERE_HATCH, "fill-opacity": FOREIGN_FILL_OPACITY.hatch } },
      {
        id: "fi-sphere-line", type: "line", source: "foreign-spheres", filter: ["!", SOFT_SPHERE],
        paint: { "line-color": ["get", "_color"], "line-width": 2, "line-dasharray": [5, 2], "line-opacity": 0.95 },
      },
      {
        id: "fi-sphere-line-soft", type: "line", source: "foreign-spheres", filter: SOFT_SPHERE,
        paint: { "line-color": ["get", "_color"], "line-width": 1.6, "line-dasharray": [1, 2.2], "line-opacity": 0.95 },
        layout: { "line-cap": "round" },
      },
    ],
    treaty_ports: [
      {
        id: "fi-port", type: "circle", source: "foreign-points", filter: IS_PORT,
        paint: { "circle-radius": 3.8, "circle-color": "#3b4a52", "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.3 },
      },
    ],
    foreign_territories: [
      // leased: hollow ring (the land is still Chinese, only administration is leased); ceded: solid dot
      {
        id: "fi-terr-ring", type: "circle", source: "foreign-points",
        filter: ["all", IS_TERRITORY_POINT, ["==", ["get", "kind"], "leased_territory"]],
        paint: { "circle-radius": 6.5, "circle-color": "#ffffff", "circle-stroke-color": ["get", "_color"], "circle-stroke-width": 3 },
      },
      {
        id: "fi-terr-solid", type: "circle", source: "foreign-points",
        filter: ["all", IS_TERRITORY_POINT, ["!=", ["get", "kind"], "leased_territory"]],
        paint: { "circle-radius": 6, "circle-color": ["get", "_color"], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 },
      },
    ],
    regions: [
      {
        id: "regions-line", type: "line", source: "regions",
        paint: { "line-color": "#5f6f76", "line-width": 0.8, "line-dasharray": [4, 2, 1, 2], "line-opacity": 0.8 },
      },
    ],
    modern_lakes: [
      { id: "ref-lakes-fill", type: "fill", source: "ref-lakes", paint: { "fill-color": "#c4d7e4", "fill-opacity": 0.5 } },
    ],
    lakes: [
      { id: "lakes-hist-fill", type: "fill", source: "lakes-hist", paint: { "fill-color": WATER.lake, "fill-opacity": 0.75 } },
      { id: "lakes-hist-line", type: "line", source: "lakes-hist", paint: { "line-color": "#3f78b0", "line-width": 1, "line-dasharray": [2, 1] } },
    ],
    modern_rivers: [
      {
        id: "ref-rivers-line", type: "line", source: "ref-rivers",
        filter: ["!=", ["get", "river_key"], "Huang"],
        paint: {
          "line-color": WATER.modern,
          "line-width": ["interpolate", ["linear"], ["zoom"], 3, ["case", ["<=", ["get", "rank"], 3], 1.1, 0.5], 7, 2],
          "line-opacity": 0.55,
        },
      },
    ],
    coastline: [
      { id: "ref-coast-line", type: "line", source: "ref-coast", paint: { "line-color": "#6f8796", "line-width": 0.8, "line-dasharray": [2, 1.5] } },
    ],
    rivers_hist: [
      {
        id: "rivers-hist-line", type: "line", source: "rivers-hist", filter: ["!=", ["get", "river_key"], "Huang"],
        paint: { "line-color": WATER.branch, "line-width": 1.6, "line-opacity": 0.9 },
      },
    ],
    routes: [
      { id: "routes-line", type: "line", source: "routes", paint: { "line-color": "#8b6f47", "line-width": 1.3, "line-dasharray": [4, 2] } },
    ],
    canals: [
      { id: "canals-line", type: "line", source: "canals", paint: { "line-color": "#2a8a8a", "line-width": 2.2 } },
    ],
    walls: [
      { id: "walls-casing", type: "line", source: "walls", paint: { "line-color": "#ffffff", "line-width": 4.2, "line-opacity": 0.8 } },
      { id: "walls-line", type: "line", source: "walls", paint: { "line-color": "#7a4b2a", "line-width": 2.2, "line-dasharray": [1.2, 0.6] } },
    ],
    yellow_river: [
      {
        id: "yr-abandoned", type: "line", source: "yellow-river", filter: ["==", ["get", "style"], "historical_abandoned"],
        paint: { "line-color": WATER.abandoned, "line-width": 1.6, "line-dasharray": [3, 2] },
      },
      {
        id: "yr-modern", type: "line", source: "yellow-river", filter: ["==", ["get", "style"], "modern_reference"],
        paint: { "line-color": WATER.modern, "line-width": 1.8, "line-dasharray": [4, 2] },
      },
      {
        id: "yr-temp", type: "line", source: "yellow-river", filter: ["==", ["get", "style"], "abandoned_temporarily"],
        paint: { "line-color": WATER.abandoned, "line-width": 2.6, "line-dasharray": [0.6, 1.4] },
        layout: { "line-cap": "round" },
      },
      {
        id: "yr-branch", type: "line", source: "yellow-river", filter: ["==", ["get", "style"], "historical_branch"],
        paint: { "line-color": WATER.branch, "line-width": 2, "line-dasharray": [1, 1.4] },
        layout: { "line-cap": "round" },
      },
      {
        id: "yr-current", type: "line", source: "yellow-river", filter: ["==", ["get", "style"], "historical_current"],
        paint: { "line-color": WATER.current, "line-width": 3.2 },
        layout: { "line-cap": "round", "line-join": "round" },
      },
      {
        id: "yr-mouth", type: "circle", source: "yr-mouths",
        paint: { "circle-radius": 5, "circle-color": WATER.current, "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 },
      },
    ],
    overlay: [
      { id: "overlay-diff-fill", type: "fill", source: "overlay-diff", paint: { "fill-color": "#b23a2f", "fill-opacity": 0.28 } },
      { id: "overlay-a-line", type: "line", source: "overlay-a", paint: { "line-color": "#2f5d8a", "line-width": 2.4 } },
      { id: "overlay-b-line", type: "line", source: "overlay-b", paint: { "line-color": "#b8862f", "line-width": 2.4, "line-dasharray": [3, 2] } },
    ],
  };
}
