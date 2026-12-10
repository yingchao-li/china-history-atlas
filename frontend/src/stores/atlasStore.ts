import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { perfEnabled, perfMark, perfState } from "@/lib/perf";
import { clampYear, stepYear } from "@/lib/years";

export type MapMode =
  | "political"
  | "direct"
  | "influence"
  | "physical"
  | "population"
  | "admin"
  | "modern_official"
  | "uncertainty";

export type LayerId =
  | "territories"
  | "regions"
  | "paleo_sea"
  | "lakes"
  | "rivers_hist"
  | "yellow_river"
  | "modern_rivers"
  | "modern_lakes"
  | "coastline"
  | "physical_regions"
  | "cities"
  | "walls"
  | "canals"
  | "routes"
  | "events";

export interface LayerSetting {
  visible: boolean;
  opacity: number;
  width: number;
  color: string | null;
  labels: "off" | "low" | "normal" | "high";
}

export const LAYER_GROUPS: { id: string; zh: string; en: string; layers: { id: LayerId; zh: string; en: string }[] }[] = [
  {
    id: "political", zh: "政治地理", en: "Political",
    layers: [
      { id: "territories", zh: "政权疆域", en: "Polities" },
      { id: "regions", zh: "一级政区", en: "Provinces / circuits" },
    ],
  },
  {
    id: "physical", zh: "自然地理", en: "Physical",
    layers: [
      { id: "yellow_river", zh: "黄河历史河道", en: "Yellow River (historical)" },
      { id: "rivers_hist", zh: "其他历史河道", en: "Other historical rivers" },
      { id: "lakes", zh: "历史湖泊", en: "Historical lakes" },
      { id: "paleo_sea", zh: "历史海域（今已成陆）", en: "Former sea areas" },
      { id: "modern_rivers", zh: "现代河流（参考）", en: "Modern rivers (reference)" },
      { id: "modern_lakes", zh: "现代湖泊（参考）", en: "Modern lakes (reference)" },
      { id: "coastline", zh: "现代海岸线（参考）", en: "Modern coastline (reference)" },
      { id: "physical_regions", zh: "山脉与沙漠", en: "Mountains & deserts" },
    ],
  },
  {
    id: "human", zh: "人文地理", en: "Human",
    layers: [
      { id: "cities", zh: "都城与城市", en: "Capitals & cities" },
      { id: "walls", zh: "长城", en: "Great Walls" },
      { id: "canals", zh: "运河", en: "Canals" },
      { id: "routes", zh: "交通路线", en: "Routes" },
    ],
  },
  {
    id: "events", zh: "历史事件", en: "Events",
    layers: [{ id: "events", zh: "事件标记", en: "Event markers" }],
  },
];

const DEFAULT_LAYERS: Record<LayerId, LayerSetting> = {
  territories: { visible: true, opacity: 1, width: 1, color: null, labels: "normal" },
  regions: { visible: false, opacity: 0.8, width: 1, color: null, labels: "low" },
  paleo_sea: { visible: true, opacity: 1, width: 1, color: null, labels: "off" },
  lakes: { visible: true, opacity: 1, width: 1, color: null, labels: "normal" },
  rivers_hist: { visible: true, opacity: 1, width: 1, color: null, labels: "off" },
  yellow_river: { visible: true, opacity: 1, width: 1, color: null, labels: "normal" },
  modern_rivers: { visible: true, opacity: 0.55, width: 1, color: null, labels: "off" },
  modern_lakes: { visible: true, opacity: 0.5, width: 1, color: null, labels: "off" },
  coastline: { visible: false, opacity: 0.8, width: 1, color: null, labels: "off" },
  physical_regions: { visible: false, opacity: 0.6, width: 1, color: null, labels: "off" },
  cities: { visible: true, opacity: 1, width: 1, color: null, labels: "normal" },
  walls: { visible: true, opacity: 1, width: 1, color: null, labels: "off" },
  canals: { visible: true, opacity: 1, width: 1, color: null, labels: "off" },
  routes: { visible: false, opacity: 0.8, width: 1, color: null, labels: "off" },
  events: { visible: true, opacity: 1, width: 1, color: null, labels: "off" },
};

export const LAYER_ORDER_DEFAULT: LayerId[] = [
  "physical_regions", "paleo_sea", "territories", "regions", "modern_lakes", "lakes", "modern_rivers",
  "coastline", "rivers_hist", "routes", "canals", "walls", "yellow_river", "cities", "events",
];

