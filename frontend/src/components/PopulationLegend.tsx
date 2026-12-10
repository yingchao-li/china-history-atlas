import { Link } from "react-router-dom";
import { CONFIDENCE_ZH, densityLegend, NA_FILL } from "@/lib/population";
import { formatYear } from "@/lib/years";
import { useAtlas } from "@/stores/atlasStore";
import type { RegionalSnapshot } from "@/types/atlas";

/**
 * Floating card for the "历史人口" map mode: which record is drawn, its density classes and N/A swatch — or,
 * outside every ±10-year window, why nothing regional is drawn and where the nearest record is.
 */
export default function PopulationLegend({ active, offset, nearest }: { active: RegionalSnapshot | null; offset: number | null; nearest: RegionalSnapshot | null }) {
  const setYear = useAtlas((s) => s.setYear);
  return (
    <div className="material floating anim-fade absolute right-14 top-3 z-10 w-[268px] rounded-[12px] px-3 py-2.5 text-[12px]" data-testid="population-legend">
      {active ? (
        <>
          <div className="flex items-baseline gap-1.5">
            <span className="font-semibold">分区{active.count_type === "census" ? "人口" : "户口"}密度</span>
            <span className="text-ink-faint">{active.density_unit_zh}</span>
          </div>
          <div className="mt-0.5 text-ink-soft">
            {formatYear(active.year)} · {active.label_zh}
            {offset ? <span className="text-[#9a5b00]">（与所选年份相差 {Math.abs(offset)} 年）</span> : null}
          </div>
          <ul className="mt-2 grid grid-cols-4 gap-x-1 gap-y-1" aria-label="密度分级">
            {densityLegend("").map((c) => (
              <li key={c.color} className="flex flex-col items-start gap-0.5">
                <span className="h-2.5 w-full rounded-[3px]" style={{ background: c.color }} />
                <span className="text-[10.5px] leading-none text-ink-soft tabular-nums">{c.label.trim()}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center gap-1.5 text-ink-soft">
            <span className="h-2.5 w-5 rounded-[3px]" style={{ background: `repeating-linear-gradient(135deg, #8e8e93 0 1px, ${NA_FILL} 1px 4px)` }} />
            N/A：该政区没有分区记录（不插值）
          </div>
          <p className="mt-1.5 leading-snug text-ink-faint">
            有记载 · 可信度{CONFIDENCE_ZH[active.confidence_level]}。{active.count_type === "census" ? "普查常住人口" : "户籍登记口数，不等于实际人口"}；面积按示意多边形计算。点击政区看出处。
          </p>
        </>
      ) : (
        <>
          <div className="font-semibold">按政权着色（登记口数 ÷ 直接管辖面积）</div>
          <p className="mt-1 leading-snug text-ink-soft">
            该年份前后10年内没有分区户口记录，地图不画分区密度，也不插值；有全国记录（±10年）的政权按密度着色，其余为灰色 N/A。
          </p>
          {nearest && (
            <button className="mt-1.5 font-medium text-azurite hover:underline" onClick={() => setYear(nearest.year)}>
              跳到最近的分区记录：{formatYear(nearest.year)}（{nearest.label_zh}）
            </button>
          )}
        </>
      )}
      <Link to="/population" className="mt-1.5 block font-medium text-azurite hover:underline">
        人口页：历年户口序列与密度变化
      </Link>
    </div>
  );
}
