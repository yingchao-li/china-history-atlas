import { ArrowDown, ArrowUp, RotateCcw } from "lucide-react";
import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSources, useYears } from "@/hooks/useAtlasData";
import { CONTROL_STYLES, hashColor } from "@/lib/colors";
import { useT } from "@/lib/i18n";
import { cn, formatArea } from "@/lib/utils";
import { formatYear } from "@/lib/years";
import { LAYER_GROUPS, useAtlas, type LayerId } from "@/stores/atlasStore";
import type { MapPayload, PolitySummary } from "@/types/atlas";

interface Props {
  payload?: MapPayload | null;
  polities?: PolitySummary[];
}

export default function LeftPanel({ payload, polities }: Props) {
  const t = useT();
  const tab = useAtlas((s) => s.leftTab);
  const setTab = useAtlas((s) => s.setLeftTab);
  const open = useAtlas((s) => s.leftOpen);
  return (
    <aside
      className={cn(
        "card flex shrink-0 flex-col overflow-hidden transition-[width,opacity,margin] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
        open ? "w-[300px]" : "pointer-events-none -mr-2 w-0 opacity-0",
      )}
      aria-hidden={!open}
      inert={!open}
      data-testid="left-panel"
    >
      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 w-[300px] flex-1 flex-col">
        <div className="px-2.5 pb-2 pt-2.5">
          <TabsList>
            <TabsTrigger value="periods">{t("periods")}</TabsTrigger>
            <TabsTrigger value="polities">{t("polities")}</TabsTrigger>
            <TabsTrigger value="events">{t("events")}</TabsTrigger>
            <TabsTrigger value="layers">{t("layers")}</TabsTrigger>
            <TabsTrigger value="sources">{t("sources")}</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="periods" className="scroll-thin overflow-auto">
          <PeriodList />
        </TabsContent>
        <TabsContent value="polities" className="scroll-thin overflow-auto">
          <PolityList polities={polities} />
        </TabsContent>
        <TabsContent value="events" className="scroll-thin overflow-auto">
          <EventList payload={payload} />
        </TabsContent>
        <TabsContent value="layers" className="scroll-thin overflow-auto">
          <LayerManager />
        </TabsContent>
        <TabsContent value="sources" className="scroll-thin overflow-auto">
          <SourcePicker payload={payload} />
        </TabsContent>
      </Tabs>
    </aside>
  );
}

