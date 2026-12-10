import { WATER } from "@/lib/colors";

const L = ({ color, dash, w = 2.5, label }: { color: string; dash?: string; w?: number; label: string }) => (
  <li className="flex items-center gap-2">
    <svg width="26" height="8" aria-hidden>
      <line x1="1" y1="4" x2="25" y2="4" stroke={color} strokeWidth={w} strokeDasharray={dash} strokeLinecap="round" />
    </svg>
    {label}
  </li>
);

export default function MapLegend({ modern }: { modern?: boolean }) {
  return (
    <details className="absolute bottom-8 left-3 z-10 rounded-[6px] border border-rule bg-white/92 px-3 py-2 text-[11.5px] shadow-sm backdrop-blur" open>
      <summary className="cursor-pointer font-serif-year text-[12.5px] font-bold">图例</summary>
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
          <span className="inline-block h-[10px] w-[10px] rotate-45 bg-cinnabar" /> 都城
        </li>
        <li className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-full border-2 border-[#d9822b] bg-[#fff3e6]" /> 黄河决口/改道事件
        </li>
        {modern && <L color="#a0352b" w={2.5} label="南海断续线（Natural Earth 示意）" />}
      </ul>
    </details>
  );
}
