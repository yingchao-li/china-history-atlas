import { Download, Languages, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useYears } from "@/hooks/useAtlasData";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatYear } from "@/lib/years";
import { api, type SearchResult } from "@/services/api";
import { useAtlas, type MapMode } from "@/stores/atlasStore";

export const MAP_MODES: { id: MapMode | "yellow_river" | "comparison"; zh: string; en: string }[] = [
  { id: "political", zh: "历史政区", en: "Historical political" },
  { id: "direct", zh: "直接行政管辖", en: "Direct administration" },
  { id: "influence", zh: "最大政治影响", en: "Maximum influence" },
  { id: "physical", zh: "历史自然地理", en: "Physical geography" },
  { id: "yellow_river", zh: "黄河改道（专题）", en: "Yellow River Explorer" },
  { id: "population", zh: "历史人口", en: "Population" },
  { id: "admin", zh: "历史行政区划", en: "Administrative" },
  { id: "modern_official", zh: "现代疆域示意图", en: "Modern territorial schematic" },
  { id: "uncertainty", zh: "不确定性", en: "Uncertainty" },
  { id: "comparison", zh: "多源对比（专题）", en: "Map comparison" },
];

function Mark() {
  return (
    <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="5" fill="#1E2A2F" />
      <path d="M4 21c5-6 9 2 13-3s7-6 11-4" fill="none" stroke="#7FB3D9" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="22" cy="10" r="2.4" fill="#B23A2F" />
    </svg>
  );
}

export default function TopBar({ onExport }: { onExport: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const committed = useAtlas((s) => s.year);
  const scrub = useAtlas((s) => s.scrubYear);
  const year = scrub ?? committed; // while dragging the timeline the readout follows the pointer
  const lang = useAtlas((s) => s.lang);
  const setLang = useAtlas((s) => s.setLang);
  const mapMode = useAtlas((s) => s.mapMode);
  const setMapMode = useAtlas((s) => s.setMapMode);
  const setModernView = useAtlas((s) => s.setModernView);
  const years = useYears();
  const current = useMemo(
    () => (years.data?.periods ?? []).filter((p) => p.start <= year && year <= p.end).sort((a, b) => a.lane - b.lane),
    [years.data, year],
  );

  return (
    <header className="flex h-[56px] shrink-0 items-center gap-4 border-b border-rule bg-panel px-3">
      <div className="flex items-center gap-2">
        <Mark />
        <div className="leading-tight">
          <div className="font-serif-year text-[15px] font-bold tracking-[0.04em]">{t("appName")}</div>
          <div className="text-[11px] text-ink-faint">China History Atlas</div>
        </div>
      </div>
      <div className="flex items-baseline gap-3 border-l border-rule pl-4" data-testid="current-year">
        <span className="font-serif-year text-[30px] font-bold leading-none">{formatYear(year, lang)}</span>
        <span className="max-w-[260px] truncate text-[13px] text-ink-soft" title={current.map((p) => p.name_zh).join("、")}>
          {current.map((p) => (lang === "zh" ? p.name_zh : p.name_en)).join("、") || "—"}
        </span>
      </div>
      <nav className="ml-2 flex items-center gap-0.5 text-[13px]">
        {[
          ["/", t("atlas")],
          ["/yellow-river", t("yellowRiver")],
          ["/compare", t("compare")],
          ["/statistics", t("statistics")],
          ["/sources", t("dataSources")],
        ].map(([to, label]) => (
          <NavLink
            key={to}
            to={to}
            end
            className={({ isActive }) =>
              cn("rounded-[4px] px-2.5 py-1.5 text-ink-soft hover:bg-rule-soft hover:text-ink", isActive && "bg-rule-soft font-semibold text-ink")
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <SearchBox />
        <select
          aria-label="地图模式"
          data-testid="map-mode"
          className="h-8 rounded-[4px] border border-rule bg-white px-2 text-[12.5px]"
          value={mapMode}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "yellow_river") return nav("/yellow-river");
            if (v === "comparison") return nav("/compare");
            if (v === "modern_official") setModernView("official");
            setMapMode(v as MapMode);
            nav("/");
          }}
        >
          {MAP_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {lang === "zh" ? m.zh : m.en}
            </option>
          ))}
        </select>
        <Button size="icon" variant="ghost" aria-label="中英文切换" title="中文 / English" onClick={() => setLang(lang === "zh" ? "en" : "zh")}>
          <Languages size={16} />
        </Button>
        <Button variant="outline" onClick={onExport} data-testid="export-button">
          <Download size={15} />
          {t("export")}
        </Button>
      </div>
    </header>
  );
}

function SearchBox() {
  const t = useT();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const setYear = useAtlas((s) => s.setYear);
  const flyTo = useAtlas((s) => s.requestFlyTo);
  const selectPolity = useAtlas((s) => s.selectPolity);
  const nav = useNavigate();

  useEffect(() => {
    if (!q.trim()) {
      setResults([]);
      return;
    }
    const id = setTimeout(() => {
      api.search(q).then((r) => setResults(r.results)).catch(() => setResults([]));
    }, 220);
    return () => clearTimeout(id);
  }, [q]);

  const TYPE = { period: "时期", city: "城市", event: "事件", polity: "政权" } as const;
  return (
    <div className="relative">
      <Search size={14} className="pointer-events-none absolute left-2 top-2.5 text-ink-faint" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={t("search")}
        aria-label={t("search")}
        className="h-8 w-[220px] rounded-[4px] border border-rule bg-white pl-7 pr-2 text-[12.5px]"
      />
      {open && results.length > 0 && (
        <ul className="scroll-thin absolute right-0 top-9 z-40 max-h-[360px] w-[320px] overflow-auto rounded-[6px] border border-rule bg-white py-1 shadow-xl">
          {results.map((r, i) => (
            <li key={i}>
              <button
                className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-rule-soft"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setYear(r.year);
                  if (r.lon !== undefined && r.lat !== undefined && r.lon !== null) flyTo(r.lon, r.lat, 6);
                  if (r.type === "polity") selectPolity(r.name_zh);
                  nav("/");
                  setOpen(false);
                }}
              >
                <span className="w-8 shrink-0 text-[11px] text-ink-faint">{TYPE[r.type]}</span>
                <span className="truncate font-medium">{r.name_zh}</span>
                <span className="ml-auto shrink-0 text-[11.5px] text-ink-faint">{formatYear(r.year)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
