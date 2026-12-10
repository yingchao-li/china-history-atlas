import type { ControlType } from "@/types/atlas";

/** Fallback colours for polities without a source colour: Apple system hues (light mode). */
export const POLITY_PALETTE = [
  "#ff9500", "#34c759", "#007aff", "#af52de", "#ff3b30", "#30b0c7", "#ffcc00", "#5856d6",
  "#ff2d55", "#a2845e", "#00c7be", "#32ade6", "#86a83a", "#e6794b", "#7d7aff", "#d96ba0",
];

export function hashColor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return POLITY_PALETTE[h % POLITY_PALETTE.length];
}

export interface ControlStyle {
  label_zh: string;
  label_en: string;
  fillOpacity: number;
  dash: number[] | null;
  pattern: "none" | "diag" | "diag-rev" | "dots" | "cross" | "rings" | "plus";
  lineWidth: number;
}

export const CONTROL_STYLES: Record<ControlType, ControlStyle> = {
  direct_administrative: { label_zh: "直接行政管辖", label_en: "Direct administration", fillOpacity: 0.55, dash: null, pattern: "none", lineWidth: 1.2 },
  military_administration: { label_zh: "军事管辖（都护府等）", label_en: "Military administration", fillOpacity: 0.3, dash: [4, 2], pattern: "diag", lineWidth: 1.1 },
  indirect_administration: { label_zh: "间接行政管理", label_en: "Indirect administration", fillOpacity: 0.26, dash: [4, 2], pattern: "diag-rev", lineWidth: 1 },
  jimi_administration: { label_zh: "羁縻统治", label_en: "Jimi (loose-rein) rule", fillOpacity: 0.22, dash: [1, 2], pattern: "dots", lineWidth: 1 },
  feudal_territory: { label_zh: "宗王/封建领地", label_en: "Feudal territory", fillOpacity: 0.3, dash: [6, 2, 1, 2], pattern: "cross", lineWidth: 1 },
  vassal_state: { label_zh: "附属国", label_en: "Vassal state", fillOpacity: 0.18, dash: [2, 2], pattern: "rings", lineWidth: 1 },
  tributary_relationship: { label_zh: "朝贡关系（非领土）", label_en: "Tributary (not territory)", fillOpacity: 0.06, dash: [1, 3], pattern: "none", lineWidth: 0.8 },
  disputed_territory: { label_zh: "争议疆域", label_en: "Disputed", fillOpacity: 0.22, dash: [6, 2, 1, 2], pattern: "plus", lineWidth: 1 },
  unknown_control: { label_zh: "控制性质不明", label_en: "Unknown control", fillOpacity: 0.36, dash: null, pattern: "none", lineWidth: 0.8 },
};

export const CONFIDENCE_COLORS: Record<string, string> = {
  high: "#34c759",
  medium: "#ff9f0a",
  low: "#ff453a",
  unknown: "#8e8e93",
};

export const WATER = {
  current: "#0a63d8",
  branch: "#3d8cf0",
  abandoned: "#9cc3f0",
  modern: "#82b0da",
  lake: "#a9cdea",
  sea: "#b7d7f0",
};

export const PRC_RED = "#ff6459";
export const PERIOD_PIGMENTS = ["#ffd9a8", "#bde5c8", "#bcd9fa", "#f6c4cf", "#e0d3f3", "#f8e7a6"];
