import { CONFIDENCE_ZH, formatDensity, formatPersons } from "@/lib/population";
import type { RegionalSnapshot, RegionProps } from "@/types/atlas";

const MUTED = "#55555a";

function el(tag: string, text?: string, style?: Partial<CSSStyleDeclaration>): HTMLElement {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (style) Object.assign(e.style, style);
  return e;
}

/** Popup body for one division of a regional population record (built with DOM nodes, no HTML strings). */
export function regionPopup(p: RegionProps, snap: RegionalSnapshot): HTMLElement {
  const root = el("div", undefined, { fontSize: "12px", lineHeight: "1.55", maxWidth: "300px" });
  root.dataset.testid = "region-popup";
  const h = el("div", undefined, { display: "flex", alignItems: "baseline", gap: "6px" });
  h.appendChild(el("span", p.region, { fontWeight: "600", fontSize: "14px" }));
  if (p.name_in_source && p.name_in_source !== p.region) h.appendChild(el("span", p.name_in_source, { color: MUTED }));
  root.appendChild(h);
  root.appendChild(el("div", `${snap.year}年 · ${snap.label_zh}`, { color: MUTED }));
  const dl = el("div", undefined, { display: "grid", gridTemplateColumns: "auto 1fr", columnGap: "10px", rowGap: "1px", marginTop: "6px" });
  const row = (k: string, v: string) => {
    dl.appendChild(el("span", k, { color: MUTED }));
    dl.appendChild(el("span", v, { fontVariantNumeric: "tabular-nums" }));
  };
  if (p.status === "recorded") {
    row(snap.count_type === "census" ? "常住人口" : "登记口数", `${p.persons?.toLocaleString("zh-CN")} ${snap.persons_unit_zh}`);
    if (p.households) row("登记户数", `${p.households.toLocaleString("zh-CN")} 户`);
    row("多边形面积", `${Math.round(p.area_km2).toLocaleString("zh-CN")} km²`);
    row("密度", `${formatDensity(p.density)} ${snap.density_unit_zh}`);
    if (p.share !== undefined) row("占全国", `${(p.share * 100).toFixed(1)}%`);
    root.appendChild(dl);
    if (p.note_zh) root.appendChild(el("div", p.note_zh, { color: MUTED, marginTop: "4px" }));
    if (p.components?.length) {
      const d = el("details", undefined, { marginTop: "4px" });
      d.appendChild(el("summary", `原书分列 ${p.components.length} 个府州`, { cursor: "pointer", color: MUTED }));
      const ul = el("ul", undefined, { margin: "2px 0 0", paddingLeft: "16px", color: MUTED, maxHeight: "120px", overflowY: "auto" });
      for (const c of p.components) ul.appendChild(el("li", `${c.name_zh}：户 ${c.households.toLocaleString("zh-CN")}，口 ${formatPersons(c.persons)}`));
      d.appendChild(ul);
      root.appendChild(d);
    }
  } else {
    row("记录", "N/A（无分区记录）");
    row("多边形面积", `${Math.round(p.area_km2).toLocaleString("zh-CN")} km²`);
    root.appendChild(dl);
    if (p.reason_zh) root.appendChild(el("div", p.reason_zh, { color: MUTED, marginTop: "4px" }));
  }
  root.appendChild(
    el("div", `数据标注：有记载（${snap.data_label}）；可信度：${CONFIDENCE_ZH[snap.confidence_level] ?? snap.confidence_level}。密度 = ${snap.count_type === "census" ? "常住人口" : "登记口数"} ÷ 示意多边形面积。`, {
      color: MUTED, marginTop: "6px", borderTop: "0.5px solid rgba(60,60,67,.2)", paddingTop: "4px",
    }),
  );
  return root;
}
