"""processed → validated: integrity checks, per-snapshot presentation files, SQLite catalog, report.

Nothing is silently "fixed" except geometric validity (make_valid). Every other
problem is written to validation_report.json and docs/VALIDATION_REPORT.md.
"""
from __future__ import annotations

import json
import logging
import shutil
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

import shapely
from shapely.geometry import Point, mapping, shape

from ..models.enums import ControlType
from ..temporal.calendar import MAX_YEAR, MIN_YEAR, OPEN_END, OPEN_START, format_year, iter_years
from .common import CURATED, PROCESSED, ROOT, VALIDATED, read_fc, read_json, write_fc, write_json

log = logging.getLogger("atlas.validate")

POLY_LAYERS = {"territory", "admin_region", "lake", "paleo_sea", "modern_claim", "modern_control",
               "modern_disputed", "land", "physical_region"}
LINE_LAYERS = {"river", "canal", "wall", "route", "maritime_claim", "coastline"}
POINT_LAYERS = {"event", "city"}
LABELLED_LAYERS = {"territory", "admin_region", "lake", "modern_claim", "modern_control", "paleo_sea"}

# HB English labels that denote a specific Chinese state, with the years in which the label is
# historically defensible (inclusive). Ambiguous labels (e.g. "Qin" = state *and* dynasty,
# "Great Khanate" = Yuan *and* Northern Yuan) get the widest defensible range.
HB_LABEL_RANGES = {
    "Han Empire": (-202, 220, "汉"), "Han": (-202, 220, "汉"), "Sui Empire": (581, 618, "隋"),
    "Tang Empire": (618, 907, "唐"), "Song Empire": (960, 1279, "宋"), "Liao": (907, 1125, "辽"),
    "Xixia": (881, 1227, "党项夏州政权/西夏"), "Ming Chinese Empire": (1368, 1644, "明"),
    "Manchu Empire": (1616, 1912, "后金/清"), "Great Khanate": (1206, 1635, "大蒙古国/元/北元"),
}


class Report:
    def __init__(self) -> None:
        self.errors: list[dict] = []
        self.warnings: list[dict] = []
        self.info: dict = {}

    def err(self, code: str, msg: str, **kw):
        self.errors.append({"code": code, "message": msg, **kw})

    def warn(self, code: str, msg: str, **kw):
        self.warnings.append({"code": code, "message": msg, **kw})


def _check_feature(f: dict, rep: Report, sources: set[str], seen: set[str]) -> dict | None:
    p = f["properties"]
    fid = p.get("id")
    if fid in seen:
        rep.err("duplicate_id", f"duplicate feature id {fid}")
        return None
    seen.add(fid)
    for k in ("valid_from", "valid_to"):
        if p.get(k) == 0:
            rep.err("year_zero", f"{fid}: {k} is year 0", id=fid)
            return None
    vf = OPEN_START if p.get("valid_from") is None else p["valid_from"]
    vt = OPEN_END if p.get("valid_to") is None else p["valid_to"]
    if vf >= vt:
        rep.err("empty_interval", f"{fid}: [{vf},{vt}) is empty", id=fid)
        return None
    if p.get("source_id") not in sources:
        rep.err("unregistered_source", f"{fid}: source {p.get('source_id')} not in sources.json", id=fid)
    ct = p.get("control_type")
    if ct is not None and ct not in {c.value for c in ControlType}:
        rep.err("bad_control_type", f"{fid}: control_type {ct}", id=fid)
    g = f.get("geometry")
    if g is None:
        rep.warn("no_geometry", f"{fid}: feature without geometry", id=fid)
        return f
    geom = shape(g)
    if geom.is_empty:
        rep.err("empty_geometry", f"{fid}: empty geometry", id=fid)
        return None
    if not geom.is_valid:
        geom = shapely.make_valid(geom)
        rep.warn("repaired_geometry", f"{fid}: invalid geometry repaired with make_valid", id=fid)
    minx, miny, maxx, maxy = geom.bounds
    if minx < -180 or maxx > 180 or miny < -90 or maxy > 90:
        rep.err("out_of_range", f"{fid}: coordinates outside lon/lat range", id=fid)
        return None
    layer = p.get("layer")
    gt = geom.geom_type
    if layer in POLY_LAYERS and "Polygon" not in gt:
        rep.err("geom_type", f"{fid}: layer {layer} expects polygons, got {gt}", id=fid)
        return None
    if layer in LINE_LAYERS and "LineString" not in gt:
        rep.err("geom_type", f"{fid}: layer {layer} expects lines, got {gt}", id=fid)
        return None
    if layer in POINT_LAYERS and gt != "Point":
        rep.err("geom_type", f"{fid}: layer {layer} expects points, got {gt}", id=fid)
        return None
    geom = shapely.set_precision(geom, 1e-4) if "Point" not in gt else geom
    if geom.is_empty:
        rep.warn("precision_collapse", f"{fid}: geometry vanished at 1e-4° precision", id=fid)
        return None
    f = dict(f)
    f["geometry"] = mapping(geom)
    p = dict(p)
    p["bbox"] = [round(v, 4) for v in geom.bounds]
    if layer in LABELLED_LAYERS and "Polygon" in gt:
        anchor = p.get("anchor")
        if anchor and geom.contains(Point(anchor)):
            p["label"] = [round(anchor[0], 3), round(anchor[1], 3)]
        else:
            rp = geom.representative_point()
            p["label"] = [round(rp.x, 3), round(rp.y, 3)]
    f["properties"] = p
    return f


