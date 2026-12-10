import { useQuery } from "@tanstack/react-query";
import type { Map as MLMap } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useMapData, usePolities, useSources } from "@/hooks/useAtlasData";
import { formatArea } from "@/lib/utils";
import { formatYear, parseYearInput } from "@/lib/years";
import AtlasMap from "@/maps/AtlasMap";
import { syncMaps } from "@/maps/sync";
import { api, type CompareResult } from "@/services/api";
import { useAtlas, type LayerId, type LayerSetting } from "@/stores/atlasStore";

interface Side {
  year: number;
  source: string;
  polity: string | null;
}

const PRESETS: { label: string; a: Side; b: Side; view: [number, number, number] }[] = [
  { label: "唐朝在中亚（700）", a: { year: 700, source: "jiangshan", polity: "唐" }, b: { year: 700, source: "toolbay", polity: "唐" }, view: [85, 40, 3.2] },
  { label: "唐安北都护府（660）", a: { year: 660, source: "jiangshan", polity: "唐" }, b: { year: 660, source: "toolbay", polity: "唐" }, view: [105, 45, 3.1] },
  { label: "辽对蒙古高原（1100）", a: { year: 1100, source: "jiangshan", polity: "辽" }, b: { year: 1100, source: "hb", polity: "Liao" }, view: [112, 45, 3.4] },
  { label: "元朝西伯利亚（1280）", a: { year: 1280, source: "jiangshan", polity: "元" }, b: { year: 1280, source: "hb", polity: "Great Khanate" }, view: [105, 45, 2.6] },
  { label: "明东北卫所（1410）", a: { year: 1410, source: "jiangshan", polity: "明" }, b: { year: 1410, source: "toolbay", polity: "明" }, view: [128, 46, 3.3] },
  { label: "清朝疆域（1820）", a: { year: 1820, source: "jiangshan", polity: "清" }, b: { year: 1815, source: "hb", polity: "Manchu Empire" }, view: [100, 38, 2.8] },
];

type View = "side" | "swipe" | "overlay";
type Diff = "symmetric_difference" | "intersection" | "union" | "only_a" | "only_b";

function compareLayers(base: Record<LayerId, LayerSetting>): Record<LayerId, LayerSetting> {
  const out = { ...base };
  for (const id of ["cities", "events", "walls", "canals", "routes", "regions", "yellow_river", "rivers_hist", "lakes"] as LayerId[]) out[id] = { ...base[id], visible: false };
  out.territories = { ...base.territories, visible: true, opacity: 0.85, labels: "low" };
  return out;
}

