import type { EChartsCoreOption } from "echarts/core";

// type-only import: nothing from echarts is bundled here, so this file is safe for the initial chunk
export type EChartsOption = EChartsCoreOption;

export const CHART_TEXT = { color: "#4a5a61", fontFamily: "PingFang SC, Noto Sans SC, sans-serif", fontSize: 11 };

export interface EChartProps {
  option: EChartsOption;
  height?: number;
  onClick?: (p: { value: unknown; dataIndex: number; seriesIndex: number; data: unknown }) => void;
}
