"""Application services used by the API (map assembly, polities, statistics, events, modern map)."""
from __future__ import annotations

from collections import defaultdict
from typing import Any

import shapely
from shapely.geometry import mapping, shape

from ..config import RESEARCH_ONLY_SOURCES, settings
from ..gis.compare import polygon_metrics
from ..gis.geometry import geodesic_area_km2
from ..models.enums import COUNTS_AS_DIRECT, COUNTS_AS_INFLUENCE, CONTROL_LABELS_ZH, ControlType
from ..temporal.calendar import MAX_YEAR, MIN_YEAR, count_years, format_year, in_interval, validate_year
from ..models.hb_labels import join_notes
from .polities import canonical_key, label_ranges, periods
from .store import AtlasStore, Feat, Resolution, filter_bbox, to_fc

TERRITORY_PROPS = {
    "id", "source_id", "snapshot_id", "name_zh", "name_en", "polity_name_zh", "polity_name_en",
    "parent_polity_zh", "role_raw", "control_type", "control_basis", "is_main", "color", "valid_from",
    "valid_to", "data_year", "temporal_precision", "spatial_precision", "confidence_level",
    "reconstruction_method", "area_km2", "label_issue", "labels_in_patch", "polity_assignment", "notes",
    "border_precision", "anchor", "redistributable", "label", "label_corrected_from", "stale", "stale_note_zh",
    "stale_since", "stale_kind",
}
CONTROL_VALUES = {c.value for c in ControlType}


def source_catalog(store: AtlasStore) -> list[dict]:
    reg = store.json("sources.json")["sources"]
    have = set(store.sources_with("territory"))
    out = []
    for s in reg:
        s = dict(s)
        s["has_territories"] = s["id"] in have
        s["research_only"] = s["id"] in RESEARCH_ONLY_SOURCES
        if s["id"] in have:
            r = store.query("SELECT MIN(valid_from) a, MAX(valid_to) b, COUNT(*) n FROM snapshots "
                            "WHERE source_id=? AND layer='territory'", (s["id"],))[0]
            s["territory_snapshots"] = r["n"]
            s["territory_range"] = [r["a"], r["b"]]
        out.append(s)
    return out


def years_info(store: AtlasStore) -> dict:
    return {
        "min_year": MIN_YEAR, "max_year": MAX_YEAR, "count": count_years(), "has_year_zero": False,
        "convention": "historical years; -221 = 221 BCE; 1 BCE is followed by 1 CE; intervals are [from, to)",
        "modern_from_year": settings.modern_from_year,
        "periods": store.json("periods.json")["periods"],
        "sources": [s["id"] for s in source_catalog(store) if s["has_territories"]],
        "auto_sources": list(settings.auto_sources),
    }


def resolve(store: AtlasStore, year: int, source: str = "auto", layer: str = "territory") -> Resolution:
    validate_year(year)
    if source == "auto":
        return store.resolve_auto(year, layer)
    if source in RESEARCH_ONLY_SOURCES and not settings.enable_research_only:
        return Resolution(year, source, layer, None, None, None, None, "unavailable", None, None, None,
                          "research-only source disabled (ATLAS_ENABLE_RESEARCH_ONLY=0)", True)
    return store.resolve(source, year, layer)


NOMINAL_YEARS = 12  # a single-year snapshot stands for "about that year": a polity founded or ended a few years off counts


