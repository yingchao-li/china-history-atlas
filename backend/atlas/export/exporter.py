"""Map, data and animation export.

Raster/vector maps are rendered server-side with matplotlib in an Albers equal-area
projection centred on China. Every rendered map carries: year, title, legend, data
sources, the display convention in use, and the uncertainty notice.
"""
from __future__ import annotations

import csv
import io
import json
import shutil
import subprocess
import tempfile
import uuid
from dataclasses import dataclass, field
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib import font_manager  # noqa: E402
from matplotlib.collections import LineCollection, PatchCollection  # noqa: E402
from matplotlib.lines import Line2D  # noqa: E402
from matplotlib.patches import Patch, PathPatch  # noqa: E402
from matplotlib.path import Path as MPath  # noqa: E402
from shapely.geometry import box, shape  # noqa: E402
from shapely.geometry.base import BaseGeometry  # noqa: E402

from ..config import RESEARCH_ONLY_SOURCES, settings  # noqa: E402
from ..gis.geometry import to_albers  # noqa: E402
from ..hydrology import yellow_river  # noqa: E402
from ..models.enums import CONTROL_LABELS_ZH, ControlType  # noqa: E402
from ..services import atlas_service as svc  # noqa: E402
from ..services.store import AtlasStore  # noqa: E402
from ..temporal.calendar import format_year, iter_years, validate_year  # noqa: E402

RESOLUTIONS = {"1080p": (1920, 1080), "1440p": (2560, 1440), "4k": (3840, 2160), "4K": (3840, 2160)}
DEFAULT_VIEW = (72.0, 16.0, 136.0, 54.0)

CONTROL_STYLE = {
    ControlType.DIRECT.value: dict(alpha=0.62, hatch=None, ls="-"),
    ControlType.MILITARY.value: dict(alpha=0.38, hatch="//", ls="--"),
    ControlType.INDIRECT.value: dict(alpha=0.32, hatch="\\\\", ls="--"),
    ControlType.JIMI.value: dict(alpha=0.28, hatch="..", ls=":"),
    ControlType.FEUDAL.value: dict(alpha=0.40, hatch="xx", ls="-."),
    ControlType.VASSAL.value: dict(alpha=0.25, hatch="oo", ls=":"),
    ControlType.TRIBUTARY.value: dict(alpha=0.10, hatch=None, ls=":"),
    ControlType.DISPUTED.value: dict(alpha=0.30, hatch="++", ls="-."),
    ControlType.UNKNOWN.value: dict(alpha=0.35, hatch=None, ls="-"),
}
# same palette as the web map (frontend/src/lib/colors.ts, Apple system hues), so exports match the screen
PALETTE = ["#ff9500", "#34c759", "#007aff", "#af52de", "#ff3b30", "#30b0c7", "#ffcc00", "#5856d6",
           "#ff2d55", "#a2845e", "#00c7be", "#32ade6", "#86a83a", "#e6794b", "#7d7aff", "#d96ba0"]
PRC_RED = "#ff6459"


def _cjk_font() -> str | None:
    for name in ("Noto Sans CJK SC", "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Hiragino Sans GB",
                 "Heiti SC", "Heiti TC", "STHeiti", "Songti SC", "Microsoft YaHei", "SimHei", "WenQuanYi Micro Hei",
                 "WenQuanYi Zen Hei", "Arial Unicode MS"):
        try:
            font_manager.findfont(name, fallback_to_default=False)
            return name
        except Exception:
            continue
    return None


_FONT = _cjk_font()
if _FONT:
    plt.rcParams["font.family"] = [_FONT, "DejaVu Sans"]
plt.rcParams["axes.unicode_minus"] = False