def _intervals_report(name: str, snaps: list[tuple[int, int, str]], rep: Report) -> list[dict]:
    snaps = sorted(snaps)
    gaps = []
    for (a0, a1, sa), (b0, b1, sb) in zip(snaps, snaps[1:]):
        if b0 > a1:
            gaps.append({"from": a1, "to": b0})
            rep.warn("temporal_gap", f"{name}: no snapshot between {format_year(a1)} and {format_year(b0)}",
                     source=name, gap=[a1, b0])
        elif b0 < a1 and sa != sb:
            rep.err("temporal_overlap", f"{name}: snapshots {sa} and {sb} overlap", source=name)
    return gaps


def _hb_anachronisms(feats: list[dict], rep: Report):
    for f in feats:
        p = f["properties"]
        rng = HB_LABEL_RANGES.get(p.get("name_en"))
        if not rng:
            continue
        lo, hi, zh = rng
        y = p["data_year"]
        if y < lo or y > hi:
            rep.warn("anachronistic_label",
                     f"hb {p['snapshot_id']}: label '{p['name_en']}' in {format_year(y)}, but {zh} existed "
                     f"{format_year(lo)}–{format_year(hi)} (label kept as in source)",
                     source="hb", snapshot=p["snapshot_id"], name=p["name_en"], feature_id=p["id"])


