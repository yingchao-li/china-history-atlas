import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, X } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import EChart from "@/charts/EChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CONTROL_STYLES } from "@/lib/colors";
import { useT } from "@/lib/i18n";
import { cn, formatArea, formatCount } from "@/lib/utils";
import { formatYear } from "@/lib/years";
import { api } from "@/services/api";
import { useAtlas } from "@/stores/atlasStore";
import type { ControlType, MapPayload, PolitySummary } from "@/types/atlas";

const CONF = { high: ["高", "malachite"], medium: ["中", "warn"], low: ["低", "danger"], unknown: ["未知", "neutral"] } as const;

export default function RightPanel({ payload, polities }: { payload?: MapPayload | null; polities?: PolitySummary[] }) {
  const t = useT();
  const selected = useAtlas((s) => s.selectedPolity);
  const select = useAtlas((s) => s.selectPolity);
  const year = useAtlas((s) => s.year);
  const open = useAtlas((s) => s.rightOpen);
  const polity = polities?.find((p) => p.name_zh === selected) ?? null;
  return (
    <aside
      className={cn(
        "card scroll-thin shrink-0 overflow-y-auto overflow-x-hidden transition-[width,opacity,margin] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
        open ? "w-[330px]" : "pointer-events-none -ml-2 w-0 opacity-0",
      )}
      aria-hidden={!open}
      inert={!open}
      data-testid="right-panel"
    >
      <div className="flex w-[330px] flex-col">
        {polity ? (
          <PolityDetail p={polity} onClose={() => select(null)} />
        ) : payload?.modern?.available ? (
          <ModernInfo payload={payload} />
        ) : (
          <div className="border-b border-rule-soft p-4 text-ink-soft">{selected ? `${selected} 在${formatYear(year)}的当前数据源中不存在。` : t("selectPolity")}</div>
        )}
        <PhysicalInfo payload={payload} />
      </div>
    </aside>
  );
}

function Row({ k, v, title }: { k: string; v: React.ReactNode; title?: string }) {
  return (
    <>
      <dt className="text-ink-soft" title={title}>{k}</dt>
      <dd className="text-ink">{v}</dd>
    </>
  );
}