@dataclass
class ExportRequest:
    year: int
    format: str = "png"                     # png|svg|pdf|geojson|topojson|csv|gif|mp4
    source: str = "auto"
    layers: list[str] = field(default_factory=lambda: ["territories", "rivers", "yellow_river", "lakes",
                                                        "paleo_sea", "walls", "canals", "cities"])
    resolution: str = "1080p"
    title: str | None = None
    lang: str = "zh"
    view: tuple[float, float, float, float] = DEFAULT_VIEW
    map_mode: str = "political"              # political | direct | influence | uncertainty | modern_official
    years: list[int] | None = None           # batch / animation frames
    year_end: int | None = None
    step: int | None = None
    fps: int = 4
    allow_research_only: bool = False


def _paths(geom: BaseGeometry) -> list[MPath]:
    polys = [geom] if geom.geom_type == "Polygon" else list(getattr(geom, "geoms", []))
    out = []
    for p in polys:
        if p.geom_type != "Polygon" or p.is_empty:
            continue
        verts, codes = [], []
        for ring in [p.exterior, *p.interiors]:
            xs = list(ring.coords)
            if len(xs) < 4:
                continue
            verts += xs
            codes += [MPath.MOVETO] + [MPath.LINETO] * (len(xs) - 2) + [MPath.CLOSEPOLY]
        if verts:
            out.append(MPath(verts, codes))
    return out


def _lines(geom: BaseGeometry) -> list:
    if geom is None or geom.is_empty:
        return []
    if geom.geom_type == "LineString":
        return [list(geom.coords)] if len(geom.coords) >= 2 else []
    if geom.geom_type in ("MultiLineString", "GeometryCollection"):
        return [c for g in geom.geoms for c in _lines(g)]
    return []


