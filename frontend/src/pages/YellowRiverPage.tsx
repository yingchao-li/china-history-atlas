import { useQuery } from "@tanstack/react-query";
import type { Map as MLMap } from "maplibre-gl";
import { AlertTriangle, Play, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import EChart from "@/charts/EChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useMapData, useYellowRiverCourses, useYellowRiverEvents } from "@/hooks/useAtlasData";
import { usePlayback } from "@/hooks/usePlayback";
import { cn } from "@/lib/utils";
import { formatYear, parseYearInput } from "@/lib/years";
import AtlasMap from "@/maps/AtlasMap";
import { syncMaps } from "@/maps/sync";
import { api } from "@/services/api";
import { useAtlas, type LayerId, type LayerSetting } from "@/stores/atlasStore";
import PlaybackControls from "@/timeline/PlaybackControls";
import Timeline from "@/timeline/Timeline";
import type { MapPayload, YellowRiverEvent } from "@/types/atlas";

const VIEW = { center: [116.6, 35.6] as [number, number], zoom: 5.1 };
const PRESETS: [number, number, string][] = [
  [740, 2026, "唐与现代"], [1047, 1049, "北宋1047/1049"], [1127, 1130, "1127/1130"],
  [1854, 1856, "1854/1856"], [1937, 1939, "1937/1939"], [1946, 1948, "1946/1948"],
];
const STATUS: Record<string, [string, "malachite" | "warn" | "danger" | "azurite"]> = {
  schematic_match: ["示意河道与分期相符", "malachite"],
  schematic_mismatch: ["示意河道与分期不符", "warn"],
  modern_proxy: ["以现代河道近似", "azurite"],
  unavailable: ["无河道数据", "danger"],
};

function eventsFC(events: YellowRiverEvent[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: events.map((e) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [e.lon, e.lat] },
      properties: {
        id: e.id, name_zh: e.name_zh, event_year: e.year, site_zh: e.place_zh, description_zh: e.description_zh,
        citations: e.citations, category: "yellow_river", spatial_precision: e.location_precision,
      },
    })),
  };
}

function useRiverLayers(withPolitics: boolean): Record<LayerId, LayerSetting> {
  const base = useAtlas((s) => s.layers);
  return useMemo(() => {
    const out = { ...base } as Record<LayerId, LayerSetting>;
    const on = (id: LayerId, patch: Partial<LayerSetting> = {}) => (out[id] = { ...base[id], visible: true, ...patch });
    const off = (id: LayerId) => (out[id] = { ...base[id], visible: false });
    on("yellow_river");
    on("modern_rivers", { opacity: 0.45 });
    on("rivers_hist");
    on("lakes");
    on("paleo_sea");
    on("events");
    if (withPolitics) on("territories", { opacity: 0.45, labels: "low" });
    else off("territories");
    for (const id of ["walls", "routes", "cities", "regions"] as LayerId[]) off(id);
    on("canals");
    return out;
  }, [base, withPolitics]);
}

