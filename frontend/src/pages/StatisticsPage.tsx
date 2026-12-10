import { useMemo } from "react";
import EChart from "@/charts/EChart";
import { useAreaSeries, usePolities, usePopulation } from "@/hooks/useAtlasData";
import { formatArea, formatCount } from "@/lib/utils";
import { formatYear } from "@/lib/years";
import { useAtlas } from "@/stores/atlasStore";

const yl = (v: number) => (v === 0 ? "公元" : v < 0 ? `前${-v}` : `${v}`);

export default function StatisticsPage() {
  const year = useAtlas((s) => s.year);
  const setYear = useAtlas((s) => s.setYear);
  const source = useAtlas((s) => s.source);
  const series = useAreaSeries("jiangshan");
  const pop = usePopulation();
  const pol = usePolities(year, source);

  const areaOption = useMemo(() => {
    const s = series.data?.series ?? [];
    const last = s[s.length - 1];
    const step = (f: (x: (typeof s)[number]) => number) => [
      ...s.map((x) => [x.valid_from, f(x) / 1e4]),
      ...(last ? [[last.valid_to, f(last) / 1e4]] : []),
    ];
    return {
      grid: { left: 56, right: 20, top: 34, bottom: 56 },
      tooltip: { trigger: "axis", valueFormatter: (v: number) => `${Number(v).toFixed(1)} 万km²` },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      dataZoom: [{ type: "slider", height: 16, bottom: 8 }, { type: "inside" }],
      xAxis: { type: "value", min: -403, max: 1949, axisLabel: { formatter: yl } },
      yAxis: { type: "value", name: "万km²" },
      series: [
        { name: "含都护府等外围控制", type: "line", step: "end", data: step((x) => x.direct_km2 + x.other_control_km2), showSymbol: false,
          areaStyle: { color: "rgba(184,134,47,.28)" }, lineStyle: { color: "#b8862f", width: 1 } },
        { name: "主体王朝直接管辖（source role=main）", type: "line", step: "end", data: step((x) => x.direct_km2), showSymbol: false,
          areaStyle: { color: "rgba(47,93,138,.35)" }, lineStyle: { color: "#2f5d8a", width: 1 },
          markLine: { symbol: "none", data: [{ xAxis: year }], lineStyle: { color: "#b23a2f" }, label: { formatter: formatYear(year) } } },
      ],
    };
  }, [series.data, year]);

  const popOption = useMemo(() => {
    const recs = pop.data?.records ?? [];
    const kinds: Record<string, string> = { registered: "户籍口数", registered_males: "户籍男口（宋）", census_mainland: "人口普查（大陆）" };
    return {
      grid: { left: 64, right: 20, top: 34, bottom: 40 },
      tooltip: {
        trigger: "item",
        formatter: (p: { data: [number, number, string, string] }) => `${formatYear(p.data[0])} ${p.data[2]}<br/>${formatCount(p.data[1])}<br/><span style="color:#888">${p.data[3]}</span>`,
      },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      xAxis: { type: "value", min: -100, max: 2030, axisLabel: { formatter: yl } },
      yAxis: { type: "log", name: "口数", axisLabel: { formatter: (v: number) => formatCount(v) } },
      series: Object.entries(kinds).map(([k, name], i) => ({
        name, type: "scatter", symbolSize: 9,
        itemStyle: { color: ["#3e7d6b", "#b8862f", "#2f5d8a"][i] },
        data: recs.filter((r) => r.count_type === k).map((r) => [r.year, r.persons, `${r.polity_zh} ${r.era_zh}`, r.source]),
      })),
    };
  }, [pop.data]);

  const polOption = useMemo(() => {
    const ps = (pol.data?.polities ?? []).slice(0, 12).reverse();
    return {
      grid: { left: 110, right: 30, top: 30, bottom: 24 },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v: number) => `${v.toFixed(1)} 万km²` },
      xAxis: { type: "value", name: "万km²" },
      yAxis: { type: "category", data: ps.map((p) => p.name_zh), axisLabel: { fontSize: 11 } },
      series: [
        { name: "广义势力范围", type: "bar", data: ps.map((p) => p.influence_area_km2 / 1e4), itemStyle: { color: "rgba(184,134,47,.55)" } },
        { name: "直接管辖（如数据源有区分）", type: "bar", data: ps.map((p) => (p.direct_area_km2 ?? 0) / 1e4), itemStyle: { color: "#2f5d8a" } },
      ],
    };
  }, [pol.data]);

  const records = pol.data?.polities.filter((p) => p.population) ?? [];
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-auto bg-paper" data-testid="statistics-page">
      <div className="mx-auto grid max-w-[1280px] grid-cols-2 gap-6 p-6">
        <section className="col-span-2 rounded-[6px] border border-rule bg-panel p-4">
          <h2 className="font-serif-year text-[18px] font-bold">历代主体王朝疆域面积</h2>
          <p className="text-[12.5px] text-ink-soft">{series.data?.note_zh} 点击图表跳转年份。面积为 WGS84 椭球测地面积。</p>
          <EChart option={areaOption} height={300} onClick={(p) => Array.isArray(p.value) && setYear(Math.round(Number((p.value as number[])[0])) || 1)} />
        </section>
        <section className="rounded-[6px] border border-rule bg-panel p-4">
          <h2 className="font-serif-year text-[18px] font-bold">{formatYear(year)}各政权面积</h2>
          <p className="text-[12.5px] text-ink-soft">数据断面：{pol.data?.resolution.source_id} {pol.data?.resolution.snapshot_id}</p>
          <EChart option={polOption} height={320} />
        </section>
        <section className="rounded-[6px] border border-rule bg-panel p-4">
          <h2 className="font-serif-year text-[18px] font-bold">户籍与普查人口记录</h2>
          <p className="text-[12.5px] text-ink-soft">{pop.data?.meta.warning_zh}</p>
          <EChart option={popOption} height={300} />
        </section>
        <section className="col-span-2 rounded-[6px] border border-rule bg-panel p-4">
          <h2 className="font-serif-year text-[18px] font-bold">{formatYear(year)}的人口与密度</h2>
          {records.length === 0 ? (
            <p className="mt-1 text-ink-soft">该年份前后25年内没有收录的户籍记录，人口与密度显示为 N/A。</p>
          ) : (
            <table className="mt-2 w-full text-[12.5px]">
              <thead className="text-left text-ink-soft">
                <tr><th className="py-1">政权</th><th>记录年份</th><th>口数</th><th>直接管辖面积</th><th>密度（口/km²）</th><th>出处</th></tr>
              </thead>
              <tbody>
                {records.map((p) => (
                  <tr key={p.name_zh} className="border-t border-rule-soft">
                    <td className="py-1">{p.name_zh}</td>
                    <td>{formatYear(p.population!.year)}（{p.population!.era_zh}）</td>
                    <td>{formatCount(p.population!.persons)}</td>
                    <td>{formatArea(p.direct_area_km2)}</td>
                    <td>{p.population_density_per_km2 ?? "N/A（记录与年份相差超过10年）"}</td>
                    <td className="text-ink-soft">{p.population!.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
