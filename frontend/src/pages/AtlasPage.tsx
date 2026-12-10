import type { Map as MLMap } from "maplibre-gl";
import { Mountain } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { setTerrain, terrainAvailable } from "@/maps/terrain";
import LeftPanel from "@/components/LeftPanel";
import MapLegend from "@/components/MapLegend";
import RightPanel from "@/components/RightPanel";
import SnapshotBanner from "@/components/SnapshotBanner";
import PopulationLegend from "@/components/PopulationLegend";
import { useForeignYear, useMapData, usePolities, usePopulationRegional } from "@/hooks/useAtlasData";
import { nearestRegional, pickRegional } from "@/lib/population";
import { usePlayback } from "@/hooks/usePlayback";
import { PerfProfiler, perfMark } from "@/lib/perf";
import AtlasMap from "@/maps/AtlasMap";
import { useAtlas } from "@/stores/atlasStore";
import PlaybackControls from "@/timeline/PlaybackControls";
import Timeline from "@/timeline/Timeline";

/**
 * The Atlas page stays mounted while other pages are shown (see App), so the MapLibre instance, its sources and
 * its camera survive route changes. `active` is false while hidden: nothing is fetched, no playback runs, and the
 * export button gets no canvas.
 */
export default function AtlasPage({ onMap, active = true }: { onMap?: (m: MLMap | null) => void; active?: boolean }) {
  const year = useAtlas((s) => s.year);
  const setYear = useAtlas((s) => s.setYear);
  const source = useAtlas((s) => s.source);
  const mode = useAtlas((s) => s.mapMode);
  const layers = useAtlas((s) => s.layers);
  const layerOrder = useAtlas((s) => s.layerOrder);
  const lang = useAtlas((s) => s.lang);
  const selected = useAtlas((s) => s.selectedPolity);
  const select = useAtlas((s) => s.selectPolity);
  const flyTo = useAtlas((s) => s.flyTo);
  const map = useRef<MLMap | null>(null);
  const [hasTerrain, setHasTerrain] = useState(false);
  const [terrainOn, setTerrainOn] = useState(false);
  useEffect(() => {
    terrainAvailable().then(setHasTerrain);
  }, []);

  const q = useMapData(undefined, undefined, active);
  const ready = !q.isFetching && q.data?.year === year;
  usePlayback(active && ready);
  useEffect(() => {
    // the container was display:none: let MapLibre re-measure it once the layout is back
    if (!active) {
      onMap?.(null);
      return;
    }
    onMap?.(map.current);
    const id = requestAnimationFrame(() => map.current?.resize());
    return () => cancelAnimationFrame(id);
  }, [active, onMap]);
  useEffect(() => {
    if (q.data) perfMark("data-arrived", q.data.year);
  }, [q.data]);
  const modern = !!q.data?.modern?.available;
  // follow the year the map actually shows (q.data.year), so the overlay never runs ahead of the polities
  const foreign = useForeignYear(q.data?.year ?? year);
  const spheresShown = layers.foreign_spheres.visible && !!foreign?.spheres.features.length;
  const pol = usePolities(year, source, active);
  const polities = modern ? [] : pol.data?.polities;

  useEffect(() => {
    if (flyTo && map.current) map.current.flyTo({ center: [flyTo.lon, flyTo.lat], zoom: flyTo.zoom ?? map.current.getZoom(), duration: 900 });
  }, [flyTo]);
  useEffect(() => () => onMap?.(null), [onMap]);

  // regional density follows the year the map shows, like the foreign overlay
  const regional = usePopulationRegional(active && mode === "population");
  const shownYear = q.data?.year ?? year;
  const picked = useMemo(() => pickRegional(regional.data?.snapshots, shownYear), [regional.data, shownYear]);
  const nearest = useMemo(() => (picked ? null : nearestRegional(regional.data?.snapshots, shownYear)), [picked, regional.data, shownYear]);

  const density = useMemo(() => {
    const out: Record<string, number | null> = {};
    for (const p of polities ?? []) out[p.name_zh] = p.population_density_per_km2;
    return out;
  }, [polities]);

  const highlight = useMemo(() => {
    const p = polities?.find((x) => x.name_zh === selected);
    return p?.existence ? { start: p.existence.start, end: p.existence.end, label: `${p.name_zh} 存续区间` } : null;
  }, [polities, selected]);

  const modernNeedsYear = mode === "modern_official" && year < 1949;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pb-2">
      <div className="flex min-h-0 flex-1 gap-2">
        <PerfProfiler id="LeftPanel"><LeftPanel payload={q.data} polities={polities} /></PerfProfiler>
        <main className="floating relative min-w-0 flex-1 overflow-hidden rounded-[14px] bg-sea" aria-label="历史地图">
          <PerfProfiler id="AtlasMap"><AtlasMap
            payload={q.data}
            foreign={foreign}
            mode={mode}
            layers={layers}
            layerOrder={layerOrder}
            selectedPolity={selected}
            onSelectPolity={(n) => select(n)}
            onMapReady={(m) => {
              map.current = m;
              onMap?.(m);
            }}
            populationDensity={density}
            populationRegions={mode === "population" ? picked?.snapshot ?? null : null}
            lang={lang}
          /></PerfProfiler>
          <PerfProfiler id="SnapshotBanner"><SnapshotBanner payload={q.data} loading={q.isFetching} spheresShown={spheresShown} /></PerfProfiler>
          <div className="absolute right-[10px] top-[158px] z-10">
            <Tip side="left" content={hasTerrain ? "3D 地形（本地 DEM）" : "3D 地形需要本地地形数据，见 scripts/download/manual_sources.md"}>
              <span>
                <Button
                  size="icon"
                  variant="ghost"
                  className={`map-ctl ${terrainOn ? "!bg-azurite !text-white" : ""}`}
                  aria-label="3D 地形"
                  disabled={!hasTerrain}
                  onClick={() => {
                    if (!map.current) return;
                    setTerrain(map.current, !terrainOn);
                    setTerrainOn(!terrainOn);
                  }}
                >
                  <Mountain size={16} strokeWidth={1.8} />
                </Button>
              </span>
            </Tip>
          </div>
          <MapLegend modern={modern} foreign={foreign} />
          {modern && q.data?.modern?.view === "official" && <SouthChinaSeaInset payload={q.data} />}
          {q.isError && (
            <div className="material-thick floating anim-sheet absolute inset-x-0 top-24 mx-auto w-fit rounded-[12px] px-4 py-2.5 text-cinnabar">
              无法连接后端服务：{String((q.error as Error)?.message ?? q.error)}。请确认已运行 <code>uvicorn atlas.api.main:app</code>。
            </div>
          )}
          {modernNeedsYear && (
            <div className="material-thick floating anim-sheet absolute inset-x-0 top-24 mx-auto w-fit rounded-[12px] px-4 py-2.5">
              现代疆域示意图适用于1949年以后，古代王朝不使用现代国界。
              <button className="ml-2 font-medium text-azurite hover:underline" onClick={() => setYear(2026)}>跳到2026年</button>
            </div>
          )}
          {mode === "population" && regional.data && (
            <PopulationLegend active={picked?.snapshot ?? null} offset={picked?.offset ?? null} nearest={nearest} />
          )}
        </main>
        <PerfProfiler id="RightPanel"><RightPanel payload={q.data} polities={polities} /></PerfProfiler>
      </div>
      <footer className="card shrink-0 px-3.5 pb-2.5 pt-2">
        <div className="mb-3 flex items-center">
          <PlaybackControls />
        </div>
        <PerfProfiler id="Timeline"><Timeline highlight={highlight} /></PerfProfiler>
      </footer>
    </div>
  );
}

function SouthChinaSeaInset({ payload }: { payload: NonNullable<ReturnType<typeof useMapData>["data"]> }) {
  const layers = useAtlas((s) => s.layers);
  const layerOrder = useAtlas((s) => s.layerOrder);
  return (
    <div className="floating absolute bottom-10 right-3 z-10 h-[190px] w-[150px] overflow-hidden rounded-[12px] bg-white" data-testid="scs-inset">
      <AtlasMap
        payload={payload}
        mode="political"
        layers={{ ...layers, territories: { ...layers.territories, labels: "off" }, lakes: { ...layers.lakes, labels: "off" }, cities: { ...layers.cities, visible: false }, events: { ...layers.events, visible: false } }}
        layerOrder={layerOrder}
        showControls={false}
        interactive={false}
        initialView={{ center: [114.5, 12.5], zoom: 2.35 }}
        testId="scs-inset-map"
      />
      <div className="material absolute bottom-0 left-0 right-0 py-0.5 text-center text-[11px] font-medium">南海诸岛</div>
    </div>
  );
}
