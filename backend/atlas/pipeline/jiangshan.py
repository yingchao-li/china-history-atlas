"""Adapter for the Jiangshan Atlas (江山时序, DeanChensj/jiangshan-map, GPL-3.0).

The atlas ships its data as JavaScript bundles. They are parsed here *as data*
(JSON literals + a VLQ coordinate codec) — no third-party code is executed.

Imported layers
---------------
* polities (政权轮廓) per phase snapshot            → territory
* regions (一级政区: 道/路/省/刺史部 …)              → admin_region
* historical hydrology with appear/vanish years     → river / lake / paleo_sea
* corridors (长城、运河、道路、海路) with spans       → wall / canal / route
* milestones (大事) + per-record bibliography       → event
* settlements (城邑, 都城 capitalPeriods)            → city

NOT imported: the prefecture layer (郡/州/府), which the upstream project
documents as derived from CHGIS V6 / Hartwell (academic use only, no redistribution).
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator

from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon

from ..gis.geometry import geodesic_area_km2, geodesic_length_km, make_valid_linear, make_valid_polygonal
from ..models.enums import ControlType, LayerKind
from ..temporal.calendar import next_year
from .common import RAW, decode_vlq_ring, feature, js_literal, read_json, stable_id

SOURCE_ID = "jiangshan"
BASE = RAW / SOURCE_ID

ROLE_TO_CONTROL = {
    # The source distinguishes the ruling dynasty's core outline from its protectorates.
    "main": ControlType.DIRECT,
    "protectorate": ControlType.MILITARY,
    # Independent neighbours / rivals: the source says nothing about the internal nature
    # of their control, so it is recorded as unknown (never guessed).
    "rival": ControlType.UNKNOWN,
    "neighbor": ControlType.UNKNOWN,
}

# Name-based refinement for features the source marks as "protectorate". Only explicit
# institutional terms in the source's own label are used; everything else stays MILITARY.
NAME_RULES = [
    ("破敌", ControlType.UNKNOWN, "campaign area named in source label – not a territorial administration"),
    ("自治", ControlType.DISPUTED, "label marks autonomy / contested status"),
    ("羁縻", ControlType.JIMI, "label contains 羁縻"),
    ("册封", ControlType.VASSAL, "label contains 册封 (investiture of a local ruler)"),
    ("内附", ControlType.INDIRECT, "label contains 内附 (submitted group governing itself)"),
    ("归义军", ControlType.INDIRECT, "local military regime nominally under the dynasty"),
    ("驻藏大臣", ControlType.INDIRECT, "Amban supervision of the local government"),
    ("布政", ControlType.DIRECT, "label contains 布政司 (regular province)"),
    ("四郡", ControlType.DIRECT, "label names regular commanderies (郡)"),
    ("都护", ControlType.MILITARY, "label contains 都护"),
    ("长史府", ControlType.MILITARY, "label contains 长史府"),
    ("都督府", ControlType.MILITARY, "label contains 都督府"),
    ("都司", ControlType.MILITARY, "label contains 都司 (Ming military commandery)"),
    ("卫", ControlType.MILITARY, "label contains 卫 (Ming guard)"),
]


def refine_control(title: str | None, role: str) -> tuple[ControlType, str]:
    base = ROLE_TO_CONTROL.get(role, ControlType.UNKNOWN)
    if role != "protectorate" or not title:
        return base, (f"source role '{role}'" if role == "main" else "not stated by source")
    for kw, ct, why in NAME_RULES:
        if kw in title:
            return ct, f"source role 'protectorate'; {why}"
    return base, "source role 'protectorate' (no more specific term in label)"


SPATIAL_PRECISION = "schematic, 0.01° vertices; hand-drawn against historical texts (not surveyed)"
METHOD = "jiangshan: hand-drawn schematic reconstruction (per-feature source not recorded upstream)"


@dataclass
class Bundle:
    snapshots: dict[str, Any]
    rings: list[str]
    feats: list[dict]
    dynasties: list[dict]
    corridors: list[dict]
    hydro: dict[str, list]
    en: dict[str, Any]
    bibliography: dict[str, Any]
    works: dict[str, Any]


def load(base: Path = BASE) -> Bundle:
    snaps_js = (base / "js/atlas_snapshots.js").read_text(encoding="utf-8")
    d = js_literal(snaps_js, "const D =")
    map_js = (base / "js/map_data.js").read_text(encoding="utf-8")
    geo_js = (base / "js/china_geo_data.js").read_text(encoding="utf-8")
    en = {}
    i18n = base / "js/i18n_dict.js"
    if i18n.exists():
        en = js_literal(i18n.read_text(encoding="utf-8"), "window.EN_LOCALE =")
    hydro = {k: js_literal(geo_js, f"const {k} =") for k in ("HR", "HL", "HT", "PS")}
    bib: dict[str, Any] = {}
    works: dict[str, Any] = {}
    src_dir = base / "data/sources"
    if src_dir.exists():
        for p in sorted(src_dir.glob("*.json")):
            if p.name == "works.json":
                works = read_json(p)
            elif p.name != "baseline.json":
                bib.update(read_json(p))
    return Bundle(
        snapshots=d["d"], rings=d["r"], feats=d["f"],
        dynasties=js_literal(map_js, "window.DYNASTY_DATA ="),
        corridors=js_literal(map_js, "window.CORRIDOR_DATA ="),
        hydro=hydro, en=en, bibliography=bib, works=works,
    )


def _en(b: Bundle, zh: str | None) -> str | None:
    if not zh:
        return None
    return (b.en.get("dict") or {}).get(zh)


def _shape(b: Bundle, raw: dict):
    sh = raw.get("shape") or {}
    if "_p" in sh:
        rings = [decode_vlq_ring(b.rings[i]) for i in sh["_p"]]
        rings = [r for r in rings if len(r) >= 3]
        if not rings:
            return None
        return make_valid_polygonal(Polygon(rings[0], rings[1:]))
    if "_m" in sh:
        polys = []
        for part in sh["_m"]:
            rings = [decode_vlq_ring(b.rings[i]) for i in part]
            rings = [r for r in rings if len(r) >= 3]
            if rings:
                polys.append(Polygon(rings[0], rings[1:]))
        return make_valid_polygonal(MultiPolygon(polys)) if polys else None
    return None


def phase_intervals(b: Bundle) -> list[dict]:
    """[{dynasty, snapshot, valid_from, valid_to, caption}] in chronological order (half-open)."""
    out = []
    for dyn in b.dynasties:
        phases = dyn.get("phases")
        if not phases:
            continue
        start = dyn["fromYear"]
        for ph in phases:
            out.append({
                "dynasty_key": dyn["key"], "dynasty_zh": dyn["title"],
                "snapshot": ph["snap"], "valid_from": start, "valid_to": ph["until"],
                "caption": ph.get("overview"),
            })
            start = ph["until"]
    return out


def dynasty_periods(b: Bundle) -> list[dict]:
    en_dyn = (b.en.get("dynasties") or {})
    out = []
    for d in b.dynasties:
        en = en_dyn.get(d["key"]) if isinstance(en_dyn, dict) else None
        out.append({
            "key": d["key"], "name_zh": d["title"],
            "name_en": (en.get("title") if isinstance(en, dict) else None),
            "valid_from": d["fromYear"], "valid_to": d["toYear"], "seat": d.get("seat"),
            "summary_zh": d.get("summary"), "source_id": SOURCE_ID,
        })
    return out


def territories(b: Bundle) -> Iterator[dict]:
    for ph in phase_intervals(b):
        snap = b.snapshots[ph["snapshot"]]
        pols = snap.get("polities", []) if isinstance(snap, dict) else []
        main_title = None
        for idx in pols:
            if b.feats[idx].get("role") == "main":
                main_title = b.feats[idx].get("title")
                break
        for idx in pols:
            raw = b.feats[idx]
            geom = _shape(b, raw)
            if geom is None:
                continue
            role = raw.get("role") or "neighbor"
            control, basis = refine_control(raw.get("title"), role)
            title = raw.get("title")
            parent = main_title if role == "protectorate" else None
            polity_zh = parent or title
            yield feature(geom, {
                "id": f"js-{ph['snapshot']}-{idx}",
                "layer": LayerKind.TERRITORY.value,
                "source_id": SOURCE_ID,
                "snapshot_id": ph["snapshot"],
                "name_zh": title, "name_en": _en(b, title),
                "polity_name_zh": polity_zh, "polity_name_en": _en(b, polity_zh),
                "parent_polity_zh": parent,
                "role_raw": role,
                "control_type": control.value,
                "control_basis": basis,
                "is_main": role == "main",
                "color": raw.get("tint"),
                "anchor": raw.get("anchor"),
                "valid_from": ph["valid_from"], "valid_to": ph["valid_to"],
                "data_year": None,
                "temporal_precision": "phase",
                "spatial_precision": SPATIAL_PRECISION,
                "confidence_level": "low" if role in ("neighbor",) else "medium",
                "reconstruction_method": METHOD,
                "phase_caption_zh": ph["caption"],
                "dynasty_key": ph["dynasty_key"],
                "area_km2": round(geodesic_area_km2(geom), 1),
                "notes": "Upstream: 'Approximate boundaries, not surveyed borders'.",
            })


def admin_regions(b: Bundle) -> Iterator[dict]:
    for ph in phase_intervals(b):
        snap = b.snapshots[ph["snapshot"]]
        regs = snap.get("regions", []) if isinstance(snap, dict) else []
        for idx in regs:
            raw = b.feats[idx]
            geom = _shape(b, raw)
            if geom is None:
                continue
            title = raw.get("title")
            yield feature(geom, {
                "id": f"js-{ph['snapshot']}-r{idx}",
                "layer": LayerKind.ADMIN_REGION.value,
                "source_id": SOURCE_ID, "snapshot_id": ph["snapshot"],
                "name_zh": title, "name_en": _en(b, title),
                "category_zh": raw.get("category"),
                "valid_from": ph["valid_from"], "valid_to": ph["valid_to"],
                "temporal_precision": "phase",
                "spatial_precision": SPATIAL_PRECISION,
                "confidence_level": "low",
                "reconstruction_method": "jiangshan: first-level divisions drawn by hand from historical texts",
                "notes": "First-level divisions mostly do not share boundaries with prefecture data.",
                "dynasty_key": ph["dynasty_key"],
            })


RIVER_NAMES = {
    "Huang": ("黄河", "Yellow River"), "Huai": ("淮河", "Huai River"), "Hai": ("海河", "Hai River"),
    "Ji": ("济水", "Ji River"), "Si": ("泗水", "Si River"), "Feihuang": ("废黄河", "Abandoned Yellow River course"),
}
LAKE_NAMES = {
    "Hongze Hu": "洪泽湖", "Weishan Hu": "微山湖", "Lop Nur": "罗布泊", "Juye Ze": "巨野泽", "Yunmeng Ze": "云梦泽",
}
PALEO_NAMES = {
    "Bohai & Yellow R. Delta": "渤海湾与黄河三角洲古海域",
    "East China Coast & Yangtze Estuary": "苏北海岸与长江口古海域",
    "Pearl River Delta": "珠江三角洲古海域", "Pearl River Estuary": "珠江口古海域",
    "Tainan Taijiang Inner Sea": "台南台江内海",
}


def historical_hydrology(b: Bundle) -> Iterator[dict]:
    """Only records carrying appear/vanish years (historical courses); modern rivers come from Natural Earth."""
    for i, r in enumerate(b.hydro["HR"]):
        if "a" not in r and "v" not in r:
            continue
        lines = [LineString(decode_vlq_ring(s)) for s in r["l"]]
        lines = [ln for ln in lines if len(ln.coords) >= 2]
        if not lines:
            continue
        geom = make_valid_linear(MultiLineString(lines) if len(lines) > 1 else lines[0])
        zh, en = RIVER_NAMES.get(r["n"], (r["n"] or "未命名河段", r["n"] or "Unnamed reach"))
        yield feature(geom, {
            "id": f"js-river-{i}", "layer": LayerKind.RIVER.value, "source_id": SOURCE_ID,
            "name_zh": zh, "name_en": en, "river_key": r["n"], "rank": r.get("k"),
            "channel_type": "main" if r.get("k") == 1 else "branch",
            "valid_from": r.get("a"), "valid_to": r.get("v"),
            "temporal_precision": "period",
            "spatial_precision": "schematic line (~0.01°), single line per period",
            "confidence_level": "low",
            "reconstruction_method": "jiangshan: schematic historical course; per-feature source not recorded",
            "length_km": round(geodesic_length_km(geom), 1),
            "notes": "Period boundaries follow the upstream atlas and may differ from the curated event chronology.",
        })
    for i, l in enumerate(b.hydro["HL"]):
        if "a" not in l and "v" not in l:
            continue
        rings = [decode_vlq_ring(s) for s in l["r"]]
        geom = make_valid_polygonal(Polygon(rings[0], rings[1:])) if rings and len(rings[0]) >= 3 else None
        if geom is None:
            continue
        yield feature(geom, {
            "id": f"js-lake-{i}", "layer": LayerKind.LAKE.value, "source_id": SOURCE_ID,
            "name_zh": LAKE_NAMES.get(l["n"], l["n"]), "name_en": l["n"],
            "valid_from": l.get("a"), "valid_to": l.get("v"),
            "temporal_precision": "period",
            "spatial_precision": "schematic polygon; extent of ancient lakes is debated",
            "confidence_level": "low",
            "reconstruction_method": "jiangshan: schematic historical lake extent",
            "area_km2": round(geodesic_area_km2(geom), 1),
            "notes": "Extent and definition of ancient lakes (e.g. 云梦泽) are contested; outline is illustrative.",
        })
    for i, p in enumerate(b.hydro["PS"]):
        polys = []
        for poly in p["p"]:
            rings = [decode_vlq_ring(s) for s in poly]
            if rings and len(rings[0]) >= 3:
                polys.append(Polygon(rings[0], rings[1:]))
        geom = make_valid_polygonal(MultiPolygon(polys)) if polys else None
        if geom is None:
            continue
        base = p["n"].split(" (")[0]
        yield feature(geom, {
            "id": f"js-paleosea-{i}", "layer": LayerKind.PALEO_SEA.value, "source_id": SOURCE_ID,
            "name_zh": PALEO_NAMES.get(base, base), "name_en": p["n"],
            "valid_from": p.get("a"), "valid_to": p.get("v"),
            "temporal_precision": "period",
            "spatial_precision": "schematic polygon of former sea area (now land)",
            "confidence_level": "low",
            "reconstruction_method": "jiangshan: schematic palaeo-coastline / former sea area",
            "notes": "Represents sea that has since become land; the shoreline is its landward edge.",
        })


CORRIDOR_LAYER = {"wall": LayerKind.WALL, "canal": LayerKind.CANAL}


def corridors(b: Bundle) -> Iterator[dict]:
    en_c = b.en.get("corridors") or {}
    for c in b.corridors:
        segs = [LineString(s) for s in c.get("segments", []) if len(s) >= 2]
        if not segs:
            continue
        geom = MultiLineString(segs) if len(segs) > 1 else segs[0]
        span = c.get("span") or [None, None]
        kind = c.get("kind")
        en = en_c.get(c["key"]) or [None, None]
        # span is inclusive [first, last] year shown upstream → half-open
        vf = span[0]
        vt = next_year(span[1]) if span[1] is not None and span[1] < 9999 else None
        yield feature(geom, {
            "id": f"js-corridor-{c['key']}", "layer": CORRIDOR_LAYER.get(kind, LayerKind.ROUTE).value,
            "source_id": SOURCE_ID, "corridor_kind": kind,
            "name_zh": c.get("title"), "name_en": en[0] if isinstance(en, list) else None,
            "summary_zh": c.get("summary"), "summary_en": en[1] if isinstance(en, list) and len(en) > 1 else None,
            "valid_from": vf, "valid_to": vt,
            "temporal_precision": "period",
            "spatial_precision": "schematic polyline",
            "confidence_level": "low",
            "reconstruction_method": "jiangshan: schematic route drawn from historical texts",
            "length_km": round(geodesic_length_km(geom), 1),
            "notes": "Construction/abandonment within the span is not modelled segment by segment.",
        })


def _citations(b: Bundle, key: str) -> list[dict]:
    out = []
    for ref in b.bibliography.get(key, []):
        w = b.works.get(ref.get("w"), {})
        out.append({"work_zh": w.get("zh"), "work_en": w.get("en"), "kind": w.get("kind"),
                    "loc": ref.get("loc"), "url": ref.get("url") or w.get("url"), "note": ref.get("note")})
    return out


def events(b: Bundle) -> Iterator[dict]:
    en_m = b.en.get("milestones") or {}
    for d in b.dynasties:
        seen: dict[int, int] = {}
        for m in d.get("milestones", []):
            y = m["year"]
            n = seen.get(y, 0)
            seen[y] = n + 1
            key = f"milestone:{d['key']}:{y}" + (f"-{n + 1}" if n else "")
            coord = m.get("coord")
            geom = Point(coord) if coord else None
            en = None
            if isinstance(en_m, dict):
                v = en_m.get(d["key"]) or {}
                if isinstance(v, dict):
                    en = v.get(str(y))
            cites = _citations(b, key)
            yield feature(geom, {
                "id": f"js-ev-{d['key']}-{y}-{n}", "layer": LayerKind.EVENT.value, "source_id": SOURCE_ID,
                "name_zh": m.get("headline"), "name_en": en if isinstance(en, str) else None,
                "site_zh": m.get("site"), "event_year": y, "dynasty_key": d["key"],
                "valid_from": y, "valid_to": next_year(y),
                "category": "political",
                "temporal_precision": "year",
                "spatial_precision": "representative point of the site (approximate)",
                "confidence_level": "medium" if cites else "low",
                "reconstruction_method": "jiangshan: curated milestone",
                "citations": cites,
                "notes": None if cites else "No per-record citation upstream yet.",
            })


def cities(b: Bundle) -> Iterator[dict]:
    for d in b.dynasties:
        for i, s in enumerate(d.get("settlements", [])):
            coord = s.get("coord")
            if not coord:
                continue
            vf = s.get("appear", d["fromYear"])
            vt = s.get("vanish", d["toYear"])
            if vf >= vt:
                continue
            yield feature(Point(coord), {
                "id": f"js-city-{d['key']}-{i}", "layer": LayerKind.CITY.value, "source_id": SOURCE_ID,
                "name_zh": s.get("ancient"), "name_en": _en(b, s.get("ancient")),
                "modern_name_zh": s.get("modern"), "tier": s.get("tier"),
                "is_capital": bool(s.get("isCapital")),
                "capital_periods": s.get("capitalPeriods") or [],
                "aliases": s.get("aliases") or [], "remark_zh": s.get("remark"),
                "dynasty_key": d["key"],
                "valid_from": vf, "valid_to": vt,
                "temporal_precision": "period",
                "spatial_precision": "modern city location used for historical seat (approximate)",
                "confidence_level": "medium",
                "reconstruction_method": "jiangshan: settlement list per period",
                "notes": None,
            })