def for_year(store: AtlasStore, feats: list[Feat], res: Resolution, year: int) -> list[Feat]:
    """Flag polities that a single-year snapshot shows although they do not exist in `year`.

    Snapshot sources (historical-basemaps) reuse one nominal year until the next snapshot, e.g. 600 → 699, and a
    snapshot can also be off by a few years at its own date (汉赵 drawn for 300, founded 304). Such a feature gets
    ``stale`` and a note; the geometry is kept (it is the best this source has) and the map draws it as outdated.
    Labels whose meaning near the data year is unknown or ambiguous (homonyms such as the state 秦, 刘宋, or peoples
    such as 回鹘诸部) are left alone.
    """
    dy = res.data_year
    if dy is None:
        return _check_interval(store, feats, res)
    out = []
    for f in feats:
        f = _successor(f, dy, year)
        lab = f.props.get("polity_name_zh") or f.props.get("name_zh")
        ranges = label_ranges(store, lab)
        if not ranges or any(a <= year <= b for a, b in ranges):
            out.append(f)
            continue
        near = [r for r in ranges if r[0] - NOMINAL_YEARS <= dy <= r[1] + NOMINAL_YEARS]
        p = dict(f.props)
        p["stale"] = True
        if not near:
            # the source's label does not fit its own snapshot year either (e.g. Sasanian Empire drawn for 700)
            span = "、".join(f"{fmt_year(a)}—{fmt_year(b)}" for a, b in ranges)
            p["stale_kind"] = "mislabelled"
            p["stale_note_zh"] = f"原数据标注有误：{lab}存续于{span}，与{fmt_year(dy)}断面不符"
            out.append(Feat(p, f.geom))
            continue
        end = max(b for _, b in near)
        start = min(a for a, _ in near)
        snap = f"{fmt_year(dy)}断面" if year == dy else f"沿用{fmt_year(dy)}断面"
        if year > end:
            p["stale_kind"] = "ended"
            p["stale_since"] = end
            p["stale_note_zh"] = f"{lab}已于{fmt_year(end)}终结，{fmt_year(year)}不存在（{snap}）"
        else:
            p["stale_kind"] = "not_yet"
            p["stale_note_zh"] = f"{lab}{fmt_year(start)}才建立，{fmt_year(year)}尚不存在（{snap}）"
        out.append(Feat(p, f.geom))
    return out


# Dynasty names that are never homonyms in the sources (unlike 秦, 魏, 宋, 晋, 周, 唐 …, which also name
# Warring-States states, Southern dynasties or Five-Dynasties regimes)
UNAMBIGUOUS = {"新", "西汉", "东汉", "西晋", "东晋", "北魏", "隋", "武周", "辽", "北宋", "南宋", "西夏", "金", "元",
               "明", "南明", "北元", "后金", "清"}


def _check_interval(store: AtlasStore, feats: list[Feat], res: Resolution) -> list[Feat]:
    """Interval sources (江山时序 phases, Toolbay years): flag an unambiguous dynasty name outside its own dates."""
    if res.valid_from is None or res.valid_to is None:
        return feats
    lo, hi = res.valid_from - 1, res.valid_to  # one year of slack for transition years
    out = []
    for f in feats:
        lab = f.props.get("polity_name_zh") or f.props.get("name_zh")
        ranges = label_ranges(store, lab) if lab in UNAMBIGUOUS else []
        if not ranges or any(a <= hi and lo <= b for a, b in ranges):
            out.append(f)
            continue
        p = dict(f.props)
        p["stale"] = True
        p["stale_kind"] = "mislabelled"
        span = "、".join(f"{fmt_year(a)}—{fmt_year(b)}" for a, b in ranges)
        p["stale_note_zh"] = f"数据源标注与时间不符：{lab}存续于{span}"
        out.append(Feat(p, f.geom))
    return out


# The same country under a new government: the outline of an older snapshot still stands, only the name changes.
SUCCESSORS = {"中华民国": (1949, "中国", "1949年中华人民共和国成立，此为{dy}断面沿用；疆域图形未更新")}


def _successor(f: Feat, dy: int, year: int) -> Feat:
    hit = [k for k in ("name_zh", "polity_name_zh", "parent_polity_zh") if f.props.get(k) in SUCCESSORS]
    if not hit:
        return f
    since, new, note = SUCCESSORS[f.props[hit[0]]]
    if not (dy < since <= year):
        return f
    p = dict(f.props)
    for k in hit:
        p[k] = new
    note = note.format(dy=fmt_year(dy))
    p["label_issue"] = join_notes([p.get("label_issue"), note])
    return Feat(p, f.geom)