function PolityDetail({ p, onClose }: { p: PolitySummary; onClose: () => void }) {
  const source = p.source_id ?? "jiangshan";
  const hist = useQuery({ queryKey: ["polity-history", p.name_zh, source], queryFn: () => api.polityHistory(p.name_zh, source), staleTime: Infinity });
  const conf = CONF[(p.confidence_level as keyof typeof CONF) ?? "unknown"] ?? CONF.unknown;
  const option = useMemo(() => {
    const s = hist.data?.series ?? [];
    const pts = s.flatMap((x) => [[x.valid_from, x.influence_km2 / 1e4], [x.valid_to, x.influence_km2 / 1e4]]);
    const dpts = s.flatMap((x) => [[x.valid_from, (x.direct_km2 ?? 0) / 1e4], [x.valid_to, (x.direct_km2 ?? 0) / 1e4]]);
    return {
      grid: { left: 44, right: 10, top: 22, bottom: 24 },
      tooltip: { trigger: "axis", valueFormatter: (v: number) => `${v.toFixed(1)} 万km²` },
      legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 6, textStyle: { fontSize: 11 } },
      xAxis: { type: "value", min: "dataMin", max: "dataMax", axisLabel: { formatter: (v: number) => (v < 0 ? `前${-v}` : `${v}`) } },
      yAxis: { type: "value", name: "万km²", nameTextStyle: { fontSize: 10 } },
      series: [
        { name: "广义势力", type: "line", data: pts, showSymbol: false, lineStyle: { color: "#ff9500" }, areaStyle: { color: "rgba(255,149,0,.14)" } },
        { name: "直接管辖", type: "line", data: dpts, showSymbol: false, lineStyle: { color: "#007aff" } },
      ],
    };
  }, [hist.data]);
  return (
    <section className="border-b border-rule-soft p-4" data-testid="polity-detail">
      <div className="flex items-start gap-2">
        <div>
          <h2 className="font-serif-year text-[22px] font-semibold leading-tight tracking-[-0.02em]">{p.name_zh}</h2>
          {p.name_en && <div className="text-[12px] text-ink-faint">{p.name_en}</div>}
        </div>
        <Button size="iconSm" variant="tinted" className="ml-auto rounded-full" aria-label="关闭" onClick={onClose}>
          <X size={14} strokeWidth={2} />
        </Button>
      </div>
      {(p.stale || p.label_note_zh) && (
        <div className="mt-2 space-y-1 rounded-[10px] bg-[rgba(255,149,0,0.1)] px-3 py-2 text-[12px] text-[#8a5200]" data-testid="polity-label-note">
          {p.stale && p.stale_note_zh && <p>{p.stale_note_zh}。图形沿用旧断面，以灰色斜线标出。</p>}
          {p.label_note_zh && (
            <p>
              {p.label_corrected_from ? <>已更正上游标注 “{p.label_corrected_from}”：</> : null}
              {p.label_note_zh}
            </p>
          )}
        </div>
      )}
      <dl className="mt-3 grid grid-cols-[88px_1fr] gap-x-2 gap-y-1 text-[12.5px]">
        <Row k="存续时间" v={p.existence ? `${formatYear(p.existence.start)}—${formatYear(p.existence.end)}` : "N/A（年表未收录）"} />
        <Row k="当前统治者" v={p.rulers.length ? p.rulers.map((r) => `${r.ruler_zh}${r.role_zh ? `（${r.role_zh}）` : ""}`).join("、") : "N/A"} />
        <Row k="都城" v={p.capitals.length ? p.capitals.map((c) => `${c.name_zh}${c.modern_name_zh && c.modern_name_zh !== c.name_zh ? `（今${c.modern_name_zh}）` : ""}`).join("、") : "N/A"} />
        <Row k="疆域面积" v={formatArea(p.influence_area_km2)} title="所有非朝贡控制类别的并集测地面积" />
        <Row k="直接管辖" v={formatArea(p.direct_area_km2)} />
        <Row k="人口记录" v={p.population ? `${formatCount(p.population.persons)}口（${p.population.era_zh}，${formatYear(p.population.year)}）` : "N/A"} />
        <Row k="人口密度" v={p.population_density_per_km2 !== null ? `${p.population_density_per_km2} 口/km²` : "N/A"} />
        <Row k="数据置信度" v={<Badge tone={conf[1]}>{conf[0]}</Badge>} />
        <Row k="数据来源" v={source} />
      </dl>
      {p.population && (
        <p className="mt-1 text-[11.5px] text-ink-faint">
          {p.population.count_type === "registered_males" ? "宋代户籍多只计男口。" : ""}户籍登记数，非实际人口。出处：{p.population.source}
        </p>
      )}
      {p.rulers.length > 0 && <p className="mt-1 text-[11.5px] text-ink-faint">统治者信息来自 Toolbay（仅限研究用途）。</p>}
      {p.area_note_zh && <p className="mt-1 text-[11.5px] text-ink-faint">{p.area_note_zh}</p>}
      <h3 className="mt-4 text-[12px] font-semibold text-ink-soft">按控制类别</h3>
      <ul className="mt-1.5 space-y-1 rounded-[10px] bg-[rgba(120,120,128,0.07)] px-3 py-2 text-[12.5px]">
        {Object.entries(p.area_by_control_km2).map(([k, v]) => (
          <li key={k} className="flex">
            <span>{CONTROL_STYLES[k as ControlType]?.label_zh ?? k}</span>
            <span className="ml-auto tabular-nums text-ink-soft">{formatArea(v)}</span>
          </li>
        ))}
      </ul>
      {p.units.length > 0 && <p className="mt-2 text-[12px] text-ink-soft">包括：{p.units.join("、")}</p>}
      <h3 className="mt-4 text-[12px] font-semibold text-ink-soft">疆域面积变化（{source}）</h3>
      {hist.data?.series.length ? <EChart option={option} height={170} /> : <p className="text-ink-faint">无</p>}
    </section>
  );
}

