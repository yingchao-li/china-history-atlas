import maplibregl, { type GeoJSONSource, type Map as MLMap, type MapLayerMouseEvent } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { hashColor } from "@/lib/colors";
import { perfCount, perfMark, perfSetData, perfSetDataSkipped, perfState } from "@/lib/perf";
import { formatYear } from "@/lib/years";
import { useBasemap, useReference } from "@/hooks/useAtlasData";
import type { LayerId, LayerSetting, MapMode } from "@/stores/atlasStore";
import type { ForeignPointProps, ForeignYear, MapPayload, RegionalSnapshot, RegionProps, SphereProps, TerritoryProps } from "@/types/atlas";
import { regionPopup } from "./populationPopup";
import { pointPopup, spherePopup } from "./foreignPopup";
import { territoryLabelRanks } from "./labelRanks";
import { MarkerSet, popupContent, type MarkerItem } from "./markers";
import { registerPatterns, registerPowerPatterns } from "./patterns";
import {
  baseStyle, CONFIDENCE_COLOR, emptySources, FILL_OPACITY_BY_CONTROL, FOREIGN_CLICK_LAYERS, FOREIGN_FILL_OPACITY, layerSpecs, type SourceId,
} from "./style";

export interface MapOverlays {
  a?: GeoJSON.Geometry | null;
  b?: GeoJSON.Geometry | null;
  diff?: GeoJSON.Geometry | null;
}

interface Props {
  payload?: MapPayload | null;
  /** Late-Qing spheres, leased territories and ports valid in the displayed year. Optional; maps that omit it draw none. */
  foreign?: ForeignYear | null;
  mode: MapMode;
  layers: Record<LayerId, LayerSetting>;
  layerOrder: LayerId[];
  selectedPolity?: string | null;
  onSelectPolity?: (name: string | null, props?: TerritoryProps) => void;
  onMapReady?: (map: MLMap) => void;
  overlays?: MapOverlays;
  populationDensity?: Record<string, number | null>;
  /** Regional density record shown in population mode (null = none within ±10 years: no regional layer). */
  populationRegions?: RegionalSnapshot | null;
  initialView?: { center: [number, number]; zoom: number };
  showControls?: boolean;
  interactive?: boolean;
  lang?: "zh" | "en";
  className?: string;
  testId?: string;
}

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const asFC = (g?: GeoJSON.Geometry | null): GeoJSON.FeatureCollection =>
  g ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: g, properties: {} }] } : EMPTY;

const SPEC = layerSpecs();

/** Group draw order: the regional population layers sit right above the polity fills. */
function withPopulation(order: readonly string[]): string[] {
  const out: string[] = [];
  for (const g of order) {
    out.push(g);
    if (g === "territories") out.push("population");
  }
  if (!out.includes("population")) out.push("population");
  return [...out, "overlay"];
}

function withColors(fc: GeoJSON.FeatureCollection | null | undefined, key: string): GeoJSON.FeatureCollection {
  if (!fc) return EMPTY;
  return {
    type: "FeatureCollection",
    features: fc.features.map((f) => {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const k = (p[key] as string) || (p.name_zh as string) || "?";
      return { ...f, properties: { ...p, _color: (p.color as string) || hashColor(k) } };
    }),
  };
}

