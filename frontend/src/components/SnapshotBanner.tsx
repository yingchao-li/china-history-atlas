import { AlertTriangle, Info, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatYear } from "@/lib/years";
import { useAtlas } from "@/stores/atlasStore";
import type { MapPayload, TerritoryProps } from "@/types/atlas";

const SOURCE_NAME: Record<string, string> = {
  jiangshan: "江山时序", hb: "historical-basemaps", toolbay: "Toolbay（cnhistory）", ne: "Natural Earth", ne_chn: "Natural Earth 中国视角",
};

export default function SnapshotBanner({ payload, loading, spheresShown }: { payload?: MapPayload | null; loading: boolean; spheresShown?: boolean }) {
  const res = payload?.territories?.resolution;
  const modern = payload?.modern?.available;
  const props = (payload?.territories?.features ?? []).map((f) => f.properties as TerritoryProps);
  const uniq = (xs: string[]) => [...new Set(xs)];
  // polities of a carried-forward snapshot that no longer (or not yet) exist in the shown year
  const nameOf = (p: TerritoryProps) => p.polity_name_zh ?? p.name_zh;
  const stale = uniq(props.filter((p) => p.stale && p.stale_kind !== "mislabelled").map(nameOf));
  const mislabelled = uniq(props.filter((p) => p.stale && p.stale_kind === "mislabelled").map(nameOf));
  // upstream labels this project corrects (wrong era, wrong polity) — shown so the change is never silent
  const corrected = uniq(props.filter((p) => p.label_corrected_from).map((p) => `${p.label_corrected_from} → ${p.name_zh}`));
  const open = useAtlas((st) => st.bannerOpen);
  const setOpen = useAtlas((st) => st.setBannerOpen);
  // something the reader should not miss: a long gap to the snapshot, outdated polities, no data at all
  const warn = !!res && !modern && (res.mode === "unavailable" || res.mode === "gap_fill" || (res.mode === "carried_forward" && (res.gap_years ?? 0) > 20) || stale.length > 0 || mislabelled.length > 0);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="map-ctl pointer-events-auto absolute left-3 top-3 z-10 flex items-center justify-center"
        aria-label="显示数据来源说明"
        title="显示数据来源说明"
        data-testid="snapshot-banner-chip"
      >
        <Info size={16} strokeWidth={2} />
        {warn && <span className="absolute right-[5px] top-[5px] h-[7px] w-[7px] rounded-full bg-[#ff9500] ring-1 ring-white" data-testid="snapshot-banner-warn" />}
      </button>
    );
  }
  return (
    <div className="pointer-events-auto absolute left-3 top-3 z-10 max-w-[440px] material floating rounded-[12px] py-2 pl-3 pr-8 text-[12px]" data-testid="snapshot-banner">
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-[rgba(120,120,128,0.16)] hover:text-ink"
        aria-label="隐藏数据来源说明"
        title="隐藏（可点左上角 ⓘ 重新显示）"
        data-testid="snapshot-banner-hide"
      >
        <X size={12} strokeWidth={2.2} />
      </button>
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
            <div className="mt-1 flex items-start gap-1 text-[#9a5b00]">
              <AlertTriangle size={13} className="mt-[2px] shrink-0" />
              {res.note_zh}
            </div>
          ) : null}
          {stale.length > 0 && (
            <div className="mt-1 flex items-start gap-1 text-[#9a5b00]" data-testid="stale-note">
              <AlertTriangle size={13} className="mt-[2px] shrink-0" />
              <span>灰色斜线：{stale.join("、")} 在所选年份已不存在（或尚未建立），图形为旧断面遗留。</span>
            </div>
          )}
          {mislabelled.length > 0 && (
            <div className="mt-1 flex items-start gap-1 text-[#9a5b00]" data-testid="mislabelled-note">
              <AlertTriangle size={13} className="mt-[2px] shrink-0" />
              <span>灰色斜线：{mislabelled.join("、")} 的名称与断面年代对不上（原数据标注有误），仅供参考。</span>
            </div>
          )}
          {corrected.length > 0 && (
            <div className="mt-1 flex items-start gap-1 text-ink-soft" data-testid="corrected-note">
              <Info size={13} className="mt-[2px] shrink-0 text-azurite" />
              <span>已更正上游标注：{corrected.join("；")}。详见政权详情。</span>
            </div>
          )}
          {res.caption_zh && <div className="mt-1 line-clamp-2 text-ink-faint">{res.caption_zh}</div>}
        </>
      ) : (
        <span className="text-ink-faint">加载中…</span>
      )}
      {spheresShown && (
        <div className="mt-1.5 flex items-start gap-1 border-t border-rule-soft pt-1.5 text-cinnabar" data-testid="foreign-note">
          <Info size={13} className="mt-[2px] shrink-0" />
          斜线虚框是列强的势力范围（外交默契，不是领土）。点击查看依据和出处。
        </div>
      )}
    </div>
  );
}