class Renderer:
    def __init__(self, store: AtlasStore):
        self.store = store
        self._land = None

    def _clip(self, view):
        # generous geographic clip; the exact frame is cut by the axes in projected space
        w, s_, e, n = view
        return box(max(-180, w - 30), max(-80, s_ - 15), min(180, e + 30), min(85, n + 15))

    def land(self, view):
        if self._land is None:
            clip = self._clip(view)
            self._land = [to_albers(f.geom.intersection(clip)) for f in self.store.small("ref_land")
                          if f.geom is not None and f.geom.intersects(clip)]
        return self._land

    def render(self, req: ExportRequest, year: int, out_path: Path, fmt: str) -> dict:
        w, h = RESOLUTIONS.get(req.resolution, RESOLUTIONS["1080p"])
        dpi = 100 * (w / 1920)
        fig = plt.figure(figsize=(w / dpi, h / dpi), dpi=dpi)
        ax = fig.add_axes([0.0, 0.0, 0.78, 0.9])
        ax.set_facecolor("#b7d7f0")
        clip = self._clip(req.view)
        lp = [p for g in self.land(req.view) for p in _paths(g)]
        ax.add_collection(PatchCollection([PathPatch(p) for p in lp], facecolor="#f4f2ed", edgecolor="#9fc2df",
                                          linewidth=0.4, zorder=1))
        legend: list = []
        used_sources: set[str] = set()
        notes: list[str] = []
        modern = year >= settings.modern_from_year and req.map_mode in ("modern_official", "political") \
            and req.source == "auto"
        if "territories" in req.layers:
            if modern:
                m = svc.modern(self.store, year, "official")
                for f in m.get("claim", {}).get("features", []):
                    g = to_albers(shape(f["geometry"]).intersection(clip))
                    prc = f["properties"].get("is_prc_official")
                    for p in _paths(g):
                        ax.add_patch(PathPatch(p, facecolor=PRC_RED if prc else "#d9d7d0", alpha=0.55 if prc else 0.6,
                                               edgecolor="#b0382e" if prc else "#8e8e93", linewidth=0.5, zorder=2))
                xs = [ln for f in m.get("maritime_claim", {}).get("features", [])
                      for ln in _lines(to_albers(shape(f["geometry"])))]
                ax.add_collection(LineCollection(xs, colors=PRC_RED, linewidths=2.0, zorder=6))
                used_sources |= {"ne_chn", "ne"}
                legend += [Patch(facecolor=PRC_RED, alpha=0.55, label="中华人民共和国（官方地图口径）"),
                           Line2D([], [], color=PRC_RED, lw=2, label="南海断续线（Natural Earth 示意）")]
                notes.append("现代部分采用中国大陆官方地图展示口径；几何为 Natural Earth 中国视角数据，非审图号标准地图。")
            else:
                fc = export_territories(self.store, year, req.source, req.allow_research_only)
                res = fc["resolution"]
                used_sources.add(res["source_id"] or "-")
                if res.get("note_zh"):
                    notes.append(f"疆域：{res['note_zh']}")
                colors: dict[str, str] = {}
                for f in sorted(fc["features"], key=lambda f: (f["properties"].get("is_main") is True, f["properties"].get("area_km2") or 0)):
                    p = f["properties"]
                    ct = p.get("control_type") or "unknown_control"
                    if req.map_mode == "direct" and ct != ControlType.DIRECT.value:
                        continue
                    if req.map_mode == "influence" and ct == ControlType.TRIBUTARY.value:
                        continue
                    key = p.get("polity_name_zh") or p.get("name_zh")
                    col = p.get("color") or colors.setdefault(key, PALETTE[len(colors) % len(PALETTE)])
                    if req.map_mode == "uncertainty":
                        col = {"high": "#34c759", "medium": "#ff9f0a", "low": "#ff453a"}.get(p.get("confidence_level"), "#999")
                    st = CONTROL_STYLE.get(ct, CONTROL_STYLE["unknown_control"])
                    g = to_albers(shape(f["geometry"]).intersection(clip))
                    for path in _paths(g):
                        ax.add_patch(PathPatch(path, facecolor=col, alpha=st["alpha"], edgecolor="#6a6a70",
                                               linewidth=0.5, linestyle=st["ls"], hatch=st["hatch"], zorder=2))
                    if p.get("is_main") or (p.get("area_km2") or 0) > 250000:
                        c = g.representative_point() if not g.is_empty else None
                        if c is not None:
                            ax.text(c.x, c.y, p.get("name_zh") if req.lang == "zh" else (p.get("name_en") or p.get("name_zh")),
                                    fontsize=(13 if p.get("is_main") else 10) * w / 1920, ha="center", va="center", color="#2c2c2e", zorder=8,
                                    bbox=dict(boxstyle="round,pad=0.15", fc="white", ec="none", alpha=0.55))
                seen_ct = {f["properties"].get("control_type") for f in fc["features"]}
                for ct in seen_ct:
                    st = CONTROL_STYLE.get(ct or "unknown_control")
                    legend.append(Patch(facecolor="#ff9500", alpha=st["alpha"], hatch=st["hatch"], edgecolor="#6a6a70",
                                        label=CONTROL_LABELS_ZH.get(ControlType(ct or "unknown_control"))))
        if "paleo_sea" in req.layers:
            for f in self.store.small_at("historical_hydro", year):
                if f.props["layer"] == "paleo_sea":
                    for p in _paths(to_albers(f.geom.intersection(clip))):
                        ax.add_patch(PathPatch(p, facecolor="#a9cdea", edgecolor="#5f9bd4", linewidth=0.5, zorder=3))
        if "lakes" in req.layers:
            for f in self.store.small_at("historical_hydro", year):
                if f.props["layer"] == "lake":
                    for p in _paths(to_albers(f.geom.intersection(clip))):
                        ax.add_patch(PathPatch(p, facecolor="#a9cdea", edgecolor="#5a9bd8", linewidth=0.6, zorder=4))
        if "rivers" in req.layers:
            ref = [ln for f in self.store.small("ref_rivers") if (f.props.get("rank") or 9) <= 5 and f.props.get("river_key") != "Huang"
                   for ln in _lines(to_albers(f.geom.intersection(clip)))]
            ax.add_collection(LineCollection(ref, colors="#82b0da", linewidths=0.6, linestyles="--", zorder=4, alpha=0.8))
            legend.append(Line2D([], [], color="#82b0da", ls="--", lw=0.8, label="现代参考河流"))
            used_sources.add("ne")
        if "yellow_river" in req.layers:
            c = yellow_river.course(self.store, year, include_modern=True, include_abandoned=True)
            sty = {"historical_current": ("#0a63d8", "-", 2.2), "historical_branch": ("#0a63d8", "-", 1.3),
                   "historical_abandoned": ("#9cc3f0", "--", 1.0), "abandoned_temporarily": ("#9cc3f0", ":", 1.6),
                   "modern_reference": ("#82b0da", "--", 1.0)}
            for f in c["features"]["features"]:
                col, ls, lw = sty.get(f["properties"]["style"], ("#0a63d8", "-", 1))
                segs = _lines(to_albers(shape(f["geometry"]).intersection(clip)))
                ax.add_collection(LineCollection(segs, colors=col, linestyles=ls, linewidths=lw * w / 1920, zorder=5))
            legend += [Line2D([], [], color="#0a63d8", lw=2, label="黄河历史河道（示意）"),
                       Line2D([], [], color="#9cc3f0", ls="--", lw=1, label="黄河故道（已废弃）")]
            for msg in c["conflicts"][:2]:
                notes.append("黄河：" + msg["message_zh"])
            per = c.get("period")
            if per:
                notes.append(f"黄河流路分期：{per['name_zh']}")
            used_sources |= {"jiangshan", "curated"}
        for kind, col, label in (("wall", "#8e5a34", "长城"), ("canal", "#1fa8c4", "运河")):
            if kind + "s" in req.layers:
                segs = [ln for f in self.store.small_at("corridors", year) if f.props["layer"] == kind
                        for ln in _lines(to_albers(f.geom.intersection(clip)))]
                if segs:
                    ax.add_collection(LineCollection(segs, colors=col, linewidths=1.6, zorder=6,
                                                     linestyles="-" if kind == "wall" else "-"))
                    legend.append(Line2D([], [], color=col, lw=1.6, label=f"{label}（示意）"))
        if "cities" in req.layers:
            cs = svc.cities(self.store, year, capitals_only=True)
            for f in cs["features"]:
                x, y = f["geometry"]["coordinates"]
                pt = to_albers(shape({"type": "Point", "coordinates": [x, y]}))
                ax.plot(pt.x, pt.y, marker="*", color="#e8352b", markersize=9 * w / 1920, zorder=9)
                ax.text(pt.x, pt.y, " " + f["properties"]["name_zh"], fontsize=8 * w / 1920, zorder=9, va="center")
            if cs["features"]:
                legend.append(Line2D([], [], marker="*", color="#e8352b", ls="", label="都城"))
        xmin, ymin, xmax, ymax = to_albers(box(*req.view)).bounds
        # keep the frame's aspect ratio equal to the axes' so nothing is letter-boxed
        ax_w, ax_h = 0.78 * w, 0.9 * h
        cx_, cy_ = (xmin + xmax) / 2, (ymin + ymax) / 2
        span_x, span_y = xmax - xmin, ymax - ymin
        if span_x / span_y > ax_w / ax_h:
            span_y = span_x * ax_h / ax_w
        else:
            span_x = span_y * ax_w / ax_h
        xmin, xmax, ymin, ymax = cx_ - span_x / 2, cx_ + span_x / 2, cy_ - span_y / 2, cy_ + span_y / 2
        ax.set_xlim(xmin, xmax)
        ax.set_ylim(ymin, ymax)
        ax.set_aspect("equal")
        ax.set_xticks([])
        ax.set_yticks([])
        title = req.title or "China History Atlas · 中国历史时空地理"
        fig.text(0.01, 0.955, title, fontsize=20 * w / 1920, weight="bold")
        fig.text(0.01, 0.915, format_year(year, "zh") + ("  ·  " + format_year(year, "en") if req.lang != "zh" else ""),
                 fontsize=16 * w / 1920, color="#444")
        lax = fig.add_axes([0.79, 0.35, 0.2, 0.55])
        lax.axis("off")
        if legend:
            uniq = {h.get_label(): h for h in legend}
            lax.legend(handles=list(uniq.values()), loc="upper left", fontsize=9 * w / 1920, frameon=False, title="图例",
                       title_fontsize=11 * w / 1920)
        reg = {s["id"]: s for s in self.store.json("sources.json")["sources"]}
        src_txt = "数据来源：" + "；".join(f"{reg[s]['name']}（{reg[s]['licence'].split(' (')[0]}）" for s in sorted(used_sources) if s in reg)
        notice = ("不确定性说明：历史疆域与河道为示意性重建，非测绘成果；控制类别依据数据源标注，"
                  "无法判断者标为“控制性质不明”。") + (" " + " ".join(notes) if notes else "")
        fig.text(0.79, 0.33, _wrap(src_txt, 52), fontsize=7.5 * w / 1920, va="top", color="#333")
        fig.text(0.79, 0.19, _wrap(notice, 52), fontsize=7.5 * w / 1920, va="top", color="#7a3b2e")
        fig.text(0.01, 0.01, "展示口径：" + ("中国大陆官方地图展示口径（1949年后，Natural Earth 中国视角示意）"
                                       if modern else "历史政区示意（不追溯现代国界）"), fontsize=7.5 * w / 1920, color="#555")
        fig.savefig(out_path, format=fmt, dpi=dpi, facecolor="white")
        plt.close(fig)
        return {"sources": sorted(used_sources), "notes": notes}