interface AtlasState {
  year: number;
  playing: boolean;
  direction: 1 | -1;
  speed: number; // calendar years per tick
  tickMs: number;
  source: string;
  mapMode: MapMode;
  modernView: "official" | "control" | "research";
  lang: "zh" | "en";
  layers: Record<LayerId, LayerSetting>;
  layerOrder: LayerId[];
  selectedPolity: string | null;
  selectedEventId: string | null;
  leftTab: string;
  flyTo: { lon: number; lat: number; zoom?: number; ts: number } | null;
  setYear: (y: number) => void;
  step: (d: number) => void;
  setPlaying: (p: boolean) => void;
  setDirection: (d: 1 | -1) => void;
  setSpeed: (s: number) => void;
  setSource: (s: string) => void;
  setMapMode: (m: MapMode) => void;
  setModernView: (v: "official" | "control" | "research") => void;
  setLang: (l: "zh" | "en") => void;
  setLayer: (id: LayerId, patch: Partial<LayerSetting>) => void;
  moveLayer: (id: LayerId, delta: number) => void;
  resetLayers: () => void;
  selectPolity: (name: string | null) => void;
  selectEvent: (id: string | null) => void;
  setLeftTab: (t: string) => void;
  requestFlyTo: (lon: number, lat: number, zoom?: number) => void;
}

export const useAtlas = create<AtlasState>()(
  persist(
    (set) => ({
      year: 618,
      playing: false,
      direction: 1,
      speed: 1,
      tickMs: 450,
      source: "auto",
      mapMode: "political",
      modernView: "official",
      lang: "zh",
      layers: DEFAULT_LAYERS,
      layerOrder: LAYER_ORDER_DEFAULT,
      selectedPolity: null,
      selectedEventId: null,
      leftTab: "periods",
      flyTo: null,
      setYear: (y) => set({ year: clampYear(y) }),
      step: (d) => set((s) => ({ year: stepYear(s.year, d) })),
      setPlaying: (playing) => set({ playing }),
      setDirection: (direction) => set({ direction }),
      setSpeed: (speed) => set({ speed }),
      setSource: (source) => set({ source }),
      setMapMode: (mapMode) =>
        set((s) => ({
          mapMode,
          layers: mapMode === "admin" ? { ...s.layers, regions: { ...s.layers.regions, visible: true } } : s.layers,
        })),
      setModernView: (modernView) => set({ modernView }),
      setLang: (lang) => set({ lang }),
      setLayer: (id, patch) => set((s) => ({ layers: { ...s.layers, [id]: { ...s.layers[id], ...patch } } })),
      moveLayer: (id, delta) =>
        set((s) => {
          const order = [...s.layerOrder];
          const i = order.indexOf(id);
          const j = Math.min(order.length - 1, Math.max(0, i + delta));
          if (i < 0 || i === j) return {};
          order.splice(i, 1);
          order.splice(j, 0, id);
          return { layerOrder: order };
        }),
      resetLayers: () => set({ layers: DEFAULT_LAYERS, layerOrder: LAYER_ORDER_DEFAULT }),
      selectPolity: (selectedPolity) => set({ selectedPolity }),
      selectEvent: (selectedEventId) => set({ selectedEventId }),
      setLeftTab: (leftTab) => set({ leftTab }),
      requestFlyTo: (lon, lat, zoom) => set({ flyTo: { lon, lat, zoom, ts: Date.now() } }),
    }),
    {
      name: "china-history-atlas",
      version: 1,
      storage: createJSONStorage(() => {
        try {
          const k = "__atlas_probe__";
          window.localStorage.setItem(k, "1");
          window.localStorage.removeItem(k);
          return window.localStorage;
        } catch {
          const mem = new Map<string, string>();
          return {
            getItem: (k: string) => mem.get(k) ?? null,
            setItem: (k: string, v: string) => void mem.set(k, v),
            removeItem: (k: string) => void mem.delete(k),
          };
        }
      }),
      partialize: (s) => ({
        year: s.year, speed: s.speed, source: s.source, mapMode: s.mapMode, modernView: s.modernView,
        lang: s.lang, layers: s.layers, layerOrder: s.layerOrder,
      }),
    },
  ),
);

if (perfEnabled) {
  perfState.store = useAtlas;
  let last = useAtlas.getState().year;
  useAtlas.subscribe((st) => {
    if (st.year !== last) {
      last = st.year;
      perfMark("year-set", st.year);
    }
  });
}
