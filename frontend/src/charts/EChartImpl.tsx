import * as echarts from "echarts/core";
import { BarChart, LineChart, ScatterChart } from "echarts/charts";
import { DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";
import { CHART_TEXT, CHART_TOOLTIP, type EChartProps } from "./chartTheme";

echarts.use([LineChart, BarChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, SVGRenderer]);

export default function EChartImpl({ option, height = 220, onClick }: EChartProps) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  useEffect(() => {
    if (!el.current) return;
    chart.current = echarts.init(el.current, undefined, { renderer: "svg" });
    const ro = new ResizeObserver(() => chart.current?.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      chart.current?.dispose();
    };
  }, []);
  useEffect(() => {
    const tooltip = (option as { tooltip?: object }).tooltip;
    chart.current?.setOption({ textStyle: CHART_TEXT, animation: false, ...option, ...(tooltip ? { tooltip: { ...CHART_TOOLTIP, ...tooltip } } : {}) }, true);
  }, [option]);
  useEffect(() => {
    const c = chart.current;
    if (!c || !onClick) return;
    const h = (p: unknown) => onClick(p as never);
    c.on("click", h);
    return () => void c.off("click", h);
  }, [onClick]);
  return <div ref={el} style={{ height }} className="w-full" />;
}