def export_territories(store: AtlasStore, year: int, source: str, allow_research_only: bool) -> dict:
    """Territories for export. With source='auto', sources without a redistribution licence are
    skipped (the next licensed source is used) unless the caller explicitly allows them."""
    if source == "auto" and not allow_research_only:
        for src in settings.auto_sources:
            if src in RESEARCH_ONLY_SOURCES or src not in store.sources_with("territory"):
                continue
            fc = svc.territories(store, year, src)
            if fc["resolution"]["mode"] != "unavailable":
                return fc
    fc = svc.territories(store, year, source)
    if fc["resolution"]["source_id"] in RESEARCH_ONLY_SOURCES and not allow_research_only:
        raise PermissionError(f"source '{fc['resolution']['source_id']}' has no redistribution licence; "
                              "set allow_research_only=true for private use")
    return fc


def _wrap(text: str, n: int) -> str:
    """Wrap mixed CJK/Latin text to ``n`` columns (CJK = 2 columns), breaking Latin only at spaces."""
    lines, cur, width = [], "", 0
    for token in __import__("re").findall(r"[A-Za-z0-9.,:/()\-'’]+ ?|.", text):
        tw = sum(2 if ord(ch) > 0x2E80 else 1 for ch in token)
        if width + tw > n and cur:
            lines.append(cur.rstrip())
            cur, width = "", 0
        cur += token
        width += tw
    if cur:
        lines.append(cur.rstrip())
    return "\n".join(lines)


