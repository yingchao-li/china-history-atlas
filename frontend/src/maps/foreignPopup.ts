import { CONFIDENCE_ZH, POINT_KIND_ZH, SPHERE_KIND_ZH } from "@/lib/foreign";
import { formatYear } from "@/lib/years";
import type { ForeignPointProps, ForeignYear, SphereProps } from "@/types/atlas";

const DATA_LABEL_ZH: Record<string, string> = {
  Recorded: "有记载",
  Reconstructed: "重建",
  Estimated: "估算",
  Approximate: "近似",
  "Modern Reference": "现代参照",
  Unknown: "未知",
};

type Ctx = Pick<ForeignYear, "powers" | "instruments" | "sources" | "warning_zh">;

function el(tag: string, text?: string, style?: Partial<CSSStyleDeclaration>): HTMLElement {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (style) Object.assign(e.style, style);
  return e;
}

const MUTED = "#4a5a61";

function shell(title: string, color: string | null): { root: HTMLElement; add: (n: HTMLElement) => void } {
  const root = el("div", undefined, { fontFamily: "var(--font-sans)", fontSize: "12px", lineHeight: "1.55", maxHeight: "300px", overflowY: "auto" });
  const h = el("div", undefined, { display: "flex", alignItems: "center", gap: "6px", fontFamily: "var(--font-serif)", fontWeight: "700", fontSize: "14px" });
  if (color) h.appendChild(el("span", undefined, { width: "10px", height: "10px", background: color, flex: "none", border: "1px solid rgba(0,0,0,.2)" }));
  h.appendChild(el("span", title));
  root.appendChild(h);
  return { root, add: (n) => root.appendChild(n) };
}

function provenanceLine(p: { data_label: string; confidence_level: string; spatial_precision: string; temporal_precision: string }) {
  const label = DATA_LABEL_ZH[p.data_label] ?? p.data_label;
  return el("div", `数据标注：${label}（${p.data_label}）；置信度：${CONFIDENCE_ZH[p.confidence_level] ?? p.confidence_level}`, { color: MUTED, marginTop: "4px" });
}

function instrumentList(ids: string[] | undefined, ctx: Ctx): HTMLElement | null {
  const list = (ids ?? []).map((id) => ctx.instruments[id]).filter(Boolean);
  if (!list.length) return null;
  const box = el("div", undefined, { marginTop: "6px" });
  box.appendChild(el("div", "依据文件", { fontWeight: "600" }));
  const ul = el("ul", undefined, { margin: "2px 0 0", paddingLeft: "16px", color: MUTED });
  for (const i of list) ul.appendChild(el("li", `${i.name_zh}（${i.date}）`));
  box.appendChild(ul);
  return box;
}

const SAFE_URL = /^https:\/\//;

function sourceList(ids: string[], ctx: Ctx): HTMLElement | null {
  const srcs = ids.filter((id) => ctx.sources[id]).map((id) => ({ ...ctx.sources[id], id }));
  if (!srcs.length) return null;
  const box = el("div", undefined, { marginTop: "6px" });
  box.appendChild(el("div", "出处", { fontWeight: "600" }));
  const ul = el("ul", undefined, { margin: "2px 0 0", paddingLeft: "16px", color: MUTED });
  for (const s of srcs.slice(0, 6)) {
    const li = el("li");
    if (SAFE_URL.test(s.url)) {
      const a = el("a", s.title, { color: "#2f5d8a", textDecoration: "underline" }) as HTMLAnchorElement;
      a.href = s.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      li.appendChild(a);
    } else li.textContent = s.title;
    // primary = treaty text or official record; wiki pages are only used as a cross-check
    const tag = s.id.startsWith("wiki_") ? "维基百科，仅作旁证" : s.kind === "primary" ? "原始文件" : "研究或参考资料";
    li.appendChild(el("span", `（${tag}）`, { color: "#7b8a90" }));
    ul.appendChild(li);
  }
  if (srcs.length > 6) ul.appendChild(el("li", `…另有 ${srcs.length - 6} 项`));
  box.appendChild(ul);
  return box;
}

const yearsText = (from: number, to: number) => `${formatYear(from)}—${formatYear(to - 1)}`;

