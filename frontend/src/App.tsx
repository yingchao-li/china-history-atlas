import type { Map as MLMap } from "maplibre-gl";
import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import ExportDialog from "@/components/ExportDialog";
import TopBar from "@/components/TopBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useKeyboardShortcuts } from "@/hooks/usePlayback";
import { PerfProfiler } from "@/lib/perf";
import AtlasPage from "@/pages/AtlasPage";

const YellowRiverPage = lazy(() => import("@/pages/YellowRiverPage"));
const ComparePage = lazy(() => import("@/pages/ComparePage"));
const StatisticsPage = lazy(() => import("@/pages/StatisticsPage"));
const PopulationPage = lazy(() => import("@/pages/PopulationPage"));
const SourcesPage = lazy(() => import("@/pages/SourcesPage"));

export default function App() {
  const [exportOpen, setExportOpen] = useState(false);
  const mapRef = useRef<MLMap | null>(null);
  const onMap = useCallback((m: MLMap | null) => (mapRef.current = m), []);
  useKeyboardShortcuts();
  const atlasActive = useLocation().pathname === "/";
  return (
    <TooltipProvider>
      <div className="flex h-full min-w-[1100px] flex-col">
        <PerfProfiler id="TopBar"><TopBar onExport={() => setExportOpen(true)} /></PerfProfiler>
        {/* The Atlas page is never unmounted: switching to another page only hides it, so the map instance, its
            sources and its camera are reused when the user comes back (the other pages own their own maps). */}
        <div className={atlasActive ? "flex min-h-0 flex-1 flex-col" : "hidden"} aria-hidden={!atlasActive} data-testid="atlas-page" data-active={atlasActive}>
          <PerfProfiler id="AtlasPage"><AtlasPage onMap={onMap} active={atlasActive} /></PerfProfiler>
        </div>
        <Suspense fallback={atlasActive ? null : <div className="p-6 text-ink-faint">加载中…</div>}>
          <Routes>
            <Route path="/" element={null} />
            <Route path="/yellow-river" element={<YellowRiverPage />} />
            <Route path="/compare" element={<ComparePage />} />
            <Route path="/population" element={<PopulationPage />} />
            <Route path="/statistics" element={<StatisticsPage />} />
            <Route path="/sources" element={<SourcesPage />} />
          </Routes>
        </Suspense>
        <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} getCanvas={() => mapRef.current?.getCanvas() ?? null} />
      </div>
    </TooltipProvider>
  );
}