export default function ComparePage() {
  const baseLayers = useAtlas((s) => s.layers);
  const layerOrder = useAtlas((s) => s.layerOrder);
  const layers = useMemo(() => compareLayers(baseLayers), [baseLayers]);
  const [a, setA] = useState<Side>(PRESETS[3].a);
  const [b, setB] = useState<Side>(PRESETS[3].b);
  const [view, setView] = useState<View>("side");
  const [diff, setDiff] = useState<Diff>("symmetric_difference");
  const [swipe, setSwipe] = useState(50);
  const qa = useMapData(a.year, a.source);
  const qb = useMapData(b.year, b.source);
  const cmp = useQuery({
    queryKey: ["compare", a, b],
    queryFn: () => api.compare({ a: { year: a.year, source: a.source, polity: a.polity }, b: { year: b.year, source: b.source, polity: b.polity } }),
    staleTime: Infinity,
  });
  const maps = useRef<(MLMap | null)[]>([null, null, null]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    maps.current = [null, null, null];
  }, [view]);
  useEffect(() => {
    const ms = maps.current.filter(Boolean) as MLMap[];
    if (ms.length >= 2) return syncMaps(...ms);
  }, [tick, view]);
  const applyPreset = (i: number) => {
    const p = PRESETS[i];
    setA(p.a);
    setB(p.b);
    for (const m of maps.current) m?.jumpTo({ center: [p.view[0], p.view[1]], zoom: p.view[2] });
  };
  const overlays = { a: cmp.data?.a.geometry, b: cmp.data?.b.geometry, diff: cmp.data?.metrics.geometries?.[diff] ?? null };
  const register = (i: number) => (m: MLMap) => {
    maps.current[i] = m;
    setTick((t) => t + 1);
  };

  return (
    <div className="flex min-h-0 flex-1" data-testid="compare-page">
      <aside className="scroll-thin w-[330px] shrink-0 overflow-auto border-r border-rule bg-panel p-4">
        <h1 className="font-serif-year text-[22px] font-bold">多数据源对比</h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">比较不同数据源对同一时期疆域的重建。差异反映重建方法和资料的分歧，不是历史上的实际变化量。</p>
        <h2 className="mt-4 font-serif-year text-[14px] font-bold">研究专题</h2>
        <div className="mt-1 flex flex-wrap gap-1">
          {PRESETS.map((p, i) => (
            <Button key={p.label} size="sm" variant="outline" onClick={() => applyPreset(i)}>{p.label}</Button>
          ))}
        </div>
        <SideEditor label="A（蓝色实线）" side={a} onChange={setA} />
        <SideEditor label="B（金色虚线）" side={b} onChange={setB} />
        <h2 className="mt-4 font-serif-year text-[14px] font-bold">显示方式</h2>
        <div className="mt-1 flex gap-1">
          {(["side", "swipe", "overlay"] as View[]).map((v) => (
            <Button key={v} size="sm" variant={view === v ? "active" : "outline"} onClick={() => setView(v)}>
              {{ side: "双屏", swipe: "卷帘", overlay: "叠加" }[v]}
            </Button>
          ))}
        </div>
        <h2 className="mt-4 font-serif-year text-[14px] font-bold">差异区域</h2>
        <div className="mt-1 flex flex-wrap gap-1">
          {(["symmetric_difference", "intersection", "union", "only_a", "only_b"] as Diff[]).map((d) => (
            <Button key={d} size="sm" variant={diff === d ? "active" : "outline"} onClick={() => setDiff(d)}>
              {{ symmetric_difference: "对称差（分歧）", intersection: "交集", union: "并集", only_a: "仅A", only_b: "仅B" }[d]}
            </Button>
          ))}
        </div>
        <Metrics r={cmp.data} loading={cmp.isFetching} />
      </aside>
      <main className="relative min-w-0 flex-1">
        {view === "side" && (
          <div className="grid h-full grid-cols-2 gap-px bg-rule">
            <Panel label={`A ${formatYear(a.year)} ${a.source}`} q={qa.data} layers={layers} order={layerOrder} overlays={{ a: overlays.a, diff: overlays.diff }} onReady={register(0)} />
            <Panel label={`B ${formatYear(b.year)} ${b.source}`} q={qb.data} layers={layers} order={layerOrder} overlays={{ b: overlays.b, diff: overlays.diff }} onReady={register(1)} />
          </div>
        )}
        {view === "swipe" && (
          <div className="relative h-full">
            <div className="absolute inset-0">
              <Panel label={`B ${formatYear(b.year)} ${b.source}`} q={qb.data} layers={layers} order={layerOrder} overlays={{ b: overlays.b }} onReady={register(1)} labelRight />
            </div>
            <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - swipe}% 0 0)` }}>
              <Panel label={`A ${formatYear(a.year)} ${a.source}`} q={qa.data} layers={layers} order={layerOrder} overlays={{ a: overlays.a }} onReady={register(0)} />
            </div>
            <input type="range" min={0} max={100} value={swipe} onChange={(e) => setSwipe(Number(e.target.value))} aria-label="卷帘位置"
              className="absolute bottom-6 left-1/2 z-20 w-[320px] -translate-x-1/2" />
            <div className="pointer-events-none absolute inset-y-0 z-10 w-[2px] bg-ink" style={{ left: `${swipe}%` }} />
          </div>
        )}
        {view === "overlay" && (
          <Panel label={`A ${formatYear(a.year)} / B ${formatYear(b.year)}`} q={qa.data} layers={{ ...layers, territories: { ...layers.territories, opacity: 0.35 } }} order={layerOrder} overlays={overlays} onReady={register(2)} />
        )}
      </main>
    </div>
  );
}

function Panel({ label, q, layers, order, overlays, onReady, labelRight }: {
  label: string; q?: Parameters<typeof AtlasMap>[0]["payload"]; layers: Record<LayerId, LayerSetting>; order: LayerId[];
  overlays: Parameters<typeof AtlasMap>[0]["overlays"]; onReady: (m: MLMap) => void; labelRight?: boolean;
}) {
  return (
    <div className="relative h-full">
      <AtlasMap payload={q} mode="political" layers={layers} layerOrder={order} overlays={overlays} onMapReady={onReady} initialView={{ center: [105, 45], zoom: 2.6 }} />
      <div className={`absolute top-3 rounded-[4px] bg-white/92 px-2 py-1 text-[12.5px] font-medium shadow-sm ${labelRight ? "right-14" : "left-3"}`}>{label}</div>
    </div>
  );
}

function SideEditor({ label, side, onChange }: { label: string; side: Side; onChange: (s: Side) => void }) {
  const sources = useSources();
  const pol = usePolities(side.year, side.source);
  const [draft, setDraft] = useState(String(side.year));
  useEffect(() => setDraft(String(side.year)), [side.year]);
  return (
    <fieldset className="mt-4 rounded-[6px] border border-rule p-3">
      <legend className="px-1 font-serif-year text-[13.5px] font-bold">{label}</legend>
      <div className="grid grid-cols-[48px_minmax(0,1fr)] items-center gap-2 text-[12.5px]">
        <span className="text-ink-soft">年份</span>
        <input className="h-7 w-full min-w-0 rounded-[4px] border border-rule px-2" value={draft} onChange={(e) => setDraft(e.target.value)}
          onBlur={() => { const y = parseYearInput(draft); if (y !== null && y >= -770 && y <= 2026) onChange({ ...side, year: y }); }} aria-label={`${label}年份`} />
        <span className="text-ink-soft">数据源</span>
        <select className="h-7 w-full min-w-0 rounded-[4px] border border-rule bg-white" value={side.source} onChange={(e) => onChange({ ...side, source: e.target.value, polity: null })}>
          {(sources.data?.sources ?? []).filter((s) => s.has_territories).map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <span className="text-ink-soft">政权</span>
        <select className="h-7 w-full min-w-0 rounded-[4px] border border-rule bg-white" value={side.polity ?? ""} onChange={(e) => onChange({ ...side, polity: e.target.value || null })}>
          <option value="">（全部政权并集）</option>
          {side.polity && !(pol.data?.polities ?? []).some((p) => p.name_zh === side.polity) && <option value={side.polity}>{side.polity}</option>}
          {(pol.data?.polities ?? []).map((p) => (
            <option key={p.name_zh} value={p.name_zh}>{p.name_zh}</option>
          ))}
        </select>
      </div>
      {pol.data?.resolution && (
        <p className="mt-2 text-[11.5px] text-ink-faint">
          断面 {pol.data.resolution.snapshot_id ?? "无"}
          {pol.data.resolution.mode === "carried_forward" ? `（沿用${formatYear(pol.data.resolution.data_year)}，相差${pol.data.resolution.gap_years}年）` : ""}
          {pol.data.resolution.research_only ? "，仅限研究用途" : ""}
        </p>
      )}
    </fieldset>
  );
}

function Metrics({ r, loading }: { r?: CompareResult; loading: boolean }) {
  if (loading && !r) return <p className="mt-4 text-ink-faint">计算中…</p>;
  if (!r) return null;
  const m = r.metrics;
  if (!m.available) return <p className="mt-4 text-cinnabar">无法计算：{m.reason}（检查所选政权在该年份的数据源中是否存在）</p>;
  return (
    <section className="mt-4 rounded-[6px] border border-rule p-3 text-[12.5px]" data-testid="compare-metrics">
      <h2 className="font-serif-year text-[14px] font-bold">指标</h2>
      <dl className="mt-1 grid grid-cols-[120px_1fr] gap-y-0.5">
        <dt className="text-ink-soft">A 面积</dt><dd>{formatArea(m.area_a_km2)}</dd>
        <dt className="text-ink-soft">B 面积</dt><dd>{formatArea(m.area_b_km2)}</dd>
        <dt className="text-ink-soft">测地面积差（B−A）</dt><dd>{formatArea(m.geodesic_area_difference_km2)}</dd>
        <dt className="text-ink-soft">交集</dt><dd>{formatArea(m.intersection_km2)}</dd>
        <dt className="text-ink-soft">并集</dt><dd>{formatArea(m.union_km2)}</dd>
        <dt className="text-ink-soft">对称差</dt><dd>{formatArea(m.symmetric_difference_km2)}</dd>
        <dt className="text-ink-soft">IoU</dt><dd>{m.iou !== undefined && m.iou !== null ? m.iou.toFixed(3) : "N/A"}</dd>
        <dt className="text-ink-soft">Hausdorff 距离</dt><dd>{m.hausdorff_km} km</dd>
        <dt className="text-ink-soft">平均边界距离</dt><dd>{m.mean_boundary_distance_km} km</dd>
      </dl>
      <p className="mt-2 text-[11.5px] text-ink-faint">{m.method}</p>
      <div className="mt-1 flex gap-1">
        {r.a.resolution.research_only || r.b.resolution.research_only ? <Badge tone="danger">含仅限研究数据</Badge> : null}
      </div>
    </section>
  );
}
