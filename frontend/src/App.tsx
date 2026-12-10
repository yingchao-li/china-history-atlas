import type { Map as MLMap } from "maplibre-gl";
import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { Route, Routes } from "react-router-dom";
import ExportDialog from "@/components/ExportDialog";
import TopBar from "@/components/TopBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useKeyboardShortcuts } from "@/hooks/usePlayback";
import { PerfProfiler } from "@/lib/perf";
import AtlasPage from "@/pages/AtlasPage";

const YellowRiverPage = lazy(() => import("@/pages/YellowRiverPage"));
const ComparePage = lazy(() => import("@/pages/ComparePage"));
const StatisticsPage = lazy(() => import("@/pages/StatisticsPage"));
const SourcesPage = lazy(() => import("@/pages/SourcesPage"));

export default function App() {
  const [exportOpen, setExportOpen] = useState(false);
  const mapRef = useRef<MLMap | null>(null);
  const onMap = useCallback((m: MLMap | null) => (mapRef.current = m), []);
  useKeyboardShortcuts();
  return (
    <TooltipProvider>
      <div className="flex h-full min-w-[1100px] flex-col">
        <PerfProfiler id="TopBar"><TopBar onExport={() => setExportOpen(true)} /></PerfProfiler>
        <Suspense fallback={<div className="p-6 text-ink-faint">加载中…</div>}>
          <Routes>
            <Route path="/" element={<PerfProfiler id="AtlasPage"><AtlasPage onMap={onMap} /></PerfProfiler>} />
            <Route path="/yellow-river" element={<YellowRiverPage />} />
            <Route path="/compare" element={<ComparePage />} />
            <Route path="/statistics" element={<StatisticsPage />} />
            <Route path="/sources" element={<SourcesPage />} />
          </Routes>
        </Suspense>
        <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} getCanvas={() => mapRef.current?.getCanvas() ?? null} />
      </div>
    </TooltipProvider>
  );
}
