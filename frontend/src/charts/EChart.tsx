import * as echarts from "echarts/core";
import { BarChart, LineChart, ScatterChart } from "echarts/charts";
import { DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";

echarts.use([LineChart, BarChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, SVGRenderer]);

export type EChartsOption = echarts.EChartsCoreOption;

export const CHART_TEXT = { color: "#4a5a61", fontFamily: "PingFang SC, Noto Sans SC, sans-serif", fontSize: 11 };

export default function EChart({ option, height = 220, onClick }: { option: EChartsOption; height?: number; onClick?: (p: { value: unknown; dataIndex: number; seriesIndex: number; data: unknown }) => void }) {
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
    chart.current?.setOption({ textStyle: CHART_TEXT, animation: false, ...option }, true);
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