def fmt_year(y: int) -> str:
    return f"前{-y}年" if y < 0 else f"{y}年"


def territories(store: AtlasStore, year: int, source: str = "auto", bbox=None, zoom=None,
                control_types: set[str] | None = None) -> dict:
    res = resolve(store, year, source)
    feats = for_year(store, store.snapshot_features(res), res, year)
    if control_types:
        feats = [f for f in feats if f.props.get("control_type") in control_types]
    feats = filter_bbox(feats, bbox)
    return to_fc(feats, zoom, TERRITORY_PROPS, {"resolution": res.as_dict()})


def admin_regions(store: AtlasStore, year: int, source: str = "jiangshan", bbox=None, zoom=None) -> dict:
    res = resolve(store, year, "jiangshan" if source == "auto" else source, layer="admin_region")
    feats = filter_bbox(store.snapshot_features(res), bbox)
    return to_fc(feats, zoom, None, {"resolution": res.as_dict()})


def _layer_fc(store: AtlasStore, name: str, year: int | None, bbox=None, zoom=None, extra=None) -> dict:
    feats = filter_bbox(store.small_at(name, year), bbox)
    meta = {"layer": name, "year": year, "availability": "available" if store.small(name) else "unavailable"}
    if extra:
        meta.update(extra)
    return to_fc(feats, zoom, None, meta)


def rivers(store: AtlasStore, year: int, bbox=None, zoom=None, include_modern: bool = True) -> dict:
    hist = [f for f in store.small_at("historical_hydro", year) if f.props["layer"] == "river"]
    hist = filter_bbox(hist, bbox)
    out = to_fc(hist, zoom, None, {
        "layer": "rivers", "year": year,
        "note_zh": "历史河道为江山时序示意线（低置信度）；除此之外的河流仅有现代参考数据（Natural Earth），不代表历史河道。",
    })
    if include_modern:
        out["modern_reference"] = to_fc(filter_bbox(store.small("ref_rivers"), bbox), zoom, None,
                                        {"is_modern_reference": True})
    return out


def lakes(store: AtlasStore, year: int, bbox=None, zoom=None, include_modern: bool = True) -> dict:
    hist = filter_bbox([f for f in store.small_at("historical_hydro", year) if f.props["layer"] == "lake"], bbox)
    gone = [f for f in store.small("historical_hydro") if f.props["layer"] == "lake"
            and f.valid_to is not None and f.valid_to <= year]
    out = to_fc(hist, zoom, None, {"layer": "lakes", "year": year,
                                   "vanished_zh": [f.props["name_zh"] for f in gone],
                                   "note_zh": "古湖范围为示意（云梦泽等定义有争议）；现代湖泊仅作参考。"})
    if include_modern:
        out["modern_reference"] = to_fc(filter_bbox(store.small("ref_lakes"), bbox), zoom, None, {"is_modern_reference": True})
    return out


def coastlines(store: AtlasStore, year: int, bbox=None, zoom=None, include_modern: bool = True) -> dict:
    sea = filter_bbox([f for f in store.small_at("historical_hydro", year) if f.props["layer"] == "paleo_sea"], bbox)
    out = to_fc(sea, zoom, None, {
        "layer": "paleo_sea", "year": year,
        "note_zh": ("蓝色面为该年份仍为海域、而今已成陆的区域（江山时序示意，低置信度）；"
                    "没有历史海岸线数据的岸段使用现代海岸线，仅作参考。"),
        "historical_coverage_zh": "渤海湾/黄河三角洲、苏北—长江口、珠江口、台南台江内海" if sea else "无",
    })
    if include_modern:
        out["modern_reference"] = to_fc(filter_bbox(store.small("ref_coastline"), bbox), zoom, None,
                                        {"is_modern_reference": True})
    return out


