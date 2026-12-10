import { AnimatePresence, motion } from "framer-motion";
import { Loader2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatYear, parseYearInput } from "@/lib/years";
import { api } from "@/services/api";
import { useAtlas } from "@/stores/atlasStore";

const FORMATS = [
  ["png", "PNG 图片"], ["svg", "SVG 矢量图"], ["pdf", "PDF"], ["geojson", "GeoJSON"], ["topojson", "TopoJSON"],
  ["csv", "CSV 属性表"], ["gif", "GIF 动画"], ["mp4", "MP4 视频"],
] as const;
const LAYERS = [
  ["territories", "政权疆域"], ["yellow_river", "黄河"], ["rivers", "现代参考河流"], ["lakes", "历史湖泊"],
  ["paleo_sea", "历史海域"], ["walls", "长城"], ["canals", "运河"], ["cities", "都城"],
] as const;

export default function ExportDialog({ open, onClose, getCanvas }: { open: boolean; onClose: () => void; getCanvas?: () => HTMLCanvasElement | null }) {
  const year = useAtlas((s) => s.year);
  const source = useAtlas((s) => s.source);
  const mapMode = useAtlas((s) => s.mapMode);
  const [format, setFormat] = useState<string>("png");
  const [resolution, setResolution] = useState("1080p");
  const [layers, setLayers] = useState<string[]>(LAYERS.map((l) => l[0]));
  const [title, setTitle] = useState("");
  const [batch, setBatch] = useState(false);
  const [endDraft, setEndDraft] = useState("");
  const [step, setStep] = useState(25);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const animated = format === "gif" || format === "mp4";

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const end = parseYearInput(endDraft);
      const body: Record<string, unknown> = {
        year, format, source, layers, resolution, title: title || null,
        map_mode: mapMode === "modern_official" ? "modern_official" : ["direct", "influence", "uncertainty"].includes(mapMode) ? mapMode : "political",
      };
      if ((batch || animated) && end !== null) Object.assign(body, { year_end: end, step });
      const r = await fetch(api.exportUrl(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({ detail: r.statusText }))).detail);
      const blob = await r.blob();
      const name = r.headers.get("content-disposition")?.match(/filename="?([^"]+)"?/)?.[1] ?? `atlas_${year}.${format}`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const snapshot = () => {
    const c = getCanvas?.();
    if (!c) return;
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = `atlas_view_${year}.png`;
    a.click();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-title"
            className="material-thick w-[520px] rounded-[16px] p-5 shadow-[var(--shadow-pop)]"
            initial={{ y: 12, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 8, opacity: 0, scale: 0.98 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center">
              <h2 id="export-title" className="font-serif-year text-[18px] font-semibold tracking-[-0.015em]">导出{formatYear(year)}的地图</h2>
              <Button size="iconSm" variant="tinted" className="ml-auto rounded-full" onClick={onClose} aria-label="关闭"><X size={14} strokeWidth={2} /></Button>
            </div>
            <p className="mt-1 text-[12px] text-ink-soft">导出的地图会附带年份、标题、图例、数据来源、地图展示口径和不确定性说明。</p>
            <div className="mt-4 grid grid-cols-[72px_1fr] items-center gap-x-3 gap-y-3 text-[12.5px]">
              <span className="text-ink-soft">格式</span>
              <div className="flex flex-wrap gap-1">
                {FORMATS.map(([k, v]) => (
                  <Button key={k} size="sm" variant={format === k ? "active" : "outline"} onClick={() => setFormat(k)}>{v}</Button>
                ))}
              </div>
              <span className="text-ink-soft">分辨率</span>
              <div className="flex gap-1">
                {["1080p", "1440p", "4k"].map((r) => (
                  <Button key={r} size="sm" variant={resolution === r ? "active" : "outline"} onClick={() => setResolution(r)}>{r.toUpperCase()}</Button>
                ))}
              </div>
              <span className="text-ink-soft">图层</span>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {LAYERS.map(([k, v]) => (
                  <label key={k} className="flex items-center gap-1">
                    <input type="checkbox" checked={layers.includes(k)} onChange={(e) => setLayers(e.target.checked ? [...layers, k] : layers.filter((x) => x !== k))} />
                    {v}
                  </label>
                ))}
              </div>
              <span className="text-ink-soft">标题</span>
              <input className="field h-8" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="China History Atlas · 中国历史时空地理" />
              <span className="text-ink-soft">多年份</span>
              <div className="flex flex-wrap items-center gap-2">
                {!animated && (
                  <label className="flex items-center gap-1"><input type="checkbox" checked={batch} onChange={(e) => setBatch(e.target.checked)} />批量导出（ZIP）</label>
                )}
                {(batch || animated) && (
                  <>
                    <span>从 {formatYear(year)} 到</span>
                    <input className="field w-[80px]" value={endDraft} onChange={(e) => setEndDraft(e.target.value)} placeholder="如 1912" aria-label="结束年份" />
                    <span>每</span>
                    <input type="number" min={1} className="field w-[60px]" value={step} onChange={(e) => setStep(Math.max(1, Number(e.target.value)))} aria-label="间隔年数" />
                    <span>年一帧</span>
                  </>
                )}
              </div>
            </div>
            {source === "toolbay" && <p className="mt-3 text-[12px] text-cinnabar">Toolbay 数据没有再分发许可，服务器会拒绝导出。请切换数据源。</p>}
            {error && <p className="mt-3 text-[12px] text-cinnabar">导出失败：{error}</p>}
            <div className="mt-5 flex items-center gap-2">
              {getCanvas && <Button variant="ghost" onClick={snapshot}>保存当前视图截图</Button>}
              <Button variant="accent" className="ml-auto" onClick={submit} disabled={busy || !layers.length || ((batch || animated) && parseYearInput(endDraft) === null)}>
                {busy && <Loader2 size={14} className="animate-spin" />}
                {busy ? "正在生成…" : "导出"}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
