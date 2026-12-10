import { Download, Languages, PanelLeft, PanelRight, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { SegThumb } from "@/components/ui/segmented";
import { Tip } from "@/components/ui/tooltip";
import { useYears } from "@/hooks/useAtlasData";
import { useT } from "@/lib/i18n";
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
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden className="shrink-0 drop-shadow-[0_1px_2px_rgba(0,60,140,0.35)]">
      <defs>
        <linearGradient id="mark-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5ac8fa" />
          <stop offset="1" stopColor="#0a73f0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="7.5" fill="url(#mark-bg)" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="none" stroke="#fff" strokeOpacity="0.28" />
      <path d="M5 21c4.6-6.4 8.6 2 12.6-3s6.6-6.2 9.8-4.2" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="22.5" cy="10" r="2.6" fill="#ff453a" stroke="#fff" strokeWidth="1.4" />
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

  const path = useLocation().pathname;
  const onAtlas = path === "/";
  const leftOpen = useAtlas((s) => s.leftOpen);
  const rightOpen = useAtlas((s) => s.rightOpen);
  const toggle = useAtlas((s) => s.togglePanel);
  const NAV: [string, string][] = [
    ["/", t("atlas")],
    ["/yellow-river", t("yellowRiver")],
    ["/compare", t("compare")],
    ["/population", t("population")],
    ["/statistics", t("statistics")],
    ["/sources", t("dataSources")],
  ];

  return (
    <header className="relative z-20 flex h-[54px] shrink-0 items-center gap-3 bg-[rgba(246,246,249,0.92)] px-3 shadow-[0_0.5px_0_rgba(0,0,0,0.14)] backdrop-blur-xl">
      <div className="flex items-center gap-2.5">
        <Mark />
        <div className="hidden leading-tight xl:block">
          <div className="text-[14px] font-semibold tracking-[0.02em]">{t("appName")}</div>
          <div className="text-[10.5px] text-ink-faint">China History Atlas</div>
        </div>
        <Tip content={leftOpen ? "收起左侧栏" : "展开左侧栏"} side="bottom">
          <Button size="icon" variant="ghost" aria-label="切换左侧栏" aria-pressed={leftOpen} disabled={!onAtlas} onClick={() => toggle("left")}>
            <PanelLeft size={17} strokeWidth={1.7} />
          </Button>
        </Tip>
      </div>
      <div className="flex items-baseline gap-2.5 pl-1" data-testid="current-year">
        <span className="font-serif-year text-[27px] font-semibold leading-none tracking-[-0.025em]">{formatYear(year, lang)}</span>
        <span className="max-w-[210px] truncate text-[12.5px] text-ink-soft" title={current.map((p) => p.name_zh).join("、")}>
          {current.map((p) => (lang === "zh" ? p.name_zh : p.name_en)).join("、") || "—"}
        </span>
      </div>
      <nav className="seg ml-1" aria-label="页面">
        <SegThumb />
        {NAV.map(([to, label]) => (
          <NavLink key={to} to={to} end className="seg-item" data-seg-active={path === to}>
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <SearchBox />
        <select
          aria-label="地图模式"
          data-testid="map-mode"
          className="field max-w-[170px]"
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
        <Tip content="中文 / English" side="bottom">
          <Button size="icon" variant="ghost" aria-label="中英文切换" title="中文 / English" onClick={() => setLang(lang === "zh" ? "en" : "zh")}>
            <Languages size={17} strokeWidth={1.7} />
          </Button>
        </Tip>
        <Button variant="outline" onClick={onExport} data-testid="export-button">
          <Download size={14} strokeWidth={1.9} />
          {t("export")}
        </Button>
        <Tip content={rightOpen ? "收起详情栏" : "展开详情栏"} side="bottom">
          <Button size="icon" variant="ghost" aria-label="切换详情栏" aria-pressed={rightOpen} disabled={!onAtlas} onClick={() => toggle("right")}>
            <PanelRight size={17} strokeWidth={1.7} />
          </Button>
        </Tip>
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
      <Search size={14} strokeWidth={2} className="pointer-events-none absolute left-2.5 top-[7px] text-ink-faint" />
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
        className="field w-[190px] pl-8 pr-2 transition-[width,background-color,box-shadow] duration-300 focus:w-[260px]"
      />
      {open && results.length > 0 && (
        <ul className="scroll-thin material-thick floating anim-pop absolute right-0 top-10 z-40 max-h-[360px] w-[340px] origin-top-right overflow-auto rounded-[12px] p-1.5">
          {results.map((r, i) => (
            <li key={i}>
              <button
                className="row-btn flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left"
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