def corridors(store: AtlasStore, year: int, kind: str, bbox=None, zoom=None) -> dict:
    feats = [f for f in store.small_at("corridors", year) if f.props["layer"] == kind]
    return to_fc(filter_bbox(feats, bbox), zoom, None, {"layer": kind, "year": year})


def cities(store: AtlasStore, year: int, bbox=None, capitals_only: bool = False) -> dict:
    feats = store.small_at("cities", year)
    out = []
    for f in feats:
        cap_now = any(a <= year <= b for a, b in (f.props.get("capital_periods") or []))
        if capitals_only and not cap_now:
            continue
        f2 = Feat(dict(f.props, is_capital_now=cap_now), f.geom)
        out.append(f2)
    return to_fc(filter_bbox(out, bbox), None, None, {"layer": "cities", "year": year})


def events(store: AtlasStore, year: int, window: int = 0, category: str | None = None) -> dict:
    feats = store.small("events_jiangshan") + store.small("events_yellow_river")
    out = []
    for f in feats:
        ey = f.props.get("event_year")
        if ey is None:
            continue
        if abs(ey - year) <= window or ey == year:
            if category and f.props.get("category") != category:
                continue
            out.append(f)
    out.sort(key=lambda f: f.props.get("event_year"))
    return to_fc(out, None, None, {"layer": "events", "year": year, "window": window})


def event_timeline(store: AtlasStore) -> list[dict]:
    rows = []
    for f in store.small("events_jiangshan") + store.small("events_yellow_river"):
        rows.append({"id": f.props["id"], "year": f.props.get("event_year"), "name_zh": f.props.get("name_zh"),
                     "category": f.props.get("category"), "course_change": f.props.get("course_change", False)})
    rows.sort(key=lambda r: r["year"])
    return rows


# ---------------------------------------------------------------------------- polities & statistics
def _group_by_polity(feats: list[Feat]) -> dict[str, list[Feat]]:
    groups: dict[str, list[Feat]] = defaultdict(list)
    for f in feats:
        key = f.props.get("polity_name_zh") or f.props.get("name_zh") or "?"
        groups[key].append(f)
    return groups


def _population_for(store: AtlasStore, key: str | None, year: int, window: int = 25) -> dict | None:
    if not key:
        return None
    from .population import national_records
    recs = [r for r in national_records(store)["records"] if r.get("polity_key") == key]
    recs = [r for r in recs if abs(r["year"] - year) <= window]
    if not recs:
        return None
    r = min(recs, key=lambda r: (abs(r["year"] - year), -r["year"]))
    return dict(r, offset_years=r["year"] - year)


def _rulers(store: AtlasStore, names: set[str], year: int) -> list[dict]:
    try:
        rows = store.json("toolbay_rulers.json")
    except FileNotFoundError:
        return []
    out = []
    for r in rows:
        if r["valid_from"] <= year < r["valid_to"] and (names & set(r["polity_names_zh"] + r["polity_abbr_zh"])):
            out.append({k: r[k] for k in ("ruler_zh", "ruler_en", "role_zh", "valid_from", "valid_to", "source_id")})
    return out


def _capitals(store: AtlasStore, year: int, dynasty_key: str | None) -> list[dict]:
    out = []
    for f in store.small_at("cities", year):
        if not f.props.get("is_capital"):
            continue
        if dynasty_key and f.props.get("dynasty_key") != dynasty_key:
            continue
        if any(a <= year <= b for a, b in (f.props.get("capital_periods") or [])):
            out.append({"name_zh": f.props["name_zh"], "modern_name_zh": f.props.get("modern_name_zh"),
                        "lon": f.geom.x, "lat": f.geom.y, "source_id": f.props["source_id"]})
    return out