/** One popup for every sphere under the click (spheres may overlap, e.g. a Russian and a Japanese claim). */
export function spherePopup(items: SphereProps[], ctx: Ctx): HTMLElement {
  const first = items[0];
  const { root, add } = shell(items.length === 1 ? first.name_zh : `${items.length} 项势力范围`, items.length === 1 ? ctx.powers[first.power]?.color ?? null : null);
  items.forEach((p, i) => {
    const box = el("div", undefined, i > 0 ? { marginTop: "10px", paddingTop: "8px", borderTop: "1px solid #d8ddda" } : { marginTop: "2px" });
    if (items.length > 1) box.appendChild(el("div", p.name_zh, { fontWeight: "700" }));
    box.appendChild(el("div", `${SPHERE_KIND_ZH[p.kind] ?? p.kind}，${yearsText(p.valid_from, p.valid_to)}`, { color: MUTED }));
    box.appendChild(el("p", p.basis_zh, { margin: "6px 0" }));
    if (p.partial_provinces.length)
      box.appendChild(el("div", `另含${p.partial_provinces.join("、")}的一部分，没有可靠边界，图上未绘制。`, { color: "#7a3b2e" }));
    box.appendChild(el("div", `范围：${p.provinces.join("、")}（晚清省界近似，条约本身没有划定精确边界）`, { color: MUTED, marginTop: "4px" }));
    if (p.notes_zh) box.appendChild(el("div", p.notes_zh, { color: MUTED, marginTop: "4px" }));
    box.appendChild(provenanceLine(p));
    const ins = instrumentList(p.instrument_ids, ctx);
    if (ins) box.appendChild(ins);
    const src = sourceList(p.source_ids, ctx);
    if (src) box.appendChild(src);
    add(box);
  });
  add(el("div", "势力范围不是领土，也不是实际控制区，不计入政权面积。", { marginTop: "8px", color: "#7a3b2e", fontWeight: "600" }));
  return root;
}

export function pointPopup(p: ForeignPointProps, ctx: Ctx, displayedYear: number): HTMLElement {
  const color = p.holder ? ctx.powers[p.holder]?.color ?? null : null;
  const { root, add } = shell(p.name_zh, color);
  const kind = POINT_KIND_ZH[p.kind] ?? p.kind;
  if (p.kind === "treaty_port") {
    const opened = p.effective_year ?? p.treaty_year;
    add(el("div", `${kind}，${formatYear(p.valid_from)}起`, { color: MUTED }));
    const t = p.treaty ? ctx.instruments[p.treaty] : undefined;
    const basis = t ? `依据${t.name_zh}（${t.date}）` : p.treaty ? `依据：${p.treaty.replace(/^chronology\s*/, "编年记载 ")}` : "";
    const when = p.effective_year && p.treaty_year && p.effective_year !== p.treaty_year ? `条约年份 ${formatYear(p.treaty_year)}，实际开埠 ${formatYear(p.effective_year)}` : `开埠 ${formatYear(opened)}`;
    add(el("p", [basis, when].filter(Boolean).join("；"), { margin: "6px 0" }));
  } else {
    const holder = p.holder ? ctx.powers[p.holder]?.name_zh : null;
    add(el("div", `${kind}${holder ? `，当年由${holder}管治` : ""}；${yearsText(p.valid_from, p.valid_to)}`, { color: MUTED }));
    if (p.status_zh) add(el("p", p.status_zh, { margin: "6px 0" }));
    if (p.phases && p.phases.length > 1) {
      const ul = el("ul", undefined, { margin: "0 0 4px", paddingLeft: "16px", color: MUTED });
      for (const ph of p.phases) ul.appendChild(el("li", `${yearsText(ph.from, ph.to)}：${ctx.powers[ph.holder]?.name_zh ?? ph.holder}`));
      add(ul);
    }
    if (p.area_km2) add(el("div", `面积约 ${p.area_km2.toLocaleString("zh-CN")} 平方公里（边界未数字化，图上只有一个点）`, { color: MUTED }));
  }
  if (p.notes_zh) add(el("div", p.notes_zh, { color: MUTED, marginTop: "4px" }));
  add(provenanceLine(p));
  if (p.kind !== "treaty_port") {
    const ins = instrumentList(p.instrument_ids, ctx);
    if (ins) add(ins);
  }
  const src = sourceList(p.source_ids, ctx);
  if (src) add(src);
  if (displayedYear >= 1949 && p.kind !== "treaty_port")
    add(el("div", "这里显示的是当年的实际管治方；中国政府不承认相关不平等条约，主权主张见现代地图图层，两者分开记录。", { marginTop: "8px", color: "#7a3b2e" }));
  return root;
}
