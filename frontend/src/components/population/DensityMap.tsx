import { useMemo, useState } from "react";
import { changeColor, densityColor, formatDensity, formatPersons, NA_FILL } from "@/lib/population";
import { pathOf, type Fit } from "@/lib/projection";
import type { RegionalComparison, RegionalSnapshot } from "@/types/atlas";

interface Props {
  snapshot: RegionalSnapshot;
  fit: Fit;
  /** density (default) or change against the comparison's first record */
  change?: RegionalComparison | null;
  /** faint outline drawn underneath (e.g. modern provinces) so maps of different eras share a frame */
  base?: RegionalSnapshot | null;
  showCentre?: boolean;
  title?: string;
  testId?: string;
}

/**
 * Small SVG choropleth of one regional record. Hover shows the division's numbers; divisions without a record are
 * hatched grey (N/A). Every map on the page uses the same projection, so positions and sizes are comparable.
 */
export default function DensityMap({ snapshot, fit, change, base, showCentre = true, title, testId }: Props) {
  const [hover, setHover] = useState<{ region: string; x: number; y: number; w: number } | null>(null);
  const rows = useMemo(() => new Map((change?.rows ?? []).map((r) => [r.region, r])), [change]);
  const paths = useMemo(
    () => snapshot.regions.features.map((f) => ({ p: f.properties, d: pathOf(f.geometry, fit.project) })),
    [snapshot, fit],
  );
  const basePaths = useMemo(() => (base ? base.regions.features.map((f) => pathOf(f.geometry, fit.project)) : []), [base, fit]);
  const centre = snapshot.centre ? fit.project(snapshot.centre.lon, snapshot.centre.lat) : null;
  const hovered = hover ? paths.find((x) => x.p.region === hover.region)?.p : null;
  const hoveredChange = hover ? rows.get(hover.region) : undefined;
  const patternId = `na-${snapshot.id}${change ? "-c" : ""}`;

  return (
    <div className="relative" data-testid={testId}>
      <svg viewBox={`0 0 ${fit.width} ${fit.height}`} className="block h-auto w-full" role="img" aria-label={title ?? snapshot.label_zh} onMouseLeave={() => setHover(null)}>
        <defs>
          <pattern id={patternId} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="5" height="5" fill={NA_FILL} />
            <line x1="0" y1="0" x2="0" y2="5" stroke="#8e8e93" strokeWidth="1" />
          </pattern>
        </defs>
        {basePaths.map((d, i) => (
          <path key={i} d={d} fill="#efede8" stroke="#ffffff" strokeWidth={0.6} />
        ))}
        {paths.map(({ p, d }) => {
          const row = rows.get(p.region);
          const fill = p.status !== "recorded" ? `url(#${patternId})` : change ? (row ? changeColor(row.change_pct) : `url(#${patternId})`) : densityColor(p.density);
          return (
            <path
              key={p.region}
              d={d}
              fill={fill}
              stroke="#ffffff"
              strokeWidth={0.9}
              strokeLinejoin="round"
              data-region={p.region}
              onMouseMove={(e) => {
                const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setHover({ region: p.region, x: e.clientX - r.left, y: e.clientY - r.top, w: r.width });
              }}
            />
          );
        })}
        {hovered && (
          <path d={paths.find((x) => x.p.region === hovered.region)!.d} fill="none" stroke="#1d1d1f" strokeWidth={1.4} pointerEvents="none" />
        )}
        {showCentre && centre && !change && (
          <g pointerEvents="none" aria-label="人口重心">
            <circle cx={centre[0]} cy={centre[1]} r={5} fill="#ffffff" stroke="#1d1d1f" strokeWidth={1.6} />
            <circle cx={centre[0]} cy={centre[1]} r={1.6} fill="#1d1d1f" />
          </g>
        )}
      </svg>
      {hover && hovered && (
        <div
          className="material-thick floating pointer-events-none absolute z-20 w-max max-w-[220px] rounded-[10px] px-2.5 py-1.5 text-[11.5px] leading-snug"
          style={{ left: Math.max(0, Math.min(hover.x + 12, hover.w - 170)), top: hover.y + 12 }}
          role="tooltip"
        >
          <div className="font-semibold">{hovered.region}</div>
          {hovered.status === "recorded" ? (
            change && hoveredChange ? (
              <>
                <div className="tabular-nums">
                  {formatPersons(hoveredChange.from_persons)} → {formatPersons(hoveredChange.to_persons)}
                </div>
                <div className="tabular-nums font-medium">{hoveredChange.change_pct > 0 ? "+" : ""}{hoveredChange.change_pct.toFixed(1)}%</div>
              </>
            ) : change ? (
              <div className="text-ink-soft">前一记录没有该政区，不计算变化</div>
            ) : (
              <>
                <div className="tabular-nums">{formatPersons(hovered.persons)}{snapshot.persons_unit_zh}</div>
                <div className="tabular-nums">{formatDensity(hovered.density)} {snapshot.density_unit_zh}</div>
              </>
            )
          ) : (
            <div className="text-ink-soft">N/A：{hovered.reason_zh}</div>
          )}
        </div>
      )}
    </div>
  );
}