def polity_summary(store: AtlasStore, year: int, name: str, feats: list[Feat], res: Resolution) -> dict:
    by_ctrl: dict[str, float] = defaultdict(float)
    geoms_direct, geoms_infl = [], []
    for f in feats:
        ct = f.props.get("control_type") or ControlType.UNKNOWN.value
        by_ctrl[ct] += f.props.get("area_km2") or 0.0
        if f.geom is not None:
            if ControlType(ct) in COUNTS_AS_DIRECT:
                geoms_direct.append(f.geom)
            if ControlType(ct) in COUNTS_AS_INFLUENCE or ct == ControlType.UNKNOWN.value:
                geoms_infl.append(f.geom)
    direct = geodesic_area_km2(shapely.union_all(geoms_direct)) if geoms_direct else 0.0
    infl = geodesic_area_km2(shapely.union_all(geoms_infl)) if geoms_infl else 0.0
    key = canonical_key(store, name, year)
    pop = _population_for(store, key, year)
    main = feats[0].props
    is_main = any(f.props.get("is_main") for f in feats)
    dyn_key = main.get("dynasty_key") if is_main else None
    has_direct_info = any(f.props.get("control_type") == ControlType.DIRECT.value for f in feats)
    density = None
    if pop and pop.get("persons") and direct > 0 and abs(pop["offset_years"]) <= 10:
        density = round(pop["persons"] / direct, 2)
    names = {name} | {f.props.get("name_zh") for f in feats if f.props.get("name_zh")}
    return {
        "name_zh": name, "name_en": main.get("polity_name_en") or main.get("name_en"),
        "canonical_key": key, "source_id": res.source_id, "is_main": is_main,
        "feature_ids": [f.props["id"] for f in feats],
        "units": sorted({f.props.get("name_zh") for f in feats if f.props.get("name_zh") and f.props.get("name_zh") != name}),
        "area_by_control_km2": {k: round(v, 1) for k, v in by_ctrl.items()},
        "direct_area_km2": round(direct, 1) if has_direct_info else None,
        "influence_area_km2": round(infl, 1),
        "area_note_zh": None if has_direct_info else "数据源未区分直接管辖，直接管辖面积记为 N/A",
        "population": pop, "population_density_per_km2": density,
        "capitals": _capitals(store, year, dyn_key) if dyn_key else [],
        "rulers": _rulers(store, names, year),
        "confidence_level": min((f.props.get("confidence_level") or "unknown" for f in feats),
                                key=lambda c: {"low": 0, "unknown": 0, "medium": 1, "high": 2}.get(c, 0)),
        "color": main.get("color"),
        "existence": periods(store).get(key) if key else None,
        "stale": any(f.props.get("stale") for f in feats),
        "stale_note_zh": next((f.props["stale_note_zh"] for f in feats if f.props.get("stale_note_zh")), None),
        "label_corrected_from": next((f.props["label_corrected_from"] for f in feats if f.props.get("label_corrected_from")), None),
        "label_note_zh": next((f.props["label_issue"] for f in feats if f.props.get("label_issue")), None),
    }


def polities_at(store: AtlasStore, year: int, source: str = "auto") -> dict:
    res = resolve(store, year, source)
    feats = for_year(store, store.snapshot_features(res), res, year)
    groups = _group_by_polity(feats)
    items = [polity_summary(store, year, k, v, res) for k, v in groups.items()]
    items.sort(key=lambda d: (not d["is_main"], -(d["influence_area_km2"] or 0)))
    return {"year": year, "resolution": res.as_dict(), "polities": items}


def _hb_history_rows(store: AtlasStore, name: str) -> list[dict]:
    """hb labels are corrected when read (models/hb_labels.py), so the catalog's stored names cannot be queried."""
    rows = []
    snaps = store.query("SELECT snapshot_id, valid_from, valid_to FROM snapshots WHERE source_id='hb' AND layer='territory' "
                        "ORDER BY valid_from")
    for sn in snaps:
        agg: dict[str, list] = defaultdict(lambda: [0.0, 0])
        for f in store.snapshot_by_id("hb", "territory", sn["snapshot_id"]):
            if name in (f.props.get("polity_name_zh"), f.props.get("name_zh")):
                a = agg[f.props.get("control_type")]
                a[0] += f.props.get("area_km2") or 0
                a[1] += 1
        for ct, (area, n) in agg.items():
            rows.append({"snapshot_id": sn["snapshot_id"], "valid_from": sn["valid_from"], "valid_to": sn["valid_to"],
                         "control_type": ct, "area": area, "n": n})
    return rows