def frame_years(req: ExportRequest) -> list[int]:
    if req.years:
        return [validate_year(y) for y in req.years]
    if req.year_end is not None:
        step = max(1, req.step or 10)
        ys = list(iter_years(req.year, req.year_end))
        return ys[::step] + ([ys[-1]] if (len(ys) - 1) % step else [])
    return [req.year]


def export(store: AtlasStore, req: ExportRequest, out_dir: Path | None = None) -> Path:
    validate_year(req.year)
    out_dir = Path(out_dir or settings.export_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = f"atlas_{req.year}_{uuid.uuid4().hex[:8]}"
    fmt = req.format.lower()
    if fmt in ("geojson", "topojson", "csv"):
        return _export_data(store, req, out_dir / f"{stem}.{ 'json' if fmt == 'topojson' else fmt}", fmt)
    r = Renderer(store)
    if fmt in ("png", "svg", "pdf"):
        years = frame_years(req)
        if len(years) == 1:
            p = out_dir / f"{stem}.{fmt}"
            r.render(req, years[0], p, fmt)
            return p
        zdir = Path(tempfile.mkdtemp())
        for y in years:
            r.render(req, y, zdir / f"atlas_{y:+05d}.{fmt}", fmt)
        archive = shutil.make_archive(str(out_dir / stem), "zip", zdir)
        shutil.rmtree(zdir, ignore_errors=True)
        return Path(archive)
    if fmt in ("gif", "mp4"):
        years = frame_years(req)
        tmp = Path(tempfile.mkdtemp())
        for i, y in enumerate(years):
            r.render(req, y, tmp / f"f{i:05d}.png", "png")
        out = out_dir / f"{stem}.{fmt}"
        if fmt == "gif":
            from PIL import Image
            frames = [Image.open(tmp / f"f{i:05d}.png").convert("P", palette=Image.ADAPTIVE) for i in range(len(years))]
            frames[0].save(out, save_all=True, append_images=frames[1:], duration=int(1000 / req.fps), loop=0)
        else:
            ff = shutil.which("ffmpeg")
            if not ff:
                try:
                    import imageio_ffmpeg
                    ff = imageio_ffmpeg.get_ffmpeg_exe()
                except Exception as exc:  # pragma: no cover
                    raise RuntimeError("MP4 export needs ffmpeg") from exc
            subprocess.run([ff, "-y", "-loglevel", "error", "-framerate", str(req.fps), "-i", str(tmp / "f%05d.png"),
                            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
                            "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", str(out)], check=True)
        shutil.rmtree(tmp, ignore_errors=True)
        return out
    raise ValueError(f"unsupported format {req.format}")


def _export_data(store: AtlasStore, req: ExportRequest, path: Path, fmt: str) -> Path:
    fc = export_territories(store, req.year, req.source, req.allow_research_only)
    res = fc["resolution"]
    feats = list(fc["features"])
    if "yellow_river" in req.layers:
        feats += yellow_river.course(store, req.year)["features"]["features"]
    meta = {"year": req.year, "year_label": format_year(req.year), "resolution": res,
            "sources": store.json("sources.json")["sources"],
            "display_convention": "historical (no retroactive modern borders)",
            "uncertainty_zh": "示意性重建，非测绘成果；控制类别依据数据源标注。"}
    if fmt == "geojson":
        path.write_text(json.dumps({"type": "FeatureCollection", "features": feats, "metadata": meta},
                                   ensure_ascii=False), encoding="utf-8")
    elif fmt == "topojson":
        import topojson as tp
        polys = [f for f in feats if f["geometry"] and "Polygon" in f["geometry"]["type"]]
        topo = tp.Topology({"type": "FeatureCollection", "features": polys}, prequantize=1e6, topology=True)
        d = json.loads(topo.to_json())
        d["metadata"] = meta
        path.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    else:
        keys = ["id", "source_id", "name_zh", "name_en", "polity_name_zh", "control_type", "valid_from", "valid_to",
                "area_km2", "confidence_level", "temporal_precision", "reconstruction_method", "style"]
        buf = io.StringIO()
        wr = csv.writer(buf)
        wr.writerow(["# " + json.dumps({k: meta[k] for k in ("year", "year_label", "uncertainty_zh")}, ensure_ascii=False)])
        wr.writerow(keys + ["centroid_lon", "centroid_lat"])
        for f in feats:
            p = f["properties"]
            c = shape(f["geometry"]).representative_point() if f["geometry"] else None
            wr.writerow([p.get(k) for k in keys] + ([round(c.x, 4), round(c.y, 4)] if c else ["", ""]))
        path.write_text(buf.getvalue(), encoding="utf-8-sig")
    return path