function ModernInfo({ payload }: { payload: MapPayload }) {
  const m = payload.modern!;
  return (
    <section className="border-b border-rule-soft p-4" data-testid="modern-info">
      <h2 className="font-serif-year text-[17px] font-semibold tracking-[-0.01em]">现代疆域示意图（{m.view === "official" ? "中国疆域主张" : m.view === "control" ? "实际管辖" : "研究模式"}）</h2>
      <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">{m.notice_zh}</p>
      {m.timeline_notes_zh?.map((n) => (
        <p key={n} className="mt-1 text-[12.5px]">
          {n}
        </p>
      ))}
      <p className="mt-2 text-[12px] text-ink-faint">南海诸岛附图：地图右下角。</p>
    </section>
  );
}

function PhysicalInfo({ payload }: { payload?: MapPayload | null }) {
  const yr = payload?.yellow_river;
  const year = useAtlas((s) => s.year);
  return (
    <section className="p-4" data-testid="physical-info">
      <h3 className="font-serif-year text-[15px] font-semibold">黄河</h3>
      {yr?.period ? (
        <>
          <p className="mt-1 text-[13px] font-medium">{yr.period.name_zh}</p>
          <p className="text-[12.5px] text-ink-soft">入海：{yr.period.mouth_zh}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge tone={yr.geometry_status === "schematic_match" ? "malachite" : yr.geometry_status === "unavailable" ? "danger" : "warn"}>
              {{ schematic_match: "示意河道与分期相符", schematic_mismatch: "示意河道与分期不符", modern_proxy: "以现代河道近似", unavailable: "无河道数据" }[yr.geometry_status] ?? yr.geometry_status}
            </Badge>
            <Badge>置信度：低</Badge>
          </div>
          {yr.conflicts.length > 0 && (
            <ul className="mt-2 space-y-1">
              {yr.conflicts.map((c, i) => (
                <li key={i} className="flex gap-1.5 text-[12px] leading-snug text-[#9a5b00]">
                  <AlertTriangle size={13} className="mt-[2px] shrink-0" />
                  {c.message_zh}
                </li>
              ))}
            </ul>
          )}
          {yr.period.dispute_zh && <p className="mt-1 text-[12px] text-ink-soft">学术争议：{yr.period.dispute_zh}</p>}
          <Link to="/yellow-river" className="mt-2 inline-block text-[12.5px] font-medium text-azurite hover:underline">
            在黄河专题中查看{formatYear(year)}
          </Link>
        </>
      ) : (
        <p className="text-ink-faint">—</p>
      )}
      <h3 className="mt-4 font-serif-year text-[15px] font-semibold">其他自然地理</h3>
      <ul className="mt-1 space-y-1 text-[12.5px] text-ink-soft">
        <li>历史湖泊：{payload?.lakes?.features.length ? (payload.lakes.features as GeoJSON.Feature[]).map((f) => String((f.properties as Record<string, unknown>).name_zh)).join("、") : "无示意数据"}</li>
        {payload?.lakes?.vanished_zh?.length ? <li>已消失：{payload.lakes.vanished_zh.join("、")}</li> : null}
        <li>历史海域：{payload?.coastlines?.features.length ? `${payload.coastlines.features.length} 处示意区域（其余岸段以现代海岸线为参考）` : "无历史海岸线数据，以现代海岸线为参考"}</li>
        <li>长城：{(payload?.walls?.features as GeoJSON.Feature[] | undefined)?.map((f) => String((f.properties as Record<string, unknown>).name_zh)).join("、") || "无"}</li>
        <li>运河：{(payload?.canals?.features as GeoJSON.Feature[] | undefined)?.map((f) => String((f.properties as Record<string, unknown>).name_zh)).join("、") || "无"}</li>
      </ul>
      <p className="mt-3 text-[11.5px] leading-relaxed text-ink-faint">
        浅灰蓝虚线为现代河流，仅作参考，不代表该年份的河道。
      </p>
    </section>
  );
}