def polity_history(store: AtlasStore, name: str, source: str = "jiangshan") -> dict:
    rows = _hb_history_rows(store, name) if source == "hb" else store.query(
        "SELECT snapshot_id, valid_from, valid_to, control_type, SUM(area_km2) area, COUNT(*) n FROM features "
        "WHERE source_id=? AND layer='territory' AND (polity_name_zh=? OR polity_name_en=? OR name_zh=?) "
        "GROUP BY snapshot_id, control_type ORDER BY valid_from", (source, name, name, name))
    series: dict[str, dict] = {}
    for r in rows:
        s = series.setdefault(r["snapshot_id"], {"snapshot_id": r["snapshot_id"], "valid_from": r["valid_from"],
                                                  "valid_to": r["valid_to"], "by_control": {}})
        s["by_control"][r["control_type"]] = round(r["area"] or 0, 1)
    out = []
    for s in sorted(series.values(), key=lambda x: x["valid_from"]):
        bc = s["by_control"]
        s["direct_km2"] = bc.get(ControlType.DIRECT.value)
        s["influence_km2"] = round(sum(v for k, v in bc.items() if k != ControlType.TRIBUTARY.value), 1)
        out.append(s)
    return {"name": name, "source_id": source, "series": out,
            "note_zh": "面积为各要素测地面积之和（同一政权的不同控制类型分别累计）；断面为分期示意数据。"}


def statistics(store: AtlasStore, year: int, source: str = "auto") -> dict:
    p = polities_at(store, year, source)
    pols = p["polities"]
    total = sum(x["influence_area_km2"] or 0 for x in pols)
    pops = [x for x in pols if x["population"]]
    return {
        "year": year, "resolution": p["resolution"],
        "polity_count": len(pols),
        "area_ranking": [{"name_zh": x["name_zh"], "influence_area_km2": x["influence_area_km2"],
                          "direct_area_km2": x["direct_area_km2"]} for x in pols[:15]],
        "population_records": [{"name_zh": x["name_zh"], **x["population"]} for x in pops],
        "total_mapped_area_km2": round(total, 1),
        "control_legend": {c.value: CONTROL_LABELS_ZH[c] for c in ControlType},
    }


def main_area_series(store: AtlasStore, source: str = "jiangshan") -> dict:
    """Area of the main (ruling-dynasty) outline for every snapshot – for the 历代疆域面积 chart."""
    rows = store.query(
        "SELECT snapshot_id, valid_from, valid_to, polity_name_zh, control_type, SUM(area_km2) a FROM features "
        "WHERE source_id=? AND layer='territory' AND (is_main=1 OR (role_raw='protectorate')) "
        "GROUP BY snapshot_id, control_type ORDER BY valid_from", (source,))
    snaps: dict[str, dict] = {}
    for r in rows:
        s = snaps.setdefault(r["snapshot_id"], {"snapshot_id": r["snapshot_id"], "valid_from": r["valid_from"],
                                                "valid_to": r["valid_to"], "polity_zh": None, "direct_km2": 0.0,
                                                "other_control_km2": 0.0})
        if r["control_type"] == ControlType.DIRECT.value:
            s["direct_km2"] += r["a"] or 0
            s["polity_zh"] = r["polity_name_zh"]
        else:
            s["other_control_km2"] += r["a"] or 0
    out = sorted(snaps.values(), key=lambda s: s["valid_from"])
    for s in out:
        s["direct_km2"] = round(s["direct_km2"], 1)
        s["other_control_km2"] = round(s["other_control_km2"], 1)
    return {"source_id": source, "series": out,
            "note_zh": "主体王朝轮廓（source role=main）与都护府等外围控制区的测地面积；示意数据，仅供相对比较。"}