export default function YellowRiverPage() {
  const year = useAtlas((s) => s.year);
  const setYear = useAtlas((s) => s.setYear);
  const layerOrder = useAtlas((s) => s.layerOrder);
  const [politics, setPolitics] = useState(true);
  const [compare, setCompare] = useState<[number, number] | null>(null);
  const evQ = useYellowRiverEvents();
  const courses = useYellowRiverCourses();
  const q = useMapData();
  usePlayback(!q.isFetching && q.data?.year === year);
  const layers = useRiverLayers(politics);
  const events = useMemo(() => evQ.data?.events ?? [], [evQ.data]);
  const payload: MapPayload | undefined = useMemo(
    () => (q.data ? { ...q.data, events: eventsFC(events) as MapPayload["events"] } : undefined),
    [q.data, events],
  );
  const yr = q.data?.yellow_river;
  const [tour, setTour] = useState(false);
  useEffect(() => {
    if (!tour) return;
    const ys = events.filter((e) => e.course_change).map((e) => e.year);
    let i = ys.findIndex((y) => y > useAtlas.getState().year);
    if (i < 0) i = 0;
    setYear(ys[i]);
    const id = setInterval(() => {
      i += 1;
      if (i >= ys.length) {
        setTour(false);
        return;
      }
      setYear(ys[i]);
    }, 2200);
    return () => clearInterval(id);
  }, [tour, events, setYear]);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="yellow-river-page">
      <div className="flex min-h-0 flex-1">
        <aside className="scroll-thin w-[330px] shrink-0 overflow-auto border-r border-rule bg-panel">
          <div className="border-b border-rule p-4">
            <h1 className="font-serif-year text-[22px] font-bold">黄河改道</h1>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
              河道几何仅来自已数字化的数据：江山时序的分期示意线（低置信度）与 Natural Earth 现代河道。没有数字化河道的时期只显示事件和文字，不补画河道。
            </p>
          </div>
          <section className="border-b border-rule p-4">
            <h2 className="font-serif-year text-[15px] font-bold">流路分期</h2>
            <ol className="mt-2 space-y-1">
              {(courses.data?.periods ?? []).map((p) => {
                const active = p.valid_from <= year && year < p.valid_to;
                const st = STATUS[p.geometry.status] ?? [p.geometry.status, "warn"];
                return (
                  <li key={p.id}>
                    <button
                      className={cn("w-full rounded-[4px] px-2 py-1.5 text-left hover:bg-rule-soft", active && "bg-azurite-soft")}
                      onClick={() => setYear(Math.max(-770, p.valid_from))}
                    >
                      <div className={cn("text-[13px]", active && "font-semibold")}>{p.name_zh}</div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <Badge tone={st[1]}>{st[0]}</Badge>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
          <section className="p-4">
            <h2 className="font-serif-year text-[15px] font-bold">决口与改道事件</h2>
            <ol className="mt-2 space-y-2" data-testid="yr-events">
              {events.map((e) => (
                <li key={e.id} className={cn("border-l-2 pl-2", e.course_change ? "border-[#1f5fbf]" : "border-rule", e.year === year && "bg-azurite-soft")}>
                  <button className="text-left" onClick={() => setYear(e.year)}>
                    <span className="text-[12px] text-ink-faint">{formatYear(e.year)}{e.era_zh ? `（${e.era_zh}）` : ""}</span>
                    <div className="text-[13px] font-medium">{e.name_zh}</div>
                  </button>
                  <div className="text-[12px] text-ink-soft">{e.place_zh}</div>
                  <div className="text-[11.5px] text-ink-faint">出处：{e.citations.map((c) => c.work).join("；")}</div>
                </li>
              ))}
            </ol>
          </section>
        </aside>
        <main className="relative min-w-0 flex-1">
          {compare ? (
            <CompareMaps a={compare[0]} b={compare[1]} layers={layers} layerOrder={layerOrder} onClose={() => setCompare(null)} />
          ) : (
            <>
              <AtlasMap payload={payload} mode="political" layers={layers} layerOrder={layerOrder} initialView={VIEW} testId="yr-map" />
              <div className="absolute left-3 top-3 z-10 w-[380px] rounded-[6px] border border-rule bg-white/94 p-3 text-[12.5px] shadow-sm" data-testid="yr-status">
                <div className="flex items-baseline gap-2">
                  <span className="font-serif-year text-[20px] font-bold">{formatYear(year)}</span>
                  <span className="text-ink-soft">{yr?.period?.name_zh}</span>
                </div>
                {yr && (
                  <>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Badge tone={(STATUS[yr.geometry_status] ?? ["", "warn"])[1]}>{(STATUS[yr.geometry_status] ?? [yr.geometry_status])[0]}</Badge>
                      <Badge>入海：{yr.period?.mouth_zh}</Badge>
                    </div>
                    {yr.conflicts.map((c, i) => (
                      <p key={i} className="mt-1 flex gap-1 leading-snug text-[#8a5a17]">
                        <AlertTriangle size={13} className="mt-[2px] shrink-0" />
                        {c.message_zh}
                      </p>
                    ))}
                    {yr.mouths.length > 0 && (
                      <p className="mt-1 text-[11.5px] text-ink-faint">蓝色圆点为示意入海口（取示意河道最东端点，推导值）。</p>
                    )}
                  </>
                )}
                <label className="mt-2 flex items-center gap-2">
                  <Switch checked={politics} onCheckedChange={setPolitics} aria-label="叠加政治疆域" />
                  叠加同年政治疆域
                </label>
              </div>
            </>
          )}
        </main>
        <aside className="scroll-thin w-[360px] shrink-0 overflow-auto border-l border-rule bg-panel p-4">
          <h2 className="font-serif-year text-[15px] font-bold">两年对比</h2>
          <div className="mt-2 flex flex-wrap gap-1">
            {PRESETS.map(([a, b, label]) => (
              <Button key={label} size="sm" variant={compare?.[0] === a && compare?.[1] === b ? "active" : "outline"} onClick={() => setCompare([a, b])}>
                {label}
              </Button>
            ))}
          </div>
          <CustomCompare onCompare={(a, b) => setCompare([a, b])} />
          {compare && <CompareMetrics a={compare[0]} b={compare[1]} />}
          <Charts />
        </aside>
      </div>
      <footer className="shrink-0 border-t border-rule bg-panel px-3 pb-2 pt-2">
        <div className="mb-6 flex items-center gap-3">
          <PlaybackControls />
          <Button size="sm" variant={tour ? "active" : "outline"} onClick={() => setTour(!tour)} data-testid="yr-tour">
            {tour ? <Square size={13} /> : <Play size={13} />}
            {tour ? "停止" : "逐个改道事件播放"}
          </Button>
        </div>
        <Timeline />
      </footer>
    </div>
  );
}

function CustomCompare({ onCompare }: { onCompare: (a: number, b: number) => void }) {
  const [a, setA] = useState("1854");
  const [b, setB] = useState("1856");
  const pa = parseYearInput(a);
  const pb = parseYearInput(b);
  return (
    <form className="mt-2 flex items-center gap-1 text-[12.5px]" onSubmit={(e) => { e.preventDefault(); if (pa && pb) onCompare(pa, pb); }}>
      <input value={a} onChange={(e) => setA(e.target.value)} className="h-7 w-[72px] rounded-[4px] border border-rule px-2" aria-label="年份A" />
      <span>与</span>
      <input value={b} onChange={(e) => setB(e.target.value)} className="h-7 w-[72px] rounded-[4px] border border-rule px-2" aria-label="年份B" />
      <Button size="sm" type="submit" disabled={!pa || !pb}>对比</Button>
    </form>
  );
}

function CompareMaps({ a, b, layers, layerOrder, onClose }: { a: number; b: number; layers: Record<LayerId, LayerSetting>; layerOrder: LayerId[]; onClose: () => void }) {
  const qa = useMapData(a);
  const qb = useMapData(b);
  const maps = useRef<(MLMap | null)[]>([null, null]);
  const [n, setN] = useState(0);
  useEffect(() => {
    const [m1, m2] = maps.current;
    if (m1 && m2) return syncMaps(m1, m2);
  }, [n]);
  return (
    <div className="relative grid h-full grid-cols-2 gap-px bg-rule" data-testid="yr-compare">
      {[{ y: a, q: qa }, { y: b, q: qb }].map(({ y, q }, i) => (
        <div key={i} className="relative">
          <AtlasMap
            payload={q.data}
            mode="political"
            layers={{ ...layers, territories: { ...layers.territories, visible: false } }}
            layerOrder={layerOrder}
            initialView={VIEW}
            showControls={i === 1}
            onMapReady={(m) => {
              maps.current[i] = m;
              setN((v) => v + 1);
            }}
            testId={`yr-compare-${i}`}
          />
          <div className="absolute left-3 top-3 rounded-[4px] bg-white/92 px-2 py-1 shadow-sm">
            <span className="font-serif-year text-[18px] font-bold">{formatYear(y)}</span>
            <span className="ml-2 text-[12px] text-ink-soft">{q.data?.yellow_river?.period?.name_zh}</span>
          </div>
        </div>
      ))}
      <Button size="sm" className="absolute bottom-3 left-1/2 -translate-x-1/2" onClick={onClose}>
        返回单图
      </Button>
    </div>
  );
}

function CompareMetrics({ a, b }: { a: number; b: number }) {
  const q = useQuery({ queryKey: ["yr-compare", a, b], queryFn: () => api.yellowRiverCompare(a, b), staleTime: Infinity });
  const d = q.data;
  if (!d) return <p className="mt-3 text-ink-faint">计算中…</p>;
  return (
    <div className="mt-3 rounded-[6px] border border-rule p-3 text-[12.5px]" data-testid="yr-compare-metrics">
      <div className="font-semibold">{formatYear(a)} → {formatYear(b)}</div>
      <div className="text-ink-soft">{d.period_a?.name_zh} → {d.period_b?.name_zh}</div>
      {d.metrics ? (
        <dl className="mt-2 grid grid-cols-[120px_1fr] gap-y-0.5">
          <dt className="text-ink-soft">示意线长度</dt><dd>{d.metrics.length_a_km} → {d.metrics.length_b_km} km</dd>
          <dt className="text-ink-soft">Hausdorff 距离</dt><dd>{d.metrics.hausdorff_km} km</dd>
          <dt className="text-ink-soft">平均偏移</dt><dd>{d.metrics.mean_distance_a_to_b_km} km</dd>
          <dt className="text-ink-soft">{d.metrics.buffer_km} km缓冲重叠</dt><dd>{d.metrics.buffer_overlap_ratio !== null ? `${(d.metrics.buffer_overlap_ratio * 100).toFixed(1)}%` : "N/A"}</dd>
          {d.metrics.mouth_shift_km !== undefined && (<><dt className="text-ink-soft">入海口位移</dt><dd>{d.metrics.mouth_shift_km} km</dd></>)}
        </dl>
      ) : null}
      {d.notes_zh.map((n) => (
        <p key={n} className="mt-1 text-[12px] text-[#8a5a17]">{n}</p>
      ))}
      {d.events_between.length > 0 && (
        <div className="mt-2">
          <div className="text-ink-soft">期间事件</div>
          <ul className="list-disc pl-4">
            {d.events_between.map((e) => <li key={e.id}>{formatYear(e.year)} {e.name_zh}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function Charts() {
  const courses = useYellowRiverCourses();
  const option = useMemo(() => {
    const st = (courses.data?.statistics ?? []).filter((s) => s.rank === 1 && s.mouth).sort((x, y) => (x.valid_from ?? -9999) - (y.valid_from ?? -9999));
    const label = (v: number | null) => (v === null ? "早期" : v < 0 ? `前${-v}` : `${v}`);
    return {
      grid: { left: 42, right: 36, top: 28, bottom: 42 },
      tooltip: { trigger: "axis" },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      xAxis: { type: "category", data: st.map((s) => `${label(s.valid_from)}—${s.valid_to === null ? "今" : label(s.valid_to)}`), axisLabel: { rotate: 30, fontSize: 10 } },
      yAxis: [
        { type: "value", name: "纬度°N", min: 32, max: 40, nameTextStyle: { fontSize: 10 } },
        { type: "value", name: "km", nameTextStyle: { fontSize: 10 }, splitLine: { show: false } },
      ],
      series: [
        { name: "入海口纬度（推导）", type: "line", data: st.map((s) => s.mouth!.lat), symbolSize: 7, lineStyle: { color: "#1f5fbf" }, itemStyle: { color: "#1f5fbf" } },
        { name: "示意线长度", type: "bar", yAxisIndex: 1, data: st.map((s) => s.length_km), itemStyle: { color: "rgba(62,125,107,.45)" }, barWidth: 14 },
      ],
    };
  }, [courses.data]);
  return (
    <section className="mt-5">
      <h2 className="font-serif-year text-[15px] font-bold">入海口迁移与河道长度</h2>
      <EChart option={option} height={240} />
      <p className="text-[11.5px] leading-relaxed text-ink-faint">{courses.data?.statistics_note_zh} 入海口纬度取示意主河道最东端点，是推导值。</p>
    </section>
  );
}
