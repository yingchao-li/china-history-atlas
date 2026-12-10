import { useAtlas } from "@/stores/atlasStore";

const DICT = {
  appName: { zh: "中国历史地图", en: "China History Atlas" },
  search: { zh: "搜索政权、城市、事件", en: "Search polities, cities, events" },
  export: { zh: "导出", en: "Export" },
  periods: { zh: "朝代", en: "Periods" },
  polities: { zh: "政权", en: "Polities" },
  events: { zh: "事件", en: "Events" },
  layers: { zh: "图层", en: "Layers" },
  sources: { zh: "数据源", en: "Sources" },
  noData: { zh: "该年份没有数据", en: "No data for this year" },
  play: { zh: "播放", en: "Play" },
  pause: { zh: "暂停", en: "Pause" },
  reverse: { zh: "倒放", en: "Reverse" },
  stepBack: { zh: "上一年", en: "Previous year" },
  stepFwd: { zh: "下一年", en: "Next year" },
  speed: { zh: "速度", en: "Speed" },
  atlas: { zh: "地图", en: "Atlas" },
  yellowRiver: { zh: "黄河", en: "Yellow River" },
  compare: { zh: "对比", en: "Compare" },
  statistics: { zh: "统计", en: "Statistics" },
  population: { zh: "人口", en: "Population" },
  dataSources: { zh: "数据", en: "Data" },
  selectPolity: { zh: "点击地图上的政权查看详情", en: "Click a polity on the map for details" },
} as const;

export type DictKey = keyof typeof DICT;

export function t(key: DictKey, lang: "zh" | "en"): string {
  return DICT[key][lang];
}

export function useT() {
  const lang = useAtlas((s) => s.lang);
  return (key: DictKey) => t(key, lang);
}