def population_table(store: AtlasStore) -> dict:
    from .population import national_records
    return national_records(store)


def coverage(store: AtlasStore) -> dict:
    out = {}
    for src in store.sources_with("territory"):
        rows = store.query("SELECT snapshot_id, valid_from, valid_to, data_year, temporal_precision FROM snapshots "
                           "WHERE source_id=? AND layer='territory' ORDER BY valid_from", (src,))
        out[src] = [dict(r) for r in rows]
    return {"sources": out, "yellow_river_periods": store.json("yellow_river_periods.json")["periods"]}


# ---------------------------------------------------------------------------- modern map
def modern(store: AtlasStore, year: int, view: str = "official", bbox=None, zoom=None) -> dict:
    validate_year(year)
    if year < settings.modern_from_year:
        return {"year": year, "available": False,
                "note_zh": "现代疆域示意图仅适用于1949年及以后；现代国界不追溯至古代王朝。"}
    out: dict[str, Any] = {"year": year, "view": view, "available": True}
    claim = store.small_at("modern_claim", year)
    control = store.small_at("modern_control", year)
    if view in ("official", "research"):
        feats = []
        for f in claim:
            p = dict(f.props)
            ho = p.get("handover")
            if ho and year < ho["handover_year"]:
                p["display_note_zh"] = f"{ho['before_zh']}至{ho['handover_date']}（中国政府恢复行使主权）"
            feats.append(Feat(p, f.geom))
        out["claim"] = to_fc(filter_bbox(feats, bbox), zoom)
        out["maritime_claim"] = to_fc(store.small_at("maritime_claim", year), zoom)
        out["inset"] = {"name_zh": "南海诸岛", "bbox": [105.0, 2.0, 125.0, 24.0]}
    if view in ("control", "research"):
        out["control"] = to_fc(filter_bbox(control, bbox), zoom)
    if view == "research":
        out["disputed"] = to_fc(filter_bbox(store.small_at("modern_disputed", year), bbox), zoom)
    out["notice_zh"] = ("本项目坚决维护一个中国原则；默认以中国疆域主张作研究示意（台湾地区、藏南地区与中国大陆同色，体现南海断续线）。"
                        "当前图层为研究示意、非标准地图、无审图号；几何来自 Natural Earth 中国视角数据。"
                        "公开使用请以自然资源部标准地图和现行法律法规为准。"
                        "南海断续线围成的海域不计入陆地面积。")
    out["notice_en"] = ("The project adheres to the one-China principle. This research schematic uses Natural Earth's "
                        "China point-of-view data; it is not a standard map and has no map approval number. "
                        "Maritime claims are excluded from land area.")
    if year < 1997:
        out.setdefault("timeline_notes_zh", []).append("香港：1997年7月1日前由英国管治")
    if year < 1999:
        out.setdefault("timeline_notes_zh", []).append("澳门：1999年12月20日前由葡萄牙管治")
    return out


def modern_china_area(store: AtlasStore, year: int) -> dict:
    """Land area of the PRC official claim polygons (maritime claims never counted)."""
    claim = [f for f in store.small_at("modern_claim", year) if f.props.get("is_prc_official")]
    control = [f for f in store.small_at("modern_control", year) if f.props.get("adm0_a3") in ("CHN",)]
    return {
        "official_claim_land_km2": round(sum(f.props.get("area_km2") or 0 for f in claim), 1),
        "actual_control_mainland_km2": round(sum(f.props.get("area_km2") or 0 for f in control), 1),
        "note_zh": "Natural Earth 1:10m 多边形的测地面积，与官方公布的国土面积口径不同，仅供比较。",
    }