def run(clean: bool = True) -> Report:
    rep = Report()
    sources = {s["id"] for s in read_json(CURATED / "sources.json")["sources"]}
    periods = {p["key"]: p for p in read_json(CURATED / "periods.json")["periods"]}
    out = VALIDATED
    if clean and out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True, exist_ok=True)
    seen: set[str] = set()
    db = sqlite3.connect(out / "catalog.sqlite")
    db.executescript("""
        CREATE TABLE snapshots(source_id TEXT, layer TEXT, snapshot_id TEXT, valid_from INT, valid_to INT,
                               data_year INT, temporal_precision TEXT, path TEXT, feature_count INT,
                               caption_zh TEXT, PRIMARY KEY(source_id, layer, snapshot_id));
        CREATE TABLE features(id TEXT PRIMARY KEY, layer TEXT, source_id TEXT, snapshot_id TEXT,
                              name_zh TEXT, name_en TEXT, polity_name_zh TEXT, polity_name_en TEXT,
                              parent_polity_zh TEXT, control_type TEXT, role_raw TEXT, is_main INT,
                              valid_from INT, valid_to INT, area_km2 REAL, confidence_level TEXT,
                              minx REAL, miny REAL, maxx REAL, maxy REAL);
        CREATE INDEX idx_feat_time ON features(source_id, layer, valid_from, valid_to);
        CREATE INDEX idx_snap_time ON snapshots(source_id, layer, valid_from, valid_to);
    """)

    # ---- snapshot-partitioned layers ------------------------------------------------------
    snap_layers = [("territories", "territory"), ("admin_regions", "admin_region")]
    coverage: dict[str, list[tuple[int, int, str]]] = {}
    for folder, layer in snap_layers:
        for path in sorted((PROCESSED / folder).glob("*.geojson")):
            src = path.stem
            fc = read_fc(path)
            groups: dict[str, list[dict]] = defaultdict(list)
            for f in fc["features"]:
                g = _check_feature(f, rep, sources, seen)
                if g is not None:
                    groups[g["properties"]["snapshot_id"]].append(g)
            snaps = []
            for sid, feats in groups.items():
                p0 = feats[0]["properties"]
                vf, vt = p0["valid_from"], p0["valid_to"]
                rel = f"{folder}/{src}/{sid}.geojson"
                write_fc(out / rel, feats)
                db.execute("INSERT INTO snapshots VALUES (?,?,?,?,?,?,?,?,?,?)",
                           (src, layer, sid, vf, vt, p0.get("data_year"), p0.get("temporal_precision"), rel,
                            len(feats), p0.get("phase_caption_zh")))
                for f in feats:
                    p = f["properties"]
                    b = p.get("bbox") or [None] * 4
                    db.execute("INSERT INTO features VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
                        p["id"], layer, src, sid, p.get("name_zh"), p.get("name_en"), p.get("polity_name_zh"),
                        p.get("polity_name_en"), p.get("parent_polity_zh"), p.get("control_type"), p.get("role_raw"),
                        int(bool(p.get("is_main"))), vf, vt, p.get("area_km2"), p.get("confidence_level"), *b))
                snaps.append((vf, vt, sid))
            if layer == "territory":
                coverage[src] = snaps
                gaps = _intervals_report(f"{src}/{layer}", snaps, rep)
                rep.info.setdefault("temporal_gaps", {})[src] = gaps
                if src == "hb":
                    _hb_anachronisms([f for fs in groups.values() for f in fs], rep)
                if src == "toolbay":
                    allf = [f["properties"] for fs in groups.values() for f in fs]
                    un = sum(1 for p in allf if p.get("polity_assignment") == "unassigned")
                    rep.info["toolbay_unassigned_share"] = round(un / max(len(allf), 1), 3)
                # overlaps between distinct polities inside a snapshot (allowed, reported)
                n_over = 0
                for sid, feats in groups.items():
                    geoms = [shape(f["geometry"]) for f in feats]
                    tree = shapely.STRtree(geoms)
                    for i, gi in enumerate(geoms):
                        for j in tree.query(gi, predicate="overlaps"):
                            if j > i:
                                inter = gi.intersection(geoms[int(j)]).area
                                if inter > 0.05:   # > ~0.05 deg² (~500 km²) to skip sliver noise
                                    n_over += 1
                rep.info.setdefault("polygon_overlaps", {})[src] = n_over
                if n_over:
                    rep.warn("overlapping_polities", f"{src}: {n_over} overlapping polity pairs (>0.05 deg²) "
                             "– kept as-is (overlaps can be historically meaningful)", source=src)

    # ---- single-file layers ---------------------------------------------------------------
    single = {
        "hydro/jiangshan_historical.geojson": "layers/historical_hydro.geojson",
        "corridors/jiangshan.geojson": "layers/corridors.geojson",
        "events/jiangshan.geojson": "layers/events_jiangshan.geojson",
        "events/yellow_river.geojson": "layers/events_yellow_river.geojson",
        "cities/jiangshan.geojson": "layers/cities.geojson",
        "modern/claim.geojson": "layers/modern_claim.geojson",
        "modern/control.geojson": "layers/modern_control.geojson",
        "modern/disputed.geojson": "layers/modern_disputed.geojson",
        "modern/maritime.geojson": "layers/maritime_claim.geojson",
        "reference/rivers.geojson": "layers/ref_rivers.geojson",
        "reference/lakes.geojson": "layers/ref_lakes.geojson",
        "reference/coastline.geojson": "layers/ref_coastline.geojson",
        "reference/land.geojson": "layers/ref_land.geojson",
        "reference/physical_regions.geojson": "layers/ref_physical_regions.geojson",
    }
    counts = {}
    for src_rel, dst_rel in single.items():
        sp = PROCESSED / src_rel
        if not sp.exists():
            rep.warn("missing_layer", f"{src_rel} not built – layer Unavailable")
            continue
        feats = [g for g in (_check_feature(f, rep, sources, seen) for f in read_fc(sp)["features"]) if g is not None]
        counts[dst_rel] = write_fc(out / dst_rel, feats)

    # ---- curated tables ----------------------------------------------------------------------
    yrp = read_json(CURATED / "yellow_river_periods.json")["periods"]
    for a, b in zip(yrp, yrp[1:]):
        if a["valid_to"] != b["valid_from"]:
            rep.err("yr_period_gap", f"Yellow River periods {a['id']}→{b['id']} not contiguous")
    for name in ("yellow_river_events.json", "yellow_river_periods.json", "population.json", "periods.json", "sources.json"):
        shutil.copy2(CURATED / name, out / name)
    pop = read_json(CURATED / "population.json")["records"]
    for r in pop:
        if r["year"] == 0:
            rep.err("year_zero", f"population record with year 0: {r}")
        if not r.get("source"):
            rep.err("uncited_population", f"population {r['year']} has no source")
    from ..services.population import load_curated as load_population_regional
    from ..services.population import validate as validate_population_regional
    for e in validate_population_regional(load_population_regional(CURATED / "population_regional.json")):
        rep.err("population_regional", e)
    for ev in read_json(CURATED / "yellow_river_events.json")["events"]:
        if not ev.get("citations"):
            rep.err("uncited_event", f"Yellow River event {ev['id']} has no citation")
    for meta in ("jiangshan_phases.json", "jiangshan_dynasties.json", "toolbay_rulers.json"):
        mp = PROCESSED / "meta" / meta
        if mp.exists():
            shutil.copy2(mp, out / meta)

    # ---- yearly coverage summary ------------------------------------------------------------
    cov = {}
    for src, snaps in coverage.items():
        covered = 0
        for y in iter_years(MIN_YEAR, MAX_YEAR):
            if any(a <= y < b for a, b, _ in snaps):
                covered += 1
        cov[src] = covered
    rep.info["years_total"] = sum(1 for _ in iter_years(MIN_YEAR, MAX_YEAR))
    rep.info["years_with_territory_data"] = cov
    rep.info["single_layer_counts"] = counts
    rep.info["error_count"] = len(rep.errors)
    rep.info["warning_count"] = len(rep.warnings)
    rep.info["warning_codes"] = dict(Counter(w["code"] for w in rep.warnings))
    db.commit()
    db.close()
    write_json(out / "validation_report.json", {"info": rep.info, "errors": rep.errors, "warnings": rep.warnings})
    _write_markdown(rep)
    return rep


