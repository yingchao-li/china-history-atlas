import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import EChart from "@/charts/EChart";
import DensityMap from "@/components/population/DensityMap";
import { SegThumb } from "@/components/ui/segmented";
import { usePopulation, usePopulationRegional } from "@/hooks/useAtlasData";
import { changeLegend, CONFIDENCE_ZH, densityLegend, formatDensity, formatPersons, NA_FILL } from "@/lib/population";
import { fitAlbers, pathOf } from "@/lib/projection";
import { formatCount } from "@/lib/utils";
import { formatYear } from "@/lib/years";
import { useAtlas } from "@/stores/atlasStore";
import type { RegionalSnapshot } from "@/types/atlas";

const yl = (v: number) => (v === 0 ? "公元" : v < 0 ? `前${-v}` : `${v}`);
// categorical slots 1–3 of the validated reference palette (all-pairs safe for three series)
const KINDS: Record<string, { name: string; color: string }> = {
  registered: { name: "户籍登记口数", color: "#257de0" },
  registered_males: { name: "户籍男口（宋）", color: "#f47230" },
  census_mainland: { name: "人口普查（大陆）", color: "#00b894" },
};
const MAP_W = 300;
const MAP_H = 240;

function Swatches({ items, na = true }: { items: { color: string; label: string }[]; na?: boolean }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-soft" aria-label="图例">
      {items.map((c) => (
        <li key={c.color} className="flex items-center gap-1.5 tabular-nums">
          <span className="h-2.5 w-4 rounded-[3px]" style={{ background: c.color }} />
          {c.label}
        </li>
      ))}
      {na && (
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-[3px]" style={{ background: `repeating-linear-gradient(135deg, #8e8e93 0 1px, ${NA_FILL} 1px 4px)` }} />
          N/A 无记录
        </li>
      )}
    </ul>
  );
}