# ---------------------------------------------------------------------------- comparison
def _select_geom(store: AtlasStore, year: int, source: str, polity: str | None, control_types: set[str] | None):
    res = resolve(store, year, source)
    feats = store.snapshot_features(res)
    if polity:
        feats = [f for f in feats if polity in (f.props.get("polity_name_zh"), f.props.get("polity_name_en"),
                                                f.props.get("name_zh"), f.props.get("name_en"))
                 or canonical_key(store, f.props.get("polity_name_zh") or f.props.get("name_en"), year) == polity]
    if control_types:
        feats = [f for f in feats if f.props.get("control_type") in control_types]
    geoms = [f.geom for f in feats if f.geom is not None]
    return (shapely.union_all(geoms) if geoms else None), res, feats


def compare(store: AtlasStore, a: dict, b: dict) -> dict:
    ga, ra, fa = _select_geom(store, a["year"], a.get("source", "auto"), a.get("polity"), set(a.get("control_types") or []) or None)
    gb, rb, fb = _select_geom(store, b["year"], b.get("source", "auto"), b.get("polity"), set(b.get("control_types") or []) or None)
    m = polygon_metrics(ga, gb)
    return {
        "a": {"request": a, "resolution": ra.as_dict(), "feature_ids": [f.props["id"] for f in fa],
              "geometry": mapping(ga) if ga is not None else None},
        "b": {"request": b, "resolution": rb.as_dict(), "feature_ids": [f.props["id"] for f in fb],
              "geometry": mapping(gb) if gb is not None else None},
        "metrics": m,
        "note_zh": "差异反映的是不同数据源/断面的重建差异，不代表历史实际变化的精确量。",
    }


# ---------------------------------------------------------------------------- search
def search(store: AtlasStore, q: str, limit: int = 30) -> list[dict]:
    q = q.strip()
    if not q:
        return []
    out = []
    for p in store.json("periods.json")["periods"]:
        if q in p["name_zh"] or q.lower() in p["name_en"].lower():
            out.append({"type": "period", "name_zh": p["name_zh"], "year": p["start"], "key": p["key"]})
    for f in store.small("cities"):
        if q in (f.props.get("name_zh") or "") or q in (f.props.get("modern_name_zh") or ""):
            out.append({"type": "city", "name_zh": f.props["name_zh"], "modern_name_zh": f.props.get("modern_name_zh"),
                        "year": f.props["valid_from"], "lon": f.geom.x, "lat": f.geom.y})
    for f in store.small("events_jiangshan") + store.small("events_yellow_river"):
        if q in (f.props.get("name_zh") or ""):
            g = f.geom
            out.append({"type": "event", "name_zh": f.props["name_zh"], "year": f.props.get("event_year"),
                        "lon": g.x if g else None, "lat": g.y if g else None})
    rows = store.query("SELECT polity_name_zh, MIN(valid_from) a FROM features WHERE layer='territory' AND source_id<>'hb' "
                       "AND polity_name_zh LIKE ? GROUP BY polity_name_zh ORDER BY a LIMIT 20", (f"%{q}%",))
    first: dict[str, int] = {r["polity_name_zh"]: r["a"] for r in rows}
    # hb names are corrected when read (stored names such as 金 for the 晋 of 300 CE are wrong), so match those
    from ..models.hb_labels import relabel
    for r in store.query("SELECT DISTINCT f.name_en, f.polity_name_en, s.valid_from, s.data_year FROM features f JOIN snapshots s "
                         "ON s.source_id=f.source_id AND s.snapshot_id=f.snapshot_id AND s.layer='territory' "
                         "WHERE f.source_id='hb' AND f.layer='territory'"):
        p = relabel({"name_en": r["name_en"], "polity_name_en": r["polity_name_en"], "valid_from": r["valid_from"],
                     "data_year": r["data_year"]})
        n = p.get("polity_name_zh")
        if n and q in n and (n not in first or r["valid_from"] < first[n]):
            first[n] = r["valid_from"]
    for n, a in sorted(first.items(), key=lambda x: x[1])[:20]:
        out.append({"type": "polity", "name_zh": n, "year": a})
    seen, uniq = set(), []
    for o in out:
        k = (o["type"], o["name_zh"], o.get("year"))
        if k not in seen:
            seen.add(k)
            uniq.append(o)
    return uniq[:limit]
