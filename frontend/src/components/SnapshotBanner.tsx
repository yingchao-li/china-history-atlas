import { AlertTriangle, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatYear } from "@/lib/years";
import type { MapPayload } from "@/types/atlas";

const SOURCE_NAME: Record<string, string> = {
  jiangshan: "江山时序", hb: "historical-basemaps", toolbay: "Toolbay（cnhistory）", ne: "Natural Earth", ne_chn: "Natural Earth 中国视角",
};

export default function SnapshotBanner({ payload, loading, spheresShown }: { payload?: MapPayload | null; loading: boolean; spheresShown?: boolean }) {
  const res = payload?.territories?.resolution;
  const modern = payload?.modern?.available;
  return (
    <div className="pointer-events-auto absolute left-3 top-3 z-10 max-w-[440px] rounded-[6px] border border-rule bg-white/92 px-3 py-2 text-[12px] shadow-sm backdrop-blur" data-testid="snapshot-banner">
      {modern ? (
        <div className="flex items-start gap-1.5">
          <Info size={13} className="mt-[2px] shrink-0 text-azurite" />
          <span>
            现代疆域示意：{payload?.modern?.view === "official" ? "中国疆域主张" : payload?.modern?.view === "control" ? "实际管辖" : "研究模式"}。研究示意、非标准地图、无审图号；几何来自 Natural Earth。
          </span>
        </div>
      ) : res ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-ink-soft">疆域数据</span>
            <span className="font-medium">{res.source_id ? SOURCE_NAME[res.source_id] ?? res.source_id : "无"}</span>
            {res.snapshot_id && <span className="text-ink-faint">{res.snapshot_id}</span>}
            {res.research_only && <Badge tone="danger">仅限研究</Badge>}
            {loading && <span className="text-ink-faint">更新中…</span>}
          </div>
          <div className="mt-0.5 text-ink-soft">
            {res.mode === "unavailable" ? (
              <span className="text-cinnabar">{res.note_zh}</span>
            ) : res.data_year !== null ? (
              <>断面年份 {formatYear(res.data_year)}{res.gap_years ? `，与所选年份相差 ${res.gap_years} 年` : "，与所选年份一致"}</>
            ) : (
              <>分期断面 {formatYear(res.valid_from)}—{formatYear(res.valid_to)}前</>
            )}
          </div>
          {(res.mode === "carried_forward" && (res.gap_years ?? 0) > 20) || res.mode === "gap_fill" ? (
            <div className="mt-1 flex items-start gap-1 text-[#8a5a17]">
              <AlertTriangle size={13} className="mt-[2px] shrink-0" />
              {res.note_zh}
            </div>
          ) : null}
          {res.caption_zh && <div className="mt-1 line-clamp-2 text-ink-faint">{res.caption_zh}</div>}
        </>
      ) : (
        <span className="text-ink-faint">加载中…</span>
      )}
      {spheresShown && (
        <div className="mt-1 flex items-start gap-1 border-t border-rule-soft pt-1 text-cinnabar" data-testid="foreign-note">
          <Info size={13} className="mt-[2px] shrink-0" />
          斜线虚框是列强的势力范围（外交默契，不是领土）。点击查看依据和出处。
        </div>
      )}
    </div>
  );
}
