import { lazy, Suspense } from "react";
import { CHART_TEXT, type EChartProps, type EChartsOption } from "./chartTheme";

export { CHART_TEXT };
export type { EChartsOption };

// ECharts is ~190 KB gzip and only the side-panel / statistics / Yellow River charts need it: it is fetched on
// first use instead of being part of the initial bundle.
const EChartImpl = lazy(() => import("./EChartImpl"));

export default function EChart(props: EChartProps) {
  return (
    <Suspense fallback={<div style={{ height: props.height ?? 220 }} className="w-full" aria-busy="true" />}>
      <EChartImpl {...props} />
    </Suspense>
  );
}