def _write_markdown(rep: Report) -> None:
    lines = ["# Validation report", "", "Generated by `python scripts/validation/validate.py`.", "",
             f"* Errors: **{len(rep.errors)}**", f"* Warnings: **{len(rep.warnings)}**",
             f"* Supported years: {rep.info.get('years_total')} (770 BCE – 2026 CE, no year 0)", ""]
    lines += ["## Years covered by territory data per source", "", "| source | years |", "|---|---|"]
    for k, v in rep.info.get("years_with_territory_data", {}).items():
        lines.append(f"| {k} | {v} |")
    lines += ["", "## Warning summary", "", "| code | count |", "|---|---|"]
    for k, v in rep.info.get("warning_codes", {}).items():
        lines.append(f"| {k} | {v} |")
    notable = [w for w in rep.warnings if w["code"] in ("anachronistic_label", "temporal_gap", "overlapping_polities")]
    if notable:
        lines += ["", "## Notable findings", ""]
        lines += [f"* `{w['code']}` – {w['message']}" for w in notable[:80]]
    if rep.errors:
        lines += ["", "## Errors", ""] + [f"* `{e['code']}` – {e['message']}" for e in rep.errors[:200]]
    (ROOT / "docs").mkdir(exist_ok=True)
    (ROOT / "docs" / "VALIDATION_REPORT.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    r = run()
    print(json.dumps(r.info, ensure_ascii=False, indent=1))
