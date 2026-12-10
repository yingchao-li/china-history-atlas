import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import { CONFIDENCE_COLORS, CONTROL_STYLES, PRC_RED, WATER } from "@/lib/colors";
import { DENSITY_FILL_EXPR, NA_FILL } from "@/lib/population";
import type { ControlType } from "@/types/atlas";

/** Offline base style: no tiles, no glyph server. Land and water come from the API. */
export function baseStyle(): StyleSpecification {
  return {
    version: 8,
    name: "China History Atlas",
    sources: {},
    layers: [{ id: "background", type: "background", paint: { "background-color": WATER.sea } }],
    // Apple Maps feel: no hard outlines, soft pastel land and water, labels with a white halo (see index.css)
  };
}

/** Apple Maps light palette (land is warm off-white; water comes from `WATER.sea`). */
export const LAND = "#f4f2ed";
export const SELECT_BLUE = "#007aff";

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export const SOURCE_IDS = [
  "land", "physical", "ref-rivers", "ref-lakes", "ref-coast", "territories", "regions", "paleo-sea", "lakes-hist",
  "rivers-hist", "yellow-river", "yr-mouths", "walls", "canals", "routes", "modern-claim", "modern-control",
  "modern-disputed", "maritime", "foreign-spheres", "foreign-points", "pop-regions", "overlay-a", "overlay-b", "overlay-diff",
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
      // soft shading on the water side of the coast: drawn under the land so only the sea half is visible
      {
        id: "land-shore", type: "line", source: "land",
        paint: { "line-color": "#8fbde4", "line-width": ["interpolate", ["linear"], ["zoom"], 2, 4, 8, 14], "line-blur": ["interpolate", ["linear"], ["zoom"], 2, 3, 8, 10], "line-opacity": 0.55 },
        layout: { "line-join": "round" },
      },
      { id: "land-fill", type: "fill", source: "land", paint: { "fill-color": LAND } },
      { id: "land-line", type: "line", source: "land", paint: { "line-color": "#9fc2df", "line-width": 0.7, "line-opacity": 0.8 } },
    ],
    physical_regions: [
      {
        id: "phys-fill", type: "fill", source: "physical",
        paint: {
          "fill-color": ["match", ["get", "featurecla"], "Desert", "#efe3c4", "Range/mtn", "#d9e2cb", "Plateau", "#e8e4cf", "#e6e9da"],
          "fill-opacity": 0.78,
        },
      },
    ],
    paleo_sea: [
      { id: "paleo-fill", type: "fill", source: "paleo-sea", paint: { "fill-color": "#a9cdea", "fill-opacity": 1 } },
      { id: "paleo-line", type: "line", source: "paleo-sea", paint: { "line-color": "#5f9bd4", "line-width": 1.1, "line-dasharray": [3, 1.5] } },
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
      // polities a carried-forward snapshot still shows although they no longer (or not yet) exist: grey hatch
      {
        id: "terr-stale", type: "fill", source: "territories",
        filter: ["==", ["get", "stale"], true],
        paint: { "fill-pattern": "pat-na", "fill-opacity": 0.7 },
      },
      // a faint white casing under the borders keeps them crisp on every fill colour, as in Apple Maps
      {
        id: "terr-casing", type: "line", source: "territories",
        paint: { "line-color": "rgba(255,255,255,0.6)", "line-width": 2.6 },
        layout: { "line-join": "round" },
      },
      {
        id: "terr-line", type: "line", source: "territories",
        paint: {
          "line-color": ["case", ["boolean", ["feature-state", "hover"], false], SELECT_BLUE, "#6a6a70"],
          "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2.4, 0.9],
          "line-opacity": 0.85,
        },
        layout: { "line-join": "round" },
      },
      {
        id: "terr-line-dashed", type: "line", source: "territories",
        filter: ["!", ["in", ["get", "control_type"], ["literal", ["direct_administrative", "unknown_control"]]]],
        paint: { "line-color": "#48484d", "line-width": 1.2, "line-dasharray": [3, 2] },
      },
      // selection: blue outline with a soft glow, like a selected place in Apple Maps
      {
        id: "terr-selected-glow", type: "line", source: "territories", filter: ["==", ["get", "polity_name_zh"], "__none__"],
        paint: { "line-color": "rgba(0,122,255,0.35)", "line-width": 9, "line-blur": 5 },
        layout: { "line-join": "round" },
      },
      {
        id: "terr-selected", type: "line", source: "territories", filter: ["==", ["get", "polity_name_zh"], "__none__"],
        paint: { "line-color": SELECT_BLUE, "line-width": 2.8 },
        layout: { "line-join": "round" },
      },
      {
        id: "modern-claim-fill", type: "fill", source: "modern-claim",
        paint: {
          "fill-color": ["case", ["boolean", ["get", "is_prc_official"], false], PRC_RED, "#d9d7d0"],
          "fill-opacity": ["case", ["boolean", ["get", "is_prc_official"], false], 0.42, 0.5],
        },
      },
      {
        id: "modern-claim-line", type: "line", source: "modern-claim",
        paint: { "line-color": ["case", ["boolean", ["get", "is_prc_official"], false], "#b0382e", "#8e8e93"], "line-width": 0.9 },
      },
      {
        id: "modern-control-fill", type: "fill", source: "modern-control",
        paint: { "fill-color": ["get", "_color"], "fill-opacity": 0.35 },
      },
      { id: "modern-control-line", type: "line", source: "modern-control", paint: { "line-color": "#55555a", "line-width": 1 } },
      {
        id: "modern-disputed-fill", type: "fill", source: "modern-disputed",
        paint: { "fill-pattern": "pat-disputed-red", "fill-opacity": 0.9 },
      },
      {
        id: "modern-disputed-line", type: "line", source: "modern-disputed",
        paint: { "line-color": "#ff3b30", "line-width": 1.2, "line-dasharray": [2, 2] },
      },
      {
        id: "maritime-line", type: "line", source: "maritime",
        paint: { "line-color": "#d92d20", "line-width": 2.4 },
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
        paint: { "circle-radius": 4, "circle-color": "#48484d", "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.6 },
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
        paint: { "line-color": "#7a7a80", "line-width": 0.8, "line-dasharray": [4, 2, 1, 2], "line-opacity": 0.8 },
      },
    ],
    modern_lakes: [
      { id: "ref-lakes-fill", type: "fill", source: "ref-lakes", paint: { "fill-color": "#a9cdea", "fill-opacity": 0.9 } },
      { id: "ref-lakes-line", type: "line", source: "ref-lakes", paint: { "line-color": "#8fbde4", "line-width": 0.7 } },
    ],
    lakes: [
      { id: "lakes-hist-fill", type: "fill", source: "lakes-hist", paint: { "fill-color": WATER.lake, "fill-opacity": 0.75 } },
      { id: "lakes-hist-line", type: "line", source: "lakes-hist", paint: { "line-color": "#5a9bd8", "line-width": 1, "line-dasharray": [2, 1] } },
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
      { id: "ref-coast-line", type: "line", source: "ref-coast", paint: { "line-color": "#7ba3c7", "line-width": 0.8, "line-dasharray": [2, 1.5] } },
    ],
    rivers_hist: [
      {
        id: "rivers-hist-line", type: "line", source: "rivers-hist", filter: ["!=", ["get", "river_key"], "Huang"],
        paint: { "line-color": WATER.branch, "line-width": 1.6, "line-opacity": 0.9 },
      },
    ],
    routes: [
      { id: "routes-line", type: "line", source: "routes", paint: { "line-color": "#a2845e", "line-width": 1.4, "line-dasharray": [4, 2], "line-opacity": 0.95 }, layout: { "line-cap": "round" } },
    ],
    canals: [
      { id: "canals-line", type: "line", source: "canals", paint: { "line-color": "#1fa8c4", "line-width": 2.2 }, layout: { "line-cap": "round", "line-join": "round" } },
    ],
    walls: [
      { id: "walls-casing", type: "line", source: "walls", paint: { "line-color": "#ffffff", "line-width": 4.2, "line-opacity": 0.8 } },
      { id: "walls-line", type: "line", source: "walls", paint: { "line-color": "#8e5a34", "line-width": 2.2, "line-dasharray": [1.2, 0.6] } },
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
        paint: { "circle-radius": 5.5, "circle-color": WATER.current, "circle-stroke-color": "#fff", "circle-stroke-width": 2 },
      },
    ],
    // regional density (population mode only; drawn above the polity fills, below rivers and labels of later groups)
    population: [
      {
        id: "pop-fill", type: "fill", source: "pop-regions", filter: ["==", ["get", "status"], "recorded"],
        paint: { "fill-color": DENSITY_FILL_EXPR, "fill-opacity": 0.9 },
        layout: { visibility: "none" },
      },
      {
        id: "pop-na", type: "fill", source: "pop-regions", filter: ["==", ["get", "status"], "no_record"],
        paint: { "fill-color": NA_FILL, "fill-opacity": 0.55 },
        layout: { visibility: "none" },
      },
      {
        id: "pop-na-hatch", type: "fill", source: "pop-regions", filter: ["==", ["get", "status"], "no_record"],
        paint: { "fill-pattern": "pat-na", "fill-opacity": 0.8 },
        layout: { visibility: "none" },
      },
      {
        id: "pop-line", type: "line", source: "pop-regions",
        paint: { "line-color": "#ffffff", "line-width": 1.3, "line-opacity": 0.95 },
        layout: { visibility: "none", "line-join": "round" },
      },
      {
        id: "pop-line-hover", type: "line", source: "pop-regions", filter: ["==", ["get", "region"], "__none__"],
        paint: { "line-color": SELECT_BLUE, "line-width": 2.4 },
        layout: { visibility: "none", "line-join": "round" },
      },
    ],
    overlay: [
      { id: "overlay-diff-fill", type: "fill", source: "overlay-diff", paint: { "fill-color": "#ff3b30", "fill-opacity": 0.3 } },
      { id: "overlay-a-line", type: "line", source: "overlay-a", paint: { "line-color": "#007aff", "line-width": 2.4 } },
      { id: "overlay-b-line", type: "line", source: "overlay-b", paint: { "line-color": "#ff9500", "line-width": 2.4, "line-dasharray": [3, 2] } },
    ],
  };
}