export default function AtlasMap({
  payload, foreign, mode, layers, layerOrder, selectedPolity, onSelectPolity, onMapReady, overlays, populationDensity, populationRegions,
  initialView = { center: [108, 34], zoom: 3.2 }, showControls = true, interactive = true, lang = "zh", className, testId,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markersRef = useRef<{ labels: MarkerSet; cities: MarkerSet; events: MarkerSet; fiSpheres: MarkerSet; fiTerritories: MarkerSet; fiPorts: MarkerSet } | null>(null);
  const foreignRef = useRef<ForeignYear | null | undefined>(foreign);
  foreignRef.current = foreign;
  const yearRef = useRef<number | undefined>(payload?.year);
  yearRef.current = payload?.year;
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const [ready, setReady] = useState(false);
  const [cursor, setCursor] = useState<{ lng: number; lat: number } | null>(null);
  const basemap = useBasemap();
  const reference = useReference();
  const hovered = useRef<string | number | null>(null);
  const onSelectRef = useRef(onSelectPolity);
  onSelectRef.current = onSelectPolity;
  const popRef = useRef<RegionalSnapshot | null | undefined>(null);
  popRef.current = mode === "population" ? populationRegions : null;

  // ------------------------------------------------------------------ init
  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({
      container: container.current,
      style: baseStyle(),
      center: initialView.center,
      zoom: initialView.zoom,
      minZoom: 1.5,
      maxZoom: 11,
      attributionControl: false,
      dragRotate: true,
      interactive,
      canvasContextAttributes: { preserveDrawingBuffer: true },
      localIdeographFontFamily: "'PingFang SC', 'Noto Sans SC', sans-serif",
    });
    mapRef.current = map;
    perfCount("mapInits");
    if (showControls) {
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
      map.addControl(new maplibregl.FullscreenControl(), "top-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 120 }), "bottom-right");
    }
    map.on("load", () => {
      for (const [id, src] of Object.entries(emptySources())) map.addSource(id, src);
      registerPatterns(map);
      for (const spec of SPEC.base) map.addLayer(spec);
      for (const group of withPopulation(layerOrder)) for (const spec of SPEC[group] ?? []) map.addLayer(spec);
      const onMove = (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (hovered.current !== null) map.setFeatureState({ source: "territories", id: hovered.current }, { hover: false });
        hovered.current = (f?.id as string | number | undefined) ?? null;
        if (hovered.current !== null) map.setFeatureState({ source: "territories", id: hovered.current }, { hover: true });
        map.getCanvas().style.cursor = f ? "pointer" : "";
      };
      map.on("mousemove", "terr-fill", onMove);
      map.on("mouseleave", "terr-fill", () => {
        if (hovered.current !== null) map.setFeatureState({ source: "territories", id: hovered.current }, { hover: false });
        hovered.current = null;
        map.getCanvas().style.cursor = "";
      });
      const showPopup = (lngLat: maplibregl.LngLatLike, content: HTMLElement) => {
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ offset: 10, maxWidth: "340px", closeButton: true }).setLngLat(lngLat).setDOMContent(content).addTo(map);
      };
      map.on("click", (e) => {
        const pop = popRef.current;
        if (pop) {
          const hit = map.queryRenderedFeatures(e.point, { layers: ["pop-fill", "pop-na"].filter((id) => map.getLayer(id)) })[0];
          const full = hit && pop.regions.features.find((f) => f.properties.region === hit.properties?.region)?.properties;
          if (full) {
            showPopup(e.lngLat, regionPopup(full as RegionProps, pop));
            map.setFilter("pop-line-hover", ["==", ["get", "region"], full.region]);
            return;
          }
        }
        const fy = foreignRef.current;
        if (fy) {
          // queryRenderedFeatures flattens nested properties to strings, so look the full records up by id
          const hits = map.queryRenderedFeatures(e.point, { layers: FOREIGN_CLICK_LAYERS.filter((id) => map.getLayer(id)) });
          const pointHit = hits.find((h) => h.layer.id !== "fi-sphere-wash");
          if (pointHit) {
            const full = fy.points.features.find((f) => f.properties.id === pointHit.properties?.id)?.properties;
            if (full) {
              showPopup((pointHit.geometry as GeoJSON.Point).coordinates as [number, number], pointPopup(full as ForeignPointProps, fy, yearRef.current ?? 0));
              return;
            }
          }
          const ids = new Set(hits.filter((h) => h.layer.id === "fi-sphere-wash").map((h) => h.properties?.id));
          const spheres = fy.spheres.features.filter((f) => ids.has(f.properties.id)).map((f) => f.properties as SphereProps);
          if (spheres.length) showPopup(e.lngLat, spherePopup(spheres, fy));
        }
        const hits = map.queryRenderedFeatures(e.point, { layers: ["terr-fill", "modern-claim-fill", "modern-control-fill"] });
        const p = hits[0]?.properties as TerritoryProps | undefined;
        onSelectRef.current?.(p ? (p.polity_name_zh ?? p.name_zh) : null, p);
      });
      for (const id of ["pop-fill", "pop-na"]) {
        map.on("mouseenter", id, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", id, () => (map.getCanvas().style.cursor = ""));
      }
      for (const id of ["fi-terr-ring", "fi-terr-solid", "fi-port"])
        if (map.getLayer(id)) {
          map.on("mouseenter", id, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", id, () => (map.getCanvas().style.cursor = ""));
        }
      markersRef.current = {
        labels: new MarkerSet(map, 2),
        cities: new MarkerSet(map, 2),
        events: new MarkerSet(map, 2),
        fiSpheres: new MarkerSet(map, 2),
        fiTerritories: new MarkerSet(map, 2),
        fiPorts: new MarkerSet(map, 2),
      };
      setReady(true);
      // only the main Atlas map is exposed to the probes (a page-owned map would keep its whole DOM alive after unmount)
      if (showControls && !testId) perfState.map = map;
      onMapReady?.(map);
    });
    let raf = 0;
    map.on("mousemove", (e) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setCursor({ lng: e.lngLat.lng, lat: e.lngLat.lat }));
    });
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(container.current);
    return () => {
      ro.disconnect();
      markersRef.current?.labels.destroy();
      markersRef.current?.cities.destroy();
      markersRef.current?.events.destroy();
      markersRef.current?.fiSpheres.destroy();
      markersRef.current?.fiTerritories.destroy();
      markersRef.current?.fiPorts.destroy();
      popupRef.current?.remove();
      if (perfState.map === map) perfState.map = null;
      map.remove();
      perfCount("mapRemoves");
      mapRef.current = null;
      applied.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // What each source currently shows. Layers whose geometry is unchanged between two years (the layer cache hands
  // out the very same `features` array for the same version) are not pushed again: setData re-tiles the whole layer.
  const applied = useRef(new Map<string, unknown>());
  /** Returns true when the source was actually updated. */
  const setData = (id: SourceId, data: GeoJSON.FeatureCollection | null | undefined): boolean => {
    const src = mapRef.current?.getSource(id) as GeoJSONSource | undefined;
    if (!src) return false;
    const token = data?.features ?? data ?? EMPTY;
    if (applied.current.get(id) === token) {
      if (showControls) perfSetDataSkipped(id);
      return false;
    }
    applied.current.set(id, token);
    if (showControls) perfSetData(id, data);
    src.setData(data ?? EMPTY);
    return true;
  };

  // ------------------------------------------------------------------ static layers
  useEffect(() => {
    if (!ready || !basemap.data) return;
    setData("land", basemap.data.land as GeoJSON.FeatureCollection);
    setData("physical", basemap.data.physical_regions as GeoJSON.FeatureCollection);
  }, [ready, basemap.data]);
  useEffect(() => {
    if (!ready || !reference.data) return;
    setData("ref-rivers", reference.data.rivers as GeoJSON.FeatureCollection);
    setData("ref-lakes", reference.data.lakes as GeoJSON.FeatureCollection);
    setData("ref-coast", reference.data.coastline as GeoJSON.FeatureCollection);
  }, [ready, reference.data]);

  // ------------------------------------------------------------------ per-year data
  // keyed on the features array, not on the payload layer object: the former keeps its identity across years
  // for as long as the layer's version does, so colours are computed (and the map updated) only on real changes
  const terrFeatures = payload?.territories?.features;
  const territories = useMemo(() => withColors(payload?.territories as GeoJSON.FeatureCollection | null, "polity_name_zh"), [terrFeatures]); // eslint-disable-line react-hooks/exhaustive-deps
  const controlFeatures = payload?.modern?.control?.features;
  const modernControl = useMemo(() => withColors(payload?.modern?.control as GeoJSON.FeatureCollection | undefined, "sovereign_en"), [controlFeatures]); // eslint-disable-line react-hooks/exhaustive-deps
  const mouthList = payload?.yellow_river?.mouths;
  const mouthsFC = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: "FeatureCollection",
      features: (mouthList ?? []).map((m) => ({ type: "Feature", geometry: { type: "Point", coordinates: [m.lon, m.lat] }, properties: m })),
    }),
    [mouthList],
  );

  useEffect(() => {
    if (!ready) return;
    let pushed = false;
    const put = (id: SourceId, d: GeoJSON.FeatureCollection | null | undefined) => {
      if (setData(id, d)) pushed = true;
    };
    put("territories", territories);
    put("regions", payload?.regions as GeoJSON.FeatureCollection | undefined);
    put("paleo-sea", payload?.coastlines as GeoJSON.FeatureCollection | undefined);
    put("lakes-hist", payload?.lakes as GeoJSON.FeatureCollection | undefined);
    put("rivers-hist", payload?.rivers as GeoJSON.FeatureCollection | undefined);
    put("yellow-river", payload?.yellow_river?.features as GeoJSON.FeatureCollection | undefined);
    put("yr-mouths", mouthsFC);
    put("walls", payload?.walls as GeoJSON.FeatureCollection | undefined);
    put("canals", payload?.canals as GeoJSON.FeatureCollection | undefined);
    put("routes", payload?.routes as GeoJSON.FeatureCollection | undefined);
    put("modern-claim", payload?.modern?.claim as GeoJSON.FeatureCollection | undefined);
    put("modern-control", modernControl);
    put("modern-disputed", payload?.modern?.disputed as GeoJSON.FeatureCollection | undefined);
    put("maritime", payload?.modern?.maritime_claim as GeoJSON.FeatureCollection | undefined);
    if (showControls && payload) {
      const y = payload.year;
      perfMark("data-pushed", y);
      // what the map shows right now, per layer (selectedYear lives in the store, displayedYear is the payload's)
      perfState.displayed = { year: y, versions: payload.versions ?? null, territorySnapshotId: payload.territories?.resolution?.snapshot_id ?? null, regionsSnapshotId: (payload.regions as { resolution?: { snapshot_id?: string } } | undefined)?.resolution?.snapshot_id ?? null };
      // when every layer was unchanged the map has nothing new to draw and never fires another "idle"
      if (pushed) mapRef.current?.once("idle", () => perfMark("map-idle", y));
      else requestAnimationFrame(() => perfMark("map-idle", y));
    }
  }, [ready, payload, territories, modernControl, mouthsFC]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (foreign) registerPowerPatterns(map, foreign.powers); // images first, so the pattern expression never misses
    setData("foreign-spheres", foreign?.spheres as GeoJSON.FeatureCollection | undefined);
    setData("foreign-points", foreign?.points as GeoJSON.FeatureCollection | undefined);
    popupRef.current?.remove();
    const ms = markersRef.current;
    if (!ms) return;
    ms.fiSpheres.update(
      (foreign?.spheres.features ?? []).map((f) => ({
        id: f.properties.id, lngLat: f.properties.label, className: "atlas-label atlas-label--foreign",
        text: lang === "en" ? f.properties.name_en : f.properties.name_zh, color: f.properties._color, rank: 1,
      })),
    );
    ms.fiTerritories.update(
      (foreign?.points.features ?? []).filter((f) => f.properties.layer === "foreign_territory").map((f) => ({
        id: f.properties.id, lngLat: (f.geometry as GeoJSON.Point).coordinates as [number, number],
        className: "atlas-label atlas-label--foreign", text: lang === "en" ? f.properties.name_en : f.properties.name_zh,
        color: f.properties._color, rank: 0, offset: [0, 16] as [number, number],
      })),
    );
    ms.fiPorts.update(
      (foreign?.points.features ?? []).filter((f) => f.properties.layer === "treaty_port").map((f) => ({
        id: f.properties.id, lngLat: (f.geometry as GeoJSON.Point).coordinates as [number, number],
        className: "atlas-label atlas-label--port", text: lang === "en" ? f.properties.name_en : f.properties.name_zh,
        rank: 2, offset: [0, 12] as [number, number],
      })),
    );
  }, [ready, foreign, lang]);

  useEffect(() => {
    if (!ready) return;
    setData("overlay-a", asFC(overlays?.a));
    setData("overlay-b", asFC(overlays?.b));
    setData("overlay-diff", asFC(overlays?.diff));
  }, [ready, overlays?.a, overlays?.b, overlays?.diff]);

  const regionalOn = mode === "population" && !!populationRegions;
  // ------------------------------------------------------------------ style by mode & layer settings
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const vis = (id: string, on: boolean) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    const op = (id: string, prop: string, v: unknown) => map.getLayer(id) && map.setPaintProperty(id, prop as never, v as never);
    for (const [group, specs] of Object.entries(SPEC)) {
      if (group === "base" || group === "overlay") continue;
      const s = layers[group as LayerId];
      if (!s) continue;
      for (const spec of specs) {
        vis(spec.id, s.visible);
        if (spec.type === "line") {
          const base = (spec.paint as Record<string, unknown> | undefined)?.["line-width"];
          op(spec.id, "line-opacity", s.opacity);
          if (typeof base === "number") op(spec.id, "line-width", base * s.width);
          if (s.color && !spec.id.startsWith("terr") && !spec.id.startsWith("modern") && !spec.id.startsWith("fi-")) op(spec.id, "line-color", s.color);
        }
      }
    }
    // fills and circles are not covered by the line loop above
    const fs = layers.foreign_spheres?.opacity ?? 1;
    op("fi-sphere-wash", "fill-opacity", FOREIGN_FILL_OPACITY.wash * fs);
    op("fi-sphere-hatch", "fill-opacity", FOREIGN_FILL_OPACITY.hatch * fs);
    for (const [id, lid] of [["fi-terr-ring", "foreign_territories"], ["fi-terr-solid", "foreign_territories"], ["fi-port", "treaty_ports"]] as const) {
      const o = layers[lid]?.opacity ?? 1;
      op(id, "circle-opacity", o);
      op(id, "circle-stroke-opacity", o);
    }
    const t = layers.territories;
    // map-mode specific territory styling
    // population mode with a regional record: the polity fill would compete with the density colours, keep its outlines only
    const fillOpacity =
      mode === "population" && regionalOn ? 0
        : mode === "physical" ? 0.06 : mode === "admin" ? 0.18 : mode === "uncertainty" ? 0.5 : FILL_OPACITY_BY_CONTROL;
    op("terr-fill", "fill-opacity", typeof fillOpacity === "number" ? fillOpacity * t.opacity : ["*", fillOpacity, t.opacity]);
    const color: unknown =
      mode === "uncertainty"
        ? CONFIDENCE_COLOR
        : mode === "population"
          ? ["case", ["boolean", ["feature-state", "hasPop"], false],
              ["interpolate", ["linear"], ["feature-state", "density"], 0, "#e8f5ec", 20, "#a8dbb8", 60, "#34c759", 150, "#1a6b31"],
              "#d9dcd8"]
          : t.color ?? ["get", "_color"];
    op("terr-fill", "fill-color", color);
    const filter: unknown =
      mode === "direct" ? ["==", ["get", "control_type"], "direct_administrative"]
        : mode === "influence" ? ["!=", ["get", "control_type"], "tributary_relationship"]
          : null;
    map.setFilter("terr-fill", filter as never);
    vis("terr-pattern", t.visible && mode !== "physical" && mode !== "uncertainty" && mode !== "population");
    vis("terr-stale", t.visible && !regionalOn);
    vis("regions-line", layers.regions.visible || mode === "admin");
    op("terr-line", "line-opacity", (mode === "physical" ? 0.45 : 0.85) * t.opacity);
    // modern layers depend on the modern view in the payload
    const mv = payload?.modern?.view;
    vis("modern-claim-fill", t.visible && !!payload?.modern?.claim);
    vis("modern-claim-line", t.visible && !!payload?.modern?.claim);
    vis("maritime-line", t.visible && !!payload?.modern?.maritime_claim);
    vis("modern-control-fill", t.visible && !!payload?.modern?.control && mv !== "research");
    vis("modern-control-line", t.visible && !!payload?.modern?.control);
    vis("modern-disputed-fill", t.visible && !!payload?.modern?.disputed);
    vis("modern-disputed-line", t.visible && !!payload?.modern?.disputed);
    // label density
    const dens = { off: 0, low: 1, normal: 2, high: 3 } as const;
    markersRef.current?.labels.setDensity(t.visible ? dens[t.labels] : 0);
    markersRef.current?.cities.setDensity(layers.cities.visible ? dens[layers.cities.labels] : 0);
    markersRef.current?.events.setDensity(layers.events.visible ? 3 : 0);
    for (const [set, id] of [["fiSpheres", "foreign_spheres"], ["fiTerritories", "foreign_territories"], ["fiPorts", "treaty_ports"]] as const) {
      const l = layers[id];
      markersRef.current?.[set].setDensity(l?.visible ? dens[l.labels] : 0);
    }
  }, [ready, mode, layers, payload?.modern, regionalOn]);

  // layer order
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    for (const group of withPopulation(layerOrder)) for (const spec of SPEC[group] ?? []) if (map.getLayer(spec.id)) map.moveLayer(spec.id);
  }, [ready, layerOrder]);

  // selection highlight
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    for (const id of ["terr-selected", "terr-selected-glow"]) if (map.getLayer(id)) map.setFilter(id, ["==", ["get", "polity_name_zh"], selectedPolity ?? "__none__"]);
  }, [ready, selectedPolity, territories]);

  // population mode: regional density record (replaces the per-polity colouring while it is shown)
  const popFeatures = mode === "population" ? populationRegions?.regions ?? null : null;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    setData("pop-regions", popFeatures ?? EMPTY);
    const on = !!popFeatures;
    for (const spec of SPEC.population) if (map.getLayer(spec.id)) map.setLayoutProperty(spec.id, "visibility", on ? "visible" : "none");
    if (map.getLayer("pop-line-hover")) map.setFilter("pop-line-hover", ["==", ["get", "region"], "__none__"]);
    if (!on) popupRef.current?.remove();
  }, [ready, popFeatures]);

  // population mode: feature-state per polity
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || mode !== "population") return;
    for (const f of territories.features) {
      const p = f.properties as TerritoryProps;
      const d = populationDensity?.[p.polity_name_zh ?? p.name_zh];
      map.setFeatureState({ source: "territories", id: p.id }, { hasPop: d !== undefined && d !== null, density: d ?? 0 });
    }
  }, [ready, mode, populationDensity, territories]);

  // ------------------------------------------------------------------ DOM labels, cities, events
  // Three independent effects, each keyed on the identity of its own geometry: a year step that only changes the
  // polity layer no longer rebuilds the city and event markers (and vice versa).
  const claimFeatures = payload?.modern?.claim?.features;
  const lakeFeatures = payload?.lakes?.features;
  const cityFeatures = payload?.cities?.features;
  const eventFeatures = payload?.events?.features;
  const payloadYear = payload?.year;

  useEffect(() => {
    const ms = markersRef.current;
    if (!ready || !ms) return;
    const labels: MarkerItem[] = [];
    // label rank is relative to the snapshot, so eras of many small states still get labels
    const byArea = [...territories.features]
      .map((f) => f.properties as TerritoryProps)
      .filter((p) => p.label)
      .sort((a, b) => (b.area_km2 ?? 0) - (a.area_km2 ?? 0));
    // the main polity and the largest few others keep their names at every zoom, also for sources without a main flag
    const plan = territoryLabelRanks(byArea.map((p) => ({ name: p.name_zh, isMain: p.is_main, area: p.area_km2 })));
    byArea.forEach((p, i) => {
      const { rank, tier } = plan[i];
      const name = lang === "en" ? (p.name_en ?? p.name_zh) : p.name_zh;
      // a polity carried forward from an older snapshot is named as gone, never as if it still existed
      const text = !p.stale ? name
        : p.stale_kind === "ended" && p.stale_since !== undefined ? `${name}（${formatYear(p.stale_since)}已终）`
          : p.stale_kind === "not_yet" ? `${name}（尚未建立）` : `${name}（原数据误标）`;
      labels.push({ id: p.id, lngLat: p.label!, className: `atlas-label atlas-label--${tier}${p.stale ? " atlas-label--stale" : ""}`, text, rank });
    });
    for (const f of (claimFeatures ?? []) as GeoJSON.Feature[]) {
      const p = f.properties as Record<string, unknown>;
      const lab = p.label as [number, number] | undefined;
      if (!lab || !(p.is_prc_official || (p.area_km2 as number) > 300_000)) continue;
      labels.push({
        id: String(p.id), lngLat: lab, className: p.is_prc_official && p.adm0_a3 === "CHN" ? "atlas-label atlas-label--main" : "atlas-label atlas-label--minor",
        text: String(lang === "en" ? p.name_en : p.name_zh), rank: p.adm0_a3 === "CHN" ? 0 : 2,
      });
    }
    for (const f of (lakeFeatures ?? []) as GeoJSON.Feature[]) {
      const p = f.properties as Record<string, unknown>;
      const lab = p.label as [number, number] | undefined;
      if (lab) labels.push({ id: String(p.id), lngLat: lab, className: "atlas-label atlas-label--minor", text: String(p.name_zh), rank: 2 });
    }
    ms.labels.update(labels);
  }, [ready, territories, claimFeatures, lakeFeatures, lang]);

  useEffect(() => {
    const ms = markersRef.current;
    if (!ready || !ms) return;
    const cities: MarkerItem[] = [];
    for (const f of (cityFeatures ?? []) as GeoJSON.Feature<GeoJSON.Point>[]) {
      const p = f.properties as Record<string, unknown>;
      const cap = !!p.is_capital_now;
      const tier = (p.tier as number | undefined) ?? 3;
      cities.push({
        id: String(p.id), lngLat: f.geometry.coordinates as [number, number],
        className: cap ? "atlas-city atlas-city--capital" : "atlas-city",
        text: String(p.name_zh), rank: cap ? 0 : Math.min(4, tier + 1),
        title: [p.name_zh, p.modern_name_zh ? `今${p.modern_name_zh}` : "", p.remark_zh ?? ""].filter(Boolean).join("，"),
      });
    }
    ms.cities.update(cities);
  }, [ready, cityFeatures]);

  useEffect(() => {
    const ms = markersRef.current;
    if (!ready || !ms) return;
    const evs: MarkerItem[] = [];
    for (const f of (eventFeatures ?? []) as GeoJSON.Feature<GeoJSON.Point>[]) {
      if (!f.geometry) continue;
      const p = f.properties as Record<string, unknown>;
      const cites = ((p.citations as Record<string, string>[] | undefined) ?? []).map(
        (c) => [c.work ?? c.work_zh, c.loc].filter(Boolean).join(" "),
      );
      const river = p.category === "yellow_river";
      evs.push({
        id: String(p.id), lngLat: f.geometry.coordinates as [number, number],
        className: (river ? "atlas-event atlas-event--river" : "atlas-event") +
          (payloadYear !== undefined && typeof p.event_year === "number" && p.event_year > payloadYear ? " atlas-event--future" : ""),
        rank: 0,
        title: String(p.name_zh),
        popup: () =>
          popupContent({
            title: String(p.name_zh),
            subtitle: [formatYear(p.event_year as number), p.site_zh].filter(Boolean).join("，"),
            body: (p.description_zh as string | undefined) ?? undefined,
            cites,
            note: river ? `位置为今地近似（${p.spatial_precision}），非实测决口点` : undefined,
          }),
      });
    }
    ms.events.update(evs);
  }, [ready, eventFeatures, payloadYear]);

  return (
    <div className={className ?? "relative h-full w-full"} data-testid={testId ?? "atlas-map"}>
      <div ref={container} style={{ position: "absolute", inset: 0 }} />
      {showControls && cursor && (
        <div className="pointer-events-none absolute bottom-2 left-2 material rounded-full px-2.5 py-0.5 text-[11px] font-medium text-ink-soft tabular-nums">
          {Math.abs(cursor.lat).toFixed(2)}°{cursor.lat >= 0 ? "N" : "S"} {Math.abs(cursor.lng).toFixed(2)}°{cursor.lng >= 0 ? "E" : "W"}
        </div>
      )}
    </div>
  );
}

