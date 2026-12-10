import type { ControlType } from "@/types/atlas";

/** Mineral-pigment palette for polities without a source colour. */
export const POLITY_PALETTE = [
  "#b8862f", "#3e7d6b", "#2f5d8a", "#8b5a7a", "#a24f3a", "#5f7f3a", "#6b6fa8", "#9a7b4f",
  "#4f8a96", "#a8683c", "#7a8f5a", "#8f6f9e", "#5a7896", "#b0704f", "#6e8a6e", "#94785a",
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
  high: "#3e7d6b",
  medium: "#b8862f",
  low: "#b8553a",
  unknown: "#8a8f91",
};

export const WATER = {
  current: "#1f5fbf",
  branch: "#3d7fd1",
  abandoned: "#8fb8e6",
  modern: "#7d9bb8",
  lake: "#9cc3e4",
  sea: "#dce6ec",
};

export const PRC_RED = "#cf5a4d";
export const PERIOD_PIGMENTS = ["#c9a463", "#8fb3a3", "#9eb5cf", "#c79a8a", "#b7b48a", "#a99bc0"];
