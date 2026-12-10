"""Yellow River historical course reconstruction service.

Combines three things and keeps them visibly separate:

1. the curated *chronology* (events + course periods with citations),
2. whatever *digitised geometry* exists (Jiangshan schematic courses; Natural Earth modern),
3. explicit *conflicts* where the geometry does not match the chronology.

The service never draws, shifts or interpolates a channel.
"""
from __future__ import annotations

from shapely.geometry import LineString, MultiLineString, Point, mapping
from shapely.geometry.base import BaseGeometry
from shapely.ops import linemerge, unary_union

from ..gis.geometry import geodesic_length_km, haversine_km, to_albers
from ..services.store import AtlasStore, Feat
from ..temporal.calendar import format_year, in_interval

HUANG_KEYS = {"jiangshan": "Huang", "ne": "Huang"}


def periods(store: AtlasStore) -> list[dict]:
    return store.json("yellow_river_periods.json")["periods"]


def events(store: AtlasStore) -> list[dict]:
    return store.json("yellow_river_events.json")["events"]


def period_for(store: AtlasStore, year: int) -> dict | None:
    for p in periods(store):
        if in_interval(year, p["valid_from"], p["valid_to"]):
            return p
    return None


def _historical_courses(store: AtlasStore) -> list[Feat]:
    return [f for f in store.small("historical_hydro")
            if f.props.get("river_key") == "Huang" and f.props.get("layer") == "river"]


def _modern_courses(store: AtlasStore) -> list[Feat]:
    return [f for f in store.small("ref_rivers") if f.props.get("river_key") == "Huang"]


def _lines(geom: BaseGeometry) -> list[LineString]:
    if geom is None:
        return []
    if isinstance(geom, LineString):
        return [geom]
    if isinstance(geom, MultiLineString):
        return list(geom.geoms)
    return []


def mouth_of(geom: BaseGeometry) -> Point | None:
    """Downstream end of a lower-course line = the endpoint lying furthest east (towards the sea)."""
    ends = []
    for ln in _lines(geom):
        ends += [Point(ln.coords[0]), Point(ln.coords[-1])]
    if not ends:
        return None
    return max(ends, key=lambda p: p.x)


def _feature(f: Feat, style: str, extra: dict | None = None) -> dict:
    props = {k: f.props.get(k) for k in (
        "id", "source_id", "name_zh", "name_en", "rank", "channel_type", "valid_from", "valid_to",
        "temporal_precision", "spatial_precision", "confidence_level", "reconstruction_method", "length_km", "notes")}
    props["style"] = style
    if extra:
        props.update(extra)
    return {"type": "Feature", "id": f.props.get("id"), "geometry": mapping(f.geom), "properties": props}


def course(store: AtlasStore, year: int, include_modern: bool = True, include_abandoned: bool = True) -> dict:
    per = period_for(store, year)
    status = (per or {}).get("geometry", {}).get("status", "unavailable")
    style_override = (per or {}).get("geometry", {}).get("style_existing_as")
    hist = _historical_courses(store)
    current = [f for f in hist if in_interval(year, f.valid_from, f.valid_to)]
    abandoned = [f for f in hist if f.valid_to is not None and f.valid_to <= year]
    feats: list[dict] = []
    conflicts: list[dict] = []
    if per and per["geometry"].get("note_zh") and status in ("schematic_mismatch", "unavailable", "modern_proxy"):
        conflicts.append({"kind": status, "message_zh": per["geometry"]["note_zh"]})

    for f in current:
        style = "historical_current" if (f.props.get("rank") or 1) == 1 else "historical_branch"
        if style_override == "abandoned":
            style = "abandoned_temporarily"
        feats.append(_feature(f, style, {"matches_period": status == "schematic_match"}))
        # Course-change events the geometry may not reflect. When the curated period table says the
        # geometry matches the current period, only changes *inside* that period are suspicious;
        # otherwise every change since the geometry's start year is listed.
        g_from = f.valid_from if f.valid_from is not None else -99999
        trusted = status in ("schematic_match", "modern_proxy") and per is not None
        lo = per["valid_from"] if trusted else g_from
        for ev in events(store):
            if not ev.get("course_change") or ev["type"] == "engineering":
                continue
            if lo < ev["year"] <= year and not (trusted and per.get("starts_with_event") == ev["id"]):
                msg = (f"示意河道始于{format_year(g_from) if g_from > -99999 else '早期'}，但{format_year(ev['year'])}"
                       f"发生“{ev['name_zh']}”，该河道可能已不代表{format_year(year)}的主流")
                if not any(c.get("event_id") == ev["id"] for c in conflicts):
                    conflicts.append({"kind": "geometry_predates_event", "event_id": ev["id"], "message_zh": msg})
    if include_abandoned:
        for f in abandoned:
            feats.append(_feature(f, "historical_abandoned"))
    if include_modern:
        for f in _modern_courses(store):
            feats.append(_feature(f, "modern_reference", {"is_modern_reference": True}))

    mouths = []
    main = [f for f in current if (f.props.get("rank") or 1) == 1]
    for f in main:
        m = mouth_of(f.geom)
        if m is not None:
            mouths.append({"lon": round(m.x, 3), "lat": round(m.y, 3), "source_id": f.props["source_id"],
                           "feature_id": f.props["id"], "method": "derived: easternmost endpoint of schematic main line",
                           "style": "abandoned_temporarily" if style_override == "abandoned" else "current"})
    if not main and status == "modern_proxy":
        for f in _modern_courses(store):
            m = mouth_of(f.geom)
            if m is not None:
                mouths.append({"lon": round(m.x, 3), "lat": round(m.y, 3), "source_id": "ne",
                               "feature_id": f.props["id"], "method": "derived: modern Natural Earth line endpoint",
                               "style": "modern_proxy"})
                break
    evs = [e for e in events(store) if e["year"] <= year]
    return {
        "year": year,
        "period": per,
        "geometry_status": status if current or status == "unavailable" else "unavailable",
        "features": {"type": "FeatureCollection", "features": feats},
        "mouths": mouths,
        "events_so_far": [e["id"] for e in evs],
        "current_period_events": [e for e in events(store) if per and in_interval(e["year"], per["valid_from"], per["valid_to"])],
        "conflicts": conflicts,
        "legend": {
            "historical_current": "当前历史河道（示意，蓝色实线）",
            "historical_branch": "分流河道（示意）",
            "historical_abandoned": "历史废弃河道（浅蓝虚线）",
            "abandoned_temporarily": "断流/暂时废弃河道",
            "modern_reference": "现代参考河道（灰蓝虚线）",
        },
    }