function PeriodList() {
  const years = useYears();
  const year = useAtlas((s) => s.year);
  const setYear = useAtlas((s) => s.setYear);
  const lang = useAtlas((s) => s.lang);
  const periods = [...(years.data?.periods ?? [])].sort((a, b) => a.start - b.start || a.lane - b.lane);
  return (
    <ul className="space-y-px px-2 pb-2" data-testid="period-list">
      {periods.map((p) => {
        const active = p.start <= year && year <= p.end;
        return (
          <li key={p.key}>
            <button
              onClick={() => setYear(p.start)}
              data-tint={active}
              className={cn("row-btn flex w-full items-baseline gap-2 px-2.5 py-[5px] text-left", p.lane > 0 && "pl-5")}
              title={p.note_zh}
            >
              <span className={cn("font-serif-year text-[13.5px]", active ? "font-semibold" : "font-medium", p.lane > 0 && !active && "text-[13px] text-ink-soft")}>
                {lang === "zh" ? p.name_zh : p.name_en}
              </span>
              <span className="row-sub ml-auto shrink-0 text-[11.5px] text-ink-faint tabular-nums">
                {formatYear(p.start, lang)}—{formatYear(p.end, lang)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PolityList({ polities }: { polities?: PolitySummary[] }) {
  const selected = useAtlas((s) => s.selectedPolity);
  const select = useAtlas((s) => s.selectPolity);
  const lang = useAtlas((s) => s.lang);
  if (!polities) return <p className="p-4 text-ink-faint">加载中…</p>;
  if (!polities.length) return <p className="p-4 text-ink-soft">该年份当前数据源没有政权疆域数据。可在“数据源”中切换。</p>;
  return (
    <ul className="space-y-px px-2 pb-2" data-testid="polity-list">
      {polities.map((p) => (
        <li key={p.name_zh}>
          <button
            onClick={() => select(p.name_zh === selected ? null : p.name_zh)}
            data-selected={selected === p.name_zh}
            className="row-btn flex w-full items-center gap-2.5 px-2.5 py-[5px] text-left"
          >
            <span className="h-3 w-3 shrink-0 rounded-full shadow-[0_0_0_0.5px_rgba(0,0,0,0.2),inset_0_0_0_1px_rgba(255,255,255,0.35)]" style={{ background: p.color ?? hashColor(p.name_zh) }} />
            <span className={cn("truncate", p.is_main && "font-semibold", p.stale && "text-ink-faint")}>{lang === "en" && p.name_en ? p.name_en : p.name_zh}</span>
            {p.stale && <span className="shrink-0 text-[11px] text-[#9a5b00]" title={p.stale_note_zh ?? undefined}>旧断面</span>}
            <span className="row-sub ml-auto shrink-0 text-[11.5px] text-ink-faint tabular-nums">{formatArea(p.influence_area_km2)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function EventList({ payload }: { payload?: MapPayload | null }) {
  const flyTo = useAtlas((s) => s.requestFlyTo);
  const feats = (payload?.events?.features ?? []) as GeoJSON.Feature<GeoJSON.Point>[];
  if (!feats.length) return <p className="p-4 text-ink-soft">这一年没有收录的事件。用时间轴上的事件刻度或“下一个事件”按钮跳转。</p>;
  return (
    <ul className="space-y-1 px-2 pb-2" data-testid="event-list">
      {feats.map((f) => {
        const p = f.properties as Record<string, unknown>;
        const cites = (p.citations as { work?: string; work_zh?: string; loc?: string }[] | undefined) ?? [];
        return (
          <li key={String(p.id)} className="rounded-[10px] bg-[rgba(120,120,128,0.07)] px-3 py-2">
            <button className="text-left" onClick={() => f.geometry && flyTo(f.geometry.coordinates[0], f.geometry.coordinates[1], 6)}>
              <div className="flex items-center gap-1.5">
                {p.category === "yellow_river" && <Badge tone="azurite">黄河</Badge>}
                <span className="font-medium leading-snug">{String(p.name_zh)}</span>
              </div>
              {p.site_zh ? <div className="text-[12px] text-ink-soft">{String(p.site_zh)}</div> : null}
            </button>
            {cites.length > 0 && (
              <div className="mt-1 text-[11.5px] text-ink-faint">
                出处：{cites.map((c) => [c.work ?? c.work_zh, c.loc].filter(Boolean).join(" ")).join("；")}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function LayerManager() {
  const layers = useAtlas((s) => s.layers);
  const order = useAtlas((s) => s.layerOrder);
  const setLayer = useAtlas((s) => s.setLayer);
  const moveLayer = useAtlas((s) => s.moveLayer);
  const reset = useAtlas((s) => s.resetLayers);
  const lang = useAtlas((s) => s.lang);
  return (
    <div className="space-y-3 px-2.5 pb-4" data-testid="layer-manager">
      {LAYER_GROUPS.map((g) => (
        <section key={g.id}>
          <h3 className="mb-1 px-1.5 text-[12px] font-semibold text-ink-soft">{lang === "zh" ? g.zh : g.en}</h3>
          <div className="divide-y divide-rule-soft rounded-[10px] bg-[rgba(120,120,128,0.07)] px-3">
            {g.layers.map((l) => (
              <LayerRow key={l.id} id={l.id} label={lang === "zh" ? l.zh : l.en} s={layers[l.id]} rank={order.indexOf(l.id)}
                onChange={(patch) => setLayer(l.id, patch)} onMove={(d) => moveLayer(l.id, d)} />
            ))}
          </div>
        </section>
      ))}
      <div className="px-0.5">
        <Button size="sm" variant="tinted" onClick={reset}>
          <RotateCcw size={13} /> 恢复默认图层
        </Button>
      </div>
      <ControlLegend />
    </div>
  );
}

function LayerRow({ id, label, s, rank, onChange, onMove }: {
  id: LayerId; label: string; s: { visible: boolean; opacity: number; width: number; color: string | null; labels: string }; rank: number;
  onChange: (p: Record<string, unknown>) => void; onMove: (d: number) => void;
}) {
  return (
    <div className="flex items-start gap-2.5 py-1.5">
      <Switch className="mt-[2px]" checked={s.visible} onCheckedChange={(v) => onChange({ visible: v })} aria-label={`显示${label}`} data-testid={`layer-toggle-${id}`} />
      <details className="group flex-1">
      <summary className="flex cursor-pointer list-none items-center gap-2 py-0.5">
        <span className={cn("flex-1 transition-colors", !s.visible && "text-ink-faint")}>{label}</span>
        <span className="text-[11px] text-ink-faint group-open:hidden">设置</span>
      </summary>
      <div className="mb-1.5 mt-1 grid grid-cols-[52px_1fr] items-center gap-x-2 gap-y-2 text-[12px] text-ink-soft">
        <span>透明度</span>
        <Slider value={[s.opacity]} min={0} max={1} step={0.05} onValueChange={([v]) => onChange({ opacity: v })} aria-label="透明度" />
        <span>线宽</span>
        <Slider value={[s.width]} min={0.4} max={3} step={0.1} onValueChange={([v]) => onChange({ width: v })} aria-label="线宽" />
        <span>颜色</span>
        <div className="flex items-center gap-2">
          <input type="color" value={s.color ?? "#007aff"} onChange={(e) => onChange({ color: e.target.value })} className="h-5 w-8 cursor-pointer rounded-[5px] border-0 bg-transparent p-0" aria-label="颜色" />
          {s.color && <button className="text-[11.5px] text-azurite hover:underline" onClick={() => onChange({ color: null })}>默认</button>}
        </div>
        <span>标签</span>
        <select value={s.labels} onChange={(e) => onChange({ labels: e.target.value })} className="field h-6 text-[12px]" aria-label="标签密度">
          <option value="off">关闭</option>
          <option value="low">稀疏</option>
          <option value="normal">适中</option>
          <option value="high">密集</option>
        </select>
        <span>叠放</span>
        <div className="flex items-center gap-1">
          <Button size="iconSm" variant="ghost" aria-label="上移" onClick={() => onMove(1)}><ArrowUp size={13} /></Button>
          <Button size="iconSm" variant="ghost" aria-label="下移" onClick={() => onMove(-1)}><ArrowDown size={13} /></Button>
          <span className="text-[11px] text-ink-faint">第 {rank + 1} 层</span>
        </div>
      </div>
      </details>
    </div>
  );
}

function ControlLegend() {
  return (
    <section className="mt-3">
      <h3 className="mb-1 px-1.5 text-[12px] font-semibold text-ink-soft">控制类别</h3>
      <ul className="space-y-1.5 rounded-[10px] bg-[rgba(120,120,128,0.07)] p-3 text-[12px]">
        {Object.entries(CONTROL_STYLES).map(([k, v]) => (
          <li key={k} className="flex items-center gap-2">
            <svg width="26" height="14" aria-hidden>
              <defs>
                <pattern id={`lg-${k}`} width="6" height="6" patternUnits="userSpaceOnUse">
                  {v.pattern === "diag" && <path d="M0,6 L6,0" stroke="#3b4a52" strokeWidth="0.8" />}
                  {v.pattern === "diag-rev" && <path d="M0,0 L6,6" stroke="#3b4a52" strokeWidth="0.8" />}
                  {v.pattern === "dots" && <circle cx="3" cy="3" r="0.9" fill="#3b4a52" />}
                  {v.pattern === "cross" && <path d="M0,0 L6,6 M0,6 L6,0" stroke="#3b4a52" strokeWidth="0.7" />}
                  {v.pattern === "rings" && <circle cx="3" cy="3" r="1.8" stroke="#3b4a52" fill="none" strokeWidth="0.7" />}
                  {v.pattern === "plus" && <path d="M3,1 L3,5 M1,3 L5,3" stroke="#3b4a52" strokeWidth="0.7" />}
                </pattern>
              </defs>
              <rect x="1" y="1" width="24" height="12" fill="#c6952b" fillOpacity={v.fillOpacity} stroke="#3b4a52" strokeDasharray={v.dash?.join(" ")} />
              {v.pattern !== "none" && <rect x="1" y="1" width="24" height="12" fill={`url(#lg-${k})`} />}
            </svg>
            <span>{v.label_zh}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 px-1.5 text-[11.5px] leading-relaxed text-ink-faint">朝贡关系不计入领土。数据源没有说明控制性质时，一律标为“控制性质不明”。</p>
    </section>
  );
}

const MODE_TEXT: Record<string, string> = {
  interval: "该年份落在数据源的分期断面内",
  exact_snapshot: "数据源恰有该年份的断面",
  carried_forward: "沿用较早年份的断面",
  gap_fill: "数据源该年缺断面，沿用前一断面",
  unavailable: "数据源没有该年份的数据",
};

function SourcePicker({ payload }: { payload?: MapPayload | null }) {
  const sources = useSources();
  const source = useAtlas((s) => s.source);
  const setSource = useAtlas((s) => s.setSource);
  const modernView = useAtlas((s) => s.modernView);
  const setModernView = useAtlas((s) => s.setModernView);
  const res = payload?.territories?.resolution;
  const list = useMemo(() => (sources.data?.sources ?? []).filter((s) => s.has_territories), [sources.data]);
  return (
    <div className="space-y-3 px-2.5 pb-4" data-testid="source-picker">
      <fieldset className="rounded-[10px] bg-[rgba(120,120,128,0.07)] px-3 py-2">
        <legend className="-ml-1 px-1 text-[12px] font-semibold text-ink-soft">政权疆域数据源</legend>
        <label className="flex items-center gap-2 py-1">
          <input type="radio" name="src" checked={source === "auto"} onChange={() => setSource("auto")} />
          自动（江山时序 → Toolbay → historical-basemaps）
        </label>
        {list.map((s) => (
          <label key={s.id} className="flex items-start gap-2 py-1">
            <input type="radio" name="src" className="mt-1" checked={source === s.id} onChange={() => setSource(s.id)} />
            <span>
              {s.name}
              <span className="ml-1 inline-flex gap-1 align-middle">
                {s.research_only ? <Badge tone="danger">仅限研究，许可证未知</Badge> : <Badge tone="malachite">{s.licence.split(" ")[0]}</Badge>}
              </span>
              <span className="block text-[11.5px] text-ink-faint">
                {s.territory_range ? `${formatYear(s.territory_range[0])}—${formatYear(s.territory_range[1])}，` : ""}
                {s.territory_snapshots} 个断面
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="rounded-[10px] bg-[rgba(120,120,128,0.07)] px-3 py-2">
        <legend className="-ml-1 px-1 text-[12px] font-semibold text-ink-soft">1949年后的现代疆域示意</legend>
        {(["official", "control", "research"] as const).map((v) => (
          <label key={v} className="flex items-center gap-2 py-0.5">
            <input type="radio" name="mv" checked={modernView === v} onChange={() => setModernView(v)} />
            {v === "official" ? "中国疆域主张（默认）" : v === "control" ? "实际管辖" : "研究模式（主张、管辖、争议分层）"}
          </label>
        ))}
      </fieldset>
      {res && (
        <div className="rounded-[10px] bg-[rgba(120,120,128,0.07)] p-3 text-[12px]" data-testid="resolution-box">
          <div className="mb-1 font-semibold">当前断面</div>
          <dl className="grid grid-cols-[64px_1fr] gap-y-0.5 text-ink-soft">
            <dt>选择年份</dt><dd className="text-ink">{formatYear(res.requested_year)}</dd>
            <dt>数据源</dt><dd className="text-ink">{res.source_id ?? "—"}</dd>
            <dt>断面</dt><dd className="text-ink">{res.snapshot_id ?? "—"}</dd>
            <dt>适用区间</dt><dd className="text-ink">{res.valid_from !== null ? `${formatYear(res.valid_from)}—${formatYear(res.valid_to)}前` : "—"}</dd>
            <dt>数据年份</dt><dd className="text-ink">{res.data_year !== null ? formatYear(res.data_year) : "分期断面（无单一年份）"}</dd>
            <dt>时间精度</dt><dd className="text-ink">{res.temporal_precision ?? "—"}</dd>
            <dt>匹配方式</dt><dd className="text-ink">{MODE_TEXT[res.mode] ?? res.mode}</dd>
          </dl>
          {res.caption_zh && <p className="mt-1 text-ink-soft">{res.caption_zh}</p>}
        </div>
      )}
    </div>
  );
}