export default function PopulationPage() {
  const nav = useNavigate();
  const setYear = useAtlas((s) => s.setYear);
  const setMapMode = useAtlas((s) => s.setMapMode);
  const national = usePopulation();
  const regional = usePopulationRegional();
  const snaps = regional.data?.snapshots ?? [];
  const comps = regional.data?.comparisons ?? [];
  const [cmpIdx, setCmpIdx] = useState(0);
  const [tableId, setTableId] = useState<string | null>(null);
  const cmp = comps[cmpIdx] ?? null;
  const modernBase = snaps.find((s) => s.geometry.kind === "modern_provinces") ?? null;

  // one projection for every map on the page: maps of different eras line up
  const fit = useMemo(
    () => fitAlbers(snaps.flatMap((s) => s.regions.features.map((f) => f.geometry)), MAP_W, MAP_H, 4, 17.5),
    [snaps],
  );

  const openOnMap = (s: RegionalSnapshot) => {
    setYear(s.year);
    setMapMode("population");
    nav("/");
  };

  const seriesOption = useMemo(() => {
    const recs = national.data?.records ?? [];
    return {
      grid: { left: 64, right: 20, top: 34, bottom: 40 },
      tooltip: {
        trigger: "item",
        formatter: (p: { data: [number, number, string, string, string, string] }) =>
          `<b>${formatYear(p.data[0])} ${p.data[2]}</b><br/>${formatCount(p.data[1])}口<br/>` +
          `<span style="color:#55555a">${p.data[3]}</span><br/><span style="color:#55555a">有记载 · 可信度${p.data[4]}</span>`,
      },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      xAxis: { type: "value", min: -100, max: 2030, axisLabel: { formatter: yl }, splitLine: { lineStyle: { color: "rgba(60,60,67,0.08)" } } },
      yAxis: { type: "log", name: "口 / 人（对数）", axisLabel: { formatter: (v: number) => formatCount(v) }, splitLine: { lineStyle: { color: "rgba(60,60,67,0.08)" } } },
      series: Object.entries(KINDS).map(([k, v]) => ({
        name: v.name, type: "scatter", symbolSize: 9,
        itemStyle: { color: v.color, borderColor: "#fff", borderWidth: 1.5 },
        data: recs.filter((r) => r.count_type === k).map((r) => [r.year, r.persons, `${r.polity_zh} ${r.era_zh}`, r.citation ?? r.source, CONFIDENCE_ZH[r.confidence_level ?? ""] ?? "—", r.polity_key]),
      })),
    };
  }, [national.data]);

  const table = snaps.find((s) => s.id === tableId) ?? snaps[0];

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-auto" data-testid="population-page">
      <div className="mx-auto max-w-[1280px] space-y-4 px-4 pb-8 pt-2">
        <header className="px-1">
          <h1 className="font-serif-year text-[24px] font-semibold tracking-[-0.02em]">历史人口与人口密度</h1>
          <p className="mt-1 max-w-[78ch] text-[13px] leading-relaxed text-ink-soft">{regional.data?.meta.warning_zh}</p>
        </header>

        <section className="card p-4">
          <h2 className="text-[16px] font-semibold">全国户口与普查人口</h2>
          <p className="mt-0.5 max-w-[80ch] text-[12.5px] text-ink-soft">
            每个点都是史籍或公报里的一个全国总数，点与点之间不连线——中间年份没有记录，不插值。宋代多只计男口，不能与其他朝代直接比较。点击一个点跳到该年份。
          </p>
          <EChart option={seriesOption} height={300} onClick={(p) => setYear((p.data as [number])[0])} />
        </section>

        <section className="card p-4" data-testid="density-multiples">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[16px] font-semibold">分区户口密度：四个有分区记录的年份</h2>
            <Swatches items={densityLegend("口或人/km²")} />
          </div>
          <p className="mt-0.5 max-w-[86ch] text-[12.5px] text-ink-soft">
            同一色阶、同一投影（阿尔伯斯等积）。古代为户籍登记口数，现代为普查常住人口；两者口径不同，颜色深浅只能在各自口径内比较。圆点是按政区加权的人口重心。
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {snaps.map((s) => (
              <figure key={s.id} className="rounded-[12px] bg-[rgba(120,120,128,0.06)] p-2.5" data-testid={`density-${s.id}`}>
                <figcaption className="flex items-baseline gap-1.5 px-0.5">
                  <span className="text-[15px] font-semibold tabular-nums">{formatYear(s.year)}</span>
                  <span className="truncate text-[12px] text-ink-soft">{s.label_zh}</span>
                </figcaption>
                <DensityMap snapshot={s} fit={fit} base={s.geometry.kind === "jiangshan_admin" ? modernBase : null} />
                <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 px-0.5 text-[11.5px] text-ink-soft">
                  <dt>{s.count_type === "census" ? "全国人口" : "登记口数"}</dt>
                  <dd className="text-ink tabular-nums">{formatPersons(s.national_total.persons)}</dd>
                  <dt>密度范围</dt>
                  <dd className="text-ink tabular-nums">{s.density_range ? `${formatDensity(s.density_range[0])}–${formatDensity(s.density_range[1])} ${s.density_unit_zh}` : "N/A"}</dd>
                  <dt>可信度</dt>
                  <dd className="text-ink">{CONFIDENCE_ZH[s.confidence_level]}（有记载）</dd>
                </dl>
                <button className="mt-1.5 px-0.5 text-[12px] font-medium text-azurite hover:underline" onClick={() => openOnMap(s)}>
                  在地图上查看 {formatYear(s.year)}
                </button>
              </figure>
            ))}
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <section className="card p-4" data-testid="density-change">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold">同一组政区的人口变化</h2>
              <div className="seg" role="tablist" aria-label="比较">
                <SegThumb />
                {comps.map((c, i) => (
                  <button key={c.from} role="tab" aria-selected={i === cmpIdx} data-seg-active={i === cmpIdx} className="seg-item" onClick={() => setCmpIdx(i)}>
                    {formatYear(c.years[0])} → {formatYear(c.years[1])}
                  </button>
                ))}
              </div>
            </div>
            {cmp && (
              <>
                <p className="mt-1 text-[12.5px] text-ink-soft">{cmp.basis_zh} 只比较两期都有记录的政区。</p>
                <div className="mt-2 grid gap-3 md:grid-cols-[1fr_1fr]">
                  <div>
                    <DensityMap snapshot={snaps.find((s) => s.id === cmp.to)!} fit={fit} change={cmp} base={modernBase} />
                    <div className="mt-1.5">
                      <Swatches items={changeLegend()} />
                    </div>
                  </div>
                  <div className="scroll-thin max-h-[330px] overflow-auto">
                    <table className="w-full text-[12px] tabular-nums" data-testid="change-table">
                      <thead className="sticky top-0 bg-white text-left text-ink-soft">
                        <tr>
                          <th className="py-1 font-medium">政区</th>
                          <th className="font-medium">{formatYear(cmp.years[0])}</th>
                          <th className="font-medium">{formatYear(cmp.years[1])}</th>
                          <th className="text-right font-medium">变化</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...cmp.rows].sort((a, b) => b.change_pct - a.change_pct).map((r) => (
                          <tr key={r.region} className="border-t border-rule-soft">
                            <td className="py-[3px]">{r.region}</td>
                            <td>{formatPersons(r.from_persons)}</td>
                            <td>{formatPersons(r.to_persons)}</td>
                            <td className={`text-right font-medium ${r.change_pct < 0 ? "text-[#0058b9]" : "text-[#b3261e]"}`}>
                              {r.change_pct > 0 ? "+" : ""}{r.change_pct.toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                {cmp.from.startsWith("ming") && (
                  <p className="mt-2 text-[12px] leading-relaxed text-[#9a5b00]">
                    明代中后期黄册多沿用旧额，浙江、福建等地登记口数大减、北方诸司大增，反映的是登记制度的变化，不能直接读作人口迁移。
                  </p>
                )}
              </>
            )}
          </section>

          <section className="card p-4" data-testid="centre-track">
            <h2 className="text-[16px] font-semibold">人口重心</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-soft">{regional.data?.meta.centre_rule}</p>
            <CentreTrack snaps={snaps} fit={fit} base={modernBase} />
            <ul className="mt-1 grid grid-cols-2 gap-x-3 text-[12px] tabular-nums text-ink-soft">
              {regional.data?.centre_track.map((c) => (
                <li key={c.snapshot_id}>
                  <span className="font-medium text-ink">{formatYear(c.year)}</span> {c.lon.toFixed(2)}°E {c.lat.toFixed(2)}°N
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="card p-4" data-testid="regional-table">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold">分区记录与出处</h2>
            <div className="seg" role="tablist" aria-label="记录">
              <SegThumb />
              {snaps.map((s) => (
                <button key={s.id} role="tab" aria-selected={table?.id === s.id} data-seg-active={table?.id === s.id} className="seg-item" onClick={() => setTableId(s.id)}>
                  {formatYear(s.year)}
                </button>
              ))}
            </div>
          </div>
          {table && (
            <div className="mt-2 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
              <div className="scroll-thin max-h-[420px] overflow-auto">
                <table className="w-full text-[12px] tabular-nums">
                  <thead className="sticky top-0 bg-white text-left text-ink-soft">
                    <tr>
                      <th className="py-1 font-medium">政区</th>
                      <th className="font-medium">户</th>
                      <th className="font-medium">{table.persons_unit_zh}</th>
                      <th className="font-medium">面积 km²</th>
                      <th className="font-medium">密度</th>
                      <th className="text-right font-medium">占全国</th>
                    </tr>
                  </thead>
                  <tbody>
                    {table.regions.features.map(({ properties: p }) => (
                      <tr key={p.region} className="border-t border-rule-soft align-top">
                        <td className="py-[3px]">
                          {p.region}
                          {p.name_in_source && p.name_in_source !== p.region && <div className="text-[11px] text-ink-faint">{p.name_in_source}</div>}
                        </td>
                        <td>{p.households?.toLocaleString("zh-CN") ?? (p.status === "recorded" ? "—" : "N/A")}</td>
                        <td>{p.persons?.toLocaleString("zh-CN") ?? "N/A"}</td>
                        <td>{Math.round(p.area_km2).toLocaleString("zh-CN")}</td>
                        <td>{formatDensity(p.density)}</td>
                        <td className="text-right">{p.share !== undefined ? `${(p.share * 100).toFixed(1)}%` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="space-y-2 text-[12px] leading-relaxed">
                <dl className="grid grid-cols-[64px_1fr] gap-y-1 text-ink-soft">
                  <dt>全国总数</dt>
                  <dd className="text-ink">{table.national_total.persons.toLocaleString("zh-CN")} {table.persons_unit_zh}{table.national_total.note_zh ? `。${table.national_total.note_zh}` : ""}</dd>
                  <dt>时间精度</dt><dd className="text-ink">{table.temporal_precision}</dd>
                  <dt>空间精度</dt><dd className="text-ink">{table.spatial_precision}</dd>
                  <dt>数据标注</dt><dd className="text-ink">有记载（{table.data_label}），可信度{CONFIDENCE_ZH[table.confidence_level]}</dd>
                  <dt>整理方法</dt><dd className="text-ink">{table.reconstruction_method}</dd>
                  <dt>显示范围</dt><dd className="text-ink">地图上 {formatYear(table.display_window[0])}—{formatYear(table.display_window[1])} 显示此记录</dd>
                </dl>
                {table.notes_zh && <p className="text-[#9a5b00]">{table.notes_zh}</p>}
                <div>
                  <div className="font-medium">出处</div>
                  <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-ink-soft">
                    {table.source_ids.map((id) => {
                      const src = regional.data?.sources[id];
                      return src ? (
                        <li key={id}>
                          <a href={src.url} target="_blank" rel="noreferrer" className="text-azurite hover:underline">{src.title}</a>
                          <span className="block text-[11.5px]">{src.citation}（{src.license}）</span>
                        </li>
                      ) : null;
                    })}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </section>

        <p className="px-1 text-[12px] leading-relaxed text-ink-faint">
          目前只有四个年份有可核对的分区记录。西汉元始二年、东汉永和五年、唐天宝元年、北宋元丰年间、清嘉庆二十五年的分区户口需要逐郡（州、府）核对原书后再加入，见 DATA_LIMITATIONS.md。
        </p>
      </div>
    </div>
  );
}

function CentreTrack({ snaps, fit, base }: { snaps: RegionalSnapshot[]; fit: ReturnType<typeof fitAlbers>; base: RegionalSnapshot | null }) {
  const pts = snaps.filter((s) => s.centre).map((s) => ({ s, xy: fit.project(s.centre!.lon, s.centre!.lat) }));
  // zoom onto the centres: they all fall in central China
  const xs = pts.map((p) => p.xy[0]);
  const ys = pts.map((p) => p.xy[1]);
  const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : fit.width / 2;
  const cy = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : fit.height / 2;
  const w = 64;
  const h = 46;
  const basePaths = base ? base.regions.features.map((f) => ({ name: f.properties.region, d: pathOf(f.geometry, fit.project) })) : [];
  return (
    <svg viewBox={`${cx - w / 2} ${cy - h / 2} ${w} ${h}`} className="mt-2 block h-auto w-full rounded-[10px] bg-[#b7d7f0]" role="img" aria-label="人口重心迁移">
      {basePaths.map((b) => (
        <path key={b.name} d={b.d} fill="#f4f2ed" stroke="#d4d2cc" strokeWidth={0.12} />
      ))}
      <polyline points={pts.map((p) => p.xy.join(",")).join(" ")} fill="none" stroke="#1d1d1f" strokeWidth={0.25} strokeDasharray="0.8 0.6" />
      {pts.map(({ s, xy }, i) => {
        // registers are labelled to the right, censuses to the left; alternate above/below so close points stay legible
        const left = s.count_type === "census";
        const dy = i % 2 ? 2.6 : -1.4;
        return (
          <g key={s.id}>
            <circle cx={xy[0]} cy={xy[1]} r={0.9} fill={s.count_type === "census" ? "#00b894" : "#257de0"} stroke="#fff" strokeWidth={0.3} />
            <text x={xy[0] + (left ? -1.4 : 1.4)} y={xy[1] + dy} fontSize={2.2} fill="#1d1d1f" fontWeight={600} textAnchor={left ? "end" : "start"}
              stroke="#ffffff" strokeWidth={0.5} paintOrder="stroke">
              {s.year}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
