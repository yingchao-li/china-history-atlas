import { WATER } from "@/lib/colors";
import { useAtlas } from "@/stores/atlasStore";
import type { ForeignYear } from "@/types/atlas";

const L = ({ color, dash, w = 2.5, label }: { color: string; dash?: string; w?: number; label: string }) => (
  <li className="flex items-center gap-2">
    <svg width="26" height="8" aria-hidden>
      <line x1="1" y1="4" x2="25" y2="4" stroke={color} strokeWidth={w} strokeDasharray={dash} strokeLinecap="round" />
    </svg>
    {label}
  </li>
);

function Hatch({ color, cross }: { color: string; cross?: boolean }) {
  const id = `lg-fi-${color.slice(1)}${cross ? "x" : ""}`;
  return (
    <svg width="26" height="12" aria-hidden>
      <defs>
        <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M0,0 L5,5" stroke={color} strokeWidth="1" />
          {cross && <path d="M0,5 L5,0" stroke={color} strokeWidth="1" />}
        </pattern>
      </defs>
      <rect x="1" y="1" width="24" height="10" fill={color} fillOpacity="0.1" />
      <rect x="1" y="1" width="24" height="10" fill={`url(#${id})`} />
      <rect x="1" y="1" width="24" height="10" fill="none" stroke={color} strokeWidth="1.6" strokeDasharray="4 2" />
    </svg>
  );
}

function ForeignLegend({ foreign }: { foreign: ForeignYear }) {
  const layers = useAtlas((s) => s.layers);
  const spheres = layers.foreign_spheres.visible && foreign.spherePowers.length > 0;
  const terr = layers.foreign_territories.visible && foreign.hasTerritories;
  const ports = layers.treaty_ports.visible && foreign.hasPorts;
  if (!spheres && !terr && !ports) return null;
  return (
    <li className="mt-1 border-t border-rule-soft pt-1" data-testid="legend-foreign">
      <div className="font-semibold">列强在华</div>
      <ul className="mt-0.5 space-y-1">
        {spheres &&
          foreign.spherePowers.map((p) => (
            <li key={p} className="flex items-center gap-2">
              <Hatch color={foreign.powers[p].color} cross={p === "shared"} />
              {p === "shared" ? "多国共同或相互限制" : `${foreign.powers[p].name_zh}势力范围`}
            </li>
          ))}
        {terr && (
          <>
            <li className="flex items-center gap-2">
              <span className="inline-block h-[11px] w-[11px] rounded-full border-2 border-ink-soft bg-white" /> 租借地（点，无边界数据）
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-block h-[11px] w-[11px] rounded-full border border-white bg-ink-soft shadow-[0_0_0_1px_#4a5a61]" /> 割让地或条约管治地
            </li>
          </>
        )}
        {ports && (
          <li className="flex items-center gap-2">
            <span className="inline-block h-[8px] w-[8px] rounded-full border border-white bg-[#3b4a52] shadow-[0_0_0_1px_#3b4a52]" /> 通商口岸
          </li>
        )}
      </ul>
      {spheres && <p className="mt-1 max-w-[210px] text-[11px] leading-snug text-cinnabar">势力范围不是领土，不计入政权面积；多边形是晚清省界近似。</p>}
    </li>
  );
}

export default function MapLegend({ modern, foreign }: { modern?: boolean; foreign?: ForeignYear | null }) {
  return (
    <details className="scroll-thin material floating group absolute bottom-9 left-3 z-10 max-h-[calc(100%-120px)] overflow-y-auto rounded-[12px] px-3 py-2 text-[11.5px]" open>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[12.5px] font-semibold">
        图例
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="ml-auto text-ink-faint transition-transform duration-200 group-open:rotate-90">
          <path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <ul className="mt-1 space-y-1">
        <L color={WATER.current} w={3} label="黄河历史河道（示意）" />
        <L color={WATER.branch} dash="1 3" label="分流河道" />
        <L color={WATER.abandoned} dash="5 3" w={2} label="黄河故道" />
        <L color={WATER.abandoned} dash="1 3" w={3} label="断流河道（1938—1947）" />
        <L color={WATER.modern} dash="6 3" w={2} label="现代参考河道" />
        <L color="#6a93b8" dash="4 2" w={1.5} label="历史海域边界" />
        <L color="#7a4b2a" dash="2 1" label="长城（示意）" />
        <L color="#2a8a8a" label="运河（示意）" />
        <li className="flex items-center gap-2">
          <span className="inline-block h-[11px] w-[11px] rounded-full border-2 border-white bg-cinnabar shadow-[0_0_0_0.5px_rgba(0,0,0,0.3)]" /> 都城
        </li>
        <li className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-full border-2 border-[#0a84ff] bg-[#e5f1ff]" /> 黄河决口/改道事件
        </li>
        {foreign && <ForeignLegend foreign={foreign} />}
        {modern && <L color="#a0352b" w={2.5} label="南海断续线（Natural Earth 示意）" />}
      </ul>
    </details>
  );
}