def _main_geom(c: dict) -> BaseGeometry | None:
    from shapely.geometry import shape
    geoms = [shape(f["geometry"]) for f in c["features"]["features"]
             if f["properties"]["style"] in ("historical_current", "abandoned_temporarily")]
    if not geoms and c["geometry_status"] == "modern_proxy":
        geoms = [shape(f["geometry"]) for f in c["features"]["features"] if f["properties"]["style"] == "modern_reference"]
    if not geoms:
        return None
    u = unary_union(geoms)
    return linemerge(u) if u.geom_type == "MultiLineString" else u


def line_metrics(a: BaseGeometry, b: BaseGeometry, buffer_km: float = 10.0) -> dict:
    """Comparison metrics for linear features (not polygon IoU)."""
    pa, pb = to_albers(a), to_albers(b)
    ba, bb = pa.buffer(buffer_km * 1000), pb.buffer(buffer_km * 1000)
    inter = ba.intersection(bb).area
    union = ba.union(bb).area
    return {
        "length_a_km": round(geodesic_length_km(a), 1),
        "length_b_km": round(geodesic_length_km(b), 1),
        "hausdorff_km": round(pa.hausdorff_distance(pb) / 1000, 1),
        "mean_distance_a_to_b_km": round(_mean_dist(pa, pb) / 1000, 1),
        "buffer_km": buffer_km,
        "buffer_overlap_ratio": round(inter / union, 3) if union else None,
    }


def _mean_dist(a: BaseGeometry, b: BaseGeometry, n: int = 200) -> float:
    total = a.length
    if total == 0:
        return 0.0
    pts = [a.interpolate(total * i / (n - 1)) for i in range(n)]
    return sum(p.distance(b) for p in pts) / n


def compare(store: AtlasStore, year_a: int, year_b: int) -> dict:
    ca, cb = course(store, year_a, include_abandoned=False), course(store, year_b, include_abandoned=False)
    ga, gb = _main_geom(ca), _main_geom(cb)
    keep = ("historical_current", "historical_branch", "abandoned_temporarily")
    ids_a = {f["id"] for f in ca["features"]["features"] if f["properties"]["style"] in keep}
    ids_b = {f["id"] for f in cb["features"]["features"] if f["properties"]["style"] in keep}
    out = {
        "year_a": year_a, "year_b": year_b,
        "period_a": ca["period"], "period_b": cb["period"],
        "course_a": ca, "course_b": cb,
        "same_geometry": bool(ids_a) and ids_a == ids_b,
        "events_between": [e for e in events(store) if min(year_a, year_b) < e["year"] <= max(year_a, year_b)],
        "metrics": None,
        "notes_zh": [],
    }
    if out["same_geometry"]:
        out["notes_zh"].append("两个年份使用同一条示意河道断面；期间的变化（如有）无法由现有几何表示，请参考事件列表。")
    unavailable = [y for y, c in ((year_a, ca), (year_b, cb)) if c["geometry_status"] == "unavailable"]
    for y in unavailable:
        out["notes_zh"].append(f"{format_year(y)}主流所在河道没有数字化几何（只保留断流河道），不计算几何指标。")
    if ga is not None and gb is not None and not out["same_geometry"] and not unavailable:
        out["metrics"] = line_metrics(ga, gb)
        ma, mb = (ca["mouths"] or [None])[0], (cb["mouths"] or [None])[0]
        if ma and mb:
            out["metrics"]["mouth_shift_km"] = round(haversine_km(ma["lon"], ma["lat"], mb["lon"], mb["lat"]), 1)
        out["notes_zh"].append("示意河道覆盖的河段范围不同，长度与距离指标只用于粗略比较。")
    elif (ga is None or gb is None) and not unavailable:
        out["notes_zh"].append("至少一个年份没有可用的河道几何，无法计算几何指标。")
    return out


def all_courses(store: AtlasStore) -> dict:
    feats = [_feature(f, "historical_course") for f in _historical_courses(store)]
    feats += [_feature(f, "modern_reference", {"is_modern_reference": True}) for f in _modern_courses(store)]
    stats = []
    for f in _historical_courses(store):
        m = mouth_of(f.geom)
        stats.append({"id": f.props["id"], "valid_from": f.valid_from, "valid_to": f.valid_to,
                      "rank": f.props.get("rank"), "length_km": f.props.get("length_km"),
                      "mouth": {"lon": round(m.x, 3), "lat": round(m.y, 3)} if m else None})
    return {"periods": periods(store), "features": {"type": "FeatureCollection", "features": feats},
            "statistics": stats,
            "statistics_note_zh": "长度为示意线的测地长度；各期示意线覆盖的河段范围不同（多数只画下游），不可视为河道全长。"}
