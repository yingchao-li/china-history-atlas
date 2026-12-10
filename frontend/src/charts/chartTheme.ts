import type { EChartsCoreOption } from "echarts/core";

// type-only import: nothing from echarts is bundled here, so this file is safe for the initial chunk
export type EChartsOption = EChartsCoreOption;

export const CHART_TEXT = { color: "#55555a", fontFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Noto Sans SC', sans-serif", fontSize: 11 };

/** Tooltip chrome shared by every chart: a light rounded card, like Apple's popovers. */
export const CHART_TOOLTIP = {
  backgroundColor: "rgba(255,255,255,0.94)",
  borderWidth: 0,
  padding: [8, 10],
  textStyle: { color: "#1d1d1f", fontSize: 12 },
  extraCssText: "border-radius:10px;box-shadow:0 0 0 .5px rgba(0,0,0,.1),0 8px 24px rgba(0,0,0,.14);backdrop-filter:blur(12px);",
};
/** Hairline axes and grid lines. */
export const CHART_AXIS = { axisLine: { lineStyle: { color: "rgba(60,60,67,0.3)" } }, splitLine: { lineStyle: { color: "rgba(60,60,67,0.1)" } } };

export interface EChartProps {
  option: EChartsOption;
  height?: number;
  onClick?: (p: { value: unknown; dataIndex: number; seriesIndex: number; data: unknown }) => void;
}
