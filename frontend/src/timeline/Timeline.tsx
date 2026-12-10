import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PERIOD_PIGMENTS } from "@/lib/colors";
import { addYears, formatYear, fromAstro, MAX_YEAR, MIN_YEAR, toAstro } from "@/lib/years";
import { useCoverage, useEventTimeline, useYears } from "@/hooks/useAtlasData";
import { createScrubber } from "@/lib/scrub";
import { useAtlas } from "@/stores/atlasStore";
import type { Period } from "@/types/atlas";

const LANE_H = 15;
const AXIS_H = 18;
const SOURCE_COLORS: Record<string, string> = { jiangshan: "#34c759", hb: "#007aff", toolbay: "#ff9500" };
const SOURCE_LABEL: Record<string, string> = { jiangshan: "江山时序", hb: "HB 底图", toolbay: "Toolbay" };

interface Props {
  /** periods of the selected polity to highlight */
  highlight?: { start: number; end: number; label: string } | null;
  height?: number;
}

export default function Timeline({ highlight }: Props) {
  const committed = useAtlas((s) => s.year);
  const scrub = useAtlas((s) => s.scrubYear);
  const year = scrub ?? committed;
  const source = useAtlas((s) => s.source);
  const years = useYears();
  const coverage = useCoverage();
  const events = useEventTimeline();
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(1000);
  const [range, setRange] = useState<[number, number]>([MIN_YEAR, MAX_YEAR]);
  const scrubber = useMemo(
    () => createScrubber({ onPreview: (y) => useAtlas.getState().setScrubYear(y), onCommit: (y) => useAtlas.getState().setYear(y) }),
    [],
  );
  useEffect(() => () => scrubber.cancel(), [scrubber]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const PAD = 72;
  const a0 = toAstro(range[0]);
  const a1 = toAstro(range[1]);
  const x = useCallback((y: number) => PAD + ((toAstro(Math.max(MIN_YEAR, Math.min(MAX_YEAR, y))) - a0) / (a1 - a0)) * (width - PAD - 8), [a0, a1, width]);
  const yearAt = useCallback(
    (px: number) => {
      const f = (px - PAD) / (width - PAD - 8);
      const a = Math.round(a0 + Math.max(0, Math.min(1, f)) * (a1 - a0));
      const y = fromAstro(a);
      return y === 0 ? 1 : y;
    },
    [a0, a1, width],
  );

  const periods = years.data?.periods ?? [];
  const lanes = Math.max(1, ...periods.map((p) => p.lane + 1));
  const srcRows = Object.keys(coverage.data?.sources ?? {}).sort((a, b) => ["jiangshan", "toolbay", "hb"].indexOf(a) - ["jiangshan", "toolbay", "hb"].indexOf(b));
  const lanesTop = AXIS_H;
  const eventsTop = lanesTop + lanes * LANE_H + 4;
  const coverTop = eventsTop + 20;
  const ROW = 11;
  const height = coverTop + srcRows.length * ROW + 4;

  const ticks = useMemo(() => {
    // round historical years (…, 前200, 前100, 1, 100, 200, …); year 0 does not exist, so 1 CE stands in
    const span = a1 - a0;
    const step = span > 2000 ? 200 : span > 1000 ? 100 : span > 400 ? 50 : span > 150 ? 20 : span > 60 ? 10 : 5;
    const out: number[] = [];
    for (let h = Math.ceil(range[0] / step) * step; h <= range[1]; h += step) out.push(h === 0 ? 1 : h);
    return out;
  }, [a0, a1, range]);

  const pointerYear = (e: React.PointerEvent<SVGSVGElement>) => yearAt(e.clientX - ref.current!.getBoundingClientRect().left);

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const rect = ref.current!.getBoundingClientRect();
    const center = toAstro(yearAt(e.clientX - rect.left));
    const span = a1 - a0;
    const ns = Math.max(40, Math.min(toAstro(MAX_YEAR) - toAstro(MIN_YEAR), span * (e.deltaY > 0 ? 1.25 : 0.8)));
    const f = (center - a0) / span;
    let lo = Math.round(center - f * ns);
    let hi = Math.round(lo + ns);
    if (lo < toAstro(MIN_YEAR)) [lo, hi] = [toAstro(MIN_YEAR), toAstro(MIN_YEAR) + ns];
    if (hi > toAstro(MAX_YEAR)) [lo, hi] = [toAstro(MAX_YEAR) - ns, toAstro(MAX_YEAR)];
    setRange([fromAstro(lo === 0 ? 1 : lo), fromAstro(hi === 0 ? 1 : hi)]);
  };

  const focus = () => {
    const lo = Math.max(MIN_YEAR, addYears(year, -150));
    const hi = Math.min(MAX_YEAR, addYears(year, 150));
    setRange([lo, hi]);
  };

  const periodFill = (p: Period, i: number) => PERIOD_PIGMENTS[(p.lane * 3 + i) % PERIOD_PIGMENTS.length];
  const cx = x(year);
  const scrubPeriods = scrub === null ? "" : periods.filter((p) => p.start <= scrub && scrub <= p.end).sort((a, b) => a.lane - b.lane).slice(0, 2).map((p) => p.name_zh).join("、");
  const yrEvents = (events.data?.events ?? []).filter((e) => e.category === "yellow_river");
  const otherEvents = (events.data?.events ?? []).filter((e) => e.category !== "yellow_river");

  return (
    <div className="relative select-none" data-testid="timeline">
      <div className="absolute right-0 -top-[34px] flex gap-1 text-[11.5px]">
        <button className="rounded-full bg-rule-soft px-2.5 py-[2px] font-medium text-ink-soft transition hover:bg-[rgba(60,60,67,0.14)] hover:text-ink active:scale-95" onClick={() => setRange([MIN_YEAR, MAX_YEAR])}>
          全部年代
        </button>
        <button className="rounded-full bg-rule-soft px-2.5 py-[2px] font-medium text-ink-soft transition hover:bg-[rgba(60,60,67,0.14)] hover:text-ink active:scale-95" onClick={focus}>
          当前±150年
        </button>
      </div>
      {scrub !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-[rgba(38,38,40,0.92)] px-2.5 py-[3px] text-[11.5px] font-medium text-white shadow-[0_4px_14px_rgba(0,0,0,0.25)] backdrop-blur-md"
          style={{ left: Math.max(40, Math.min(width - 40, cx)), top: -26 }}
          data-testid="scrub-chip"
        >
          {formatYear(scrub)}
          {scrubPeriods && `　${scrubPeriods}`}
        </div>
      )}
      <svg
        ref={ref}
        width="100%"
        height={height}
        role="slider"
        aria-label="年份时间轴"
        aria-valuemin={MIN_YEAR}
        aria-valuemax={MAX_YEAR}
        aria-valuenow={year}
        aria-valuetext={formatYear(year)}
        tabIndex={0}
        className="block cursor-ew-resize touch-none"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          // capture on the svg, not on the block under the pointer: a captured block would receive the
          // click that follows a drag and jump the year to its own start
          e.currentTarget.setPointerCapture?.(e.pointerId);
          const hit = (e.target as Element).closest?.("[data-jump-year]");
          scrubber.down(e.clientX, pointerYear(e), hit ? Number(hit.getAttribute("data-jump-year")) : null);
        }}
        onPointerMove={(e) => scrubber.move(e.clientX, pointerYear(e))}
        onPointerUp={() => scrubber.up()}
        onPointerCancel={() => scrubber.cancel()}
        onWheel={onWheel}
      >
        {/* axis */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={AXIS_H - 4} y2={height} stroke="rgba(60,60,67,0.12)" />
            <text x={x(t)} y={11} fontSize={10.5} textAnchor="middle" fill="#8a8a90">
              {t < 0 ? `前${-t}` : t}
            </text>
          </g>
        ))}
        {/* BCE / CE boundary */}
        {range[0] < 0 && range[1] > 0 && <line x1={x(1)} x2={x(1)} y1={AXIS_H - 4} y2={height} stroke="rgba(60,60,67,0.3)" strokeDasharray="2 2" />}
        {/* row labels */}
        <text x={6} y={lanesTop + 11} fontSize={11} fontWeight={500} fill="#55555a">时期</text>
        <text x={6} y={eventsTop + 11} fontSize={11} fontWeight={500} fill="#55555a">事件</text>
        {/* period lanes */}
        {periods.map((p, i) => {
          const x0 = x(p.start);
          const x1 = x(addYears(p.end, 1));
          if (x1 < PAD || x0 > width) return null;
          const w = Math.max(1, x1 - x0);
          const yTop = lanesTop + p.lane * LANE_H;
          const active = p.start <= year && year <= p.end;
          return (
            <g key={p.key} data-jump-year={p.start} className="cursor-pointer">
              <title>{`${p.name_zh}（${formatYear(p.start)}—${formatYear(p.end)}）${p.note_zh ? "：" + p.note_zh : ""}`}</title>
              <rect x={x0} y={yTop + 1} width={w} height={LANE_H - 2} rx={3.5} fill={periodFill(p, i)} opacity={active ? 1 : 0.6} stroke={active ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.9)"} strokeWidth={active ? 1 : 0.6} />
              {w > p.name_zh.length * 11 + 4 && (
                <text x={x0 + 3} y={yTop + 11} fontSize={10.5} fontWeight={500} fill="#1d1d1f" style={{ fontFamily: "var(--font-sans)" }}>
                  {p.name_zh}
                </text>
              )}
            </g>
          );
        })}
        {/* highlighted polity */}
        {highlight && (
          <rect x={x(highlight.start)} y={lanesTop} width={Math.max(2, x(addYears(highlight.end, 1)) - x(highlight.start))} height={lanes * LANE_H} fill="none" stroke="#007aff" strokeWidth={1.5} strokeDasharray="4 2">
            <title>{highlight.label}</title>
          </rect>
        )}
        {/* events */}
        {otherEvents.map((e) => (
          <line key={e.id} x1={x(e.year)} x2={x(e.year)} y1={eventsTop + 9} y2={eventsTop + 15} stroke="#ff9500" strokeOpacity={0.55} />
        ))}
        {yrEvents.map((e) => (
          <g key={e.id} data-jump-year={e.year} className="cursor-pointer">
            <title>{`黄河：${e.name_zh}（${formatYear(e.year)}）`}</title>
            {e.course_change ? (
              <path d={`M${x(e.year) - 4},${eventsTop + 1} L${x(e.year) + 4},${eventsTop + 1} L${x(e.year)},${eventsTop + 8} Z`} fill="#0a63d8" />
            ) : (
              <circle cx={x(e.year)} cy={eventsTop + 4} r={2.4} fill="#9cc3f0" />
            )}
          </g>
        ))}
        {/* source coverage */}
        {srcRows.map((sid, r) => {
          const rows = coverage.data?.sources[sid] ?? [];
          const yTop = coverTop + r * ROW;
          const dim = source !== "auto" && source !== sid;
          return (
            <g key={sid} opacity={dim ? 0.35 : 1}>
              <text x={6} y={yTop + 8} fontSize={9.5} fill="#8a8a90">
                <title>数据覆盖：深色为分期断面，浅色为沿用的单年断面（竖线为断面年份）</title>
                {SOURCE_LABEL[sid] ?? sid}
              </text>
              {rows.map((s) => {
                const x0 = x(Math.max(MIN_YEAR, s.valid_from));
                const x1 = x(Math.min(MAX_YEAR, s.valid_to));
                if (x1 <= PAD) return null;
                const isSnap = s.temporal_precision === "snapshot";
                return (
                  <g key={s.snapshot_id}>
                    <rect x={x0} y={yTop + 2} width={Math.max(0.5, x1 - x0 - 0.5)} height={5} rx={2} fill={SOURCE_COLORS[sid] ?? "#888"} opacity={isSnap ? 0.22 : 0.7} />
                    {isSnap && s.data_year !== null && <rect x={x(s.data_year)} y={yTop + 1} width={1.5} height={7} fill={SOURCE_COLORS[sid]} />}
                  </g>
                );
              })}
            </g>
          );
        })}
        {/* cursor */}
        <line data-testid="timeline-cursor" x1={cx} x2={cx} y1={AXIS_H - 2} y2={height} stroke="#ff3b30" strokeWidth={1.6} />
        <circle cx={cx} cy={AXIS_H - 3} r={4.5} fill="#ff3b30" stroke="#fff" strokeWidth={1.5} />
      </svg>
    </div>
  );
}
