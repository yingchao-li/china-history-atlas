"""Historical population: national register/census series and regional (first-level division) density.

Design rules (see data/curated/population_regional.json -> meta):
* Every number is a recorded count (official registers or census bulletins). Nothing is estimated,
  interpolated or apportioned. A division without a record is N/A, never 0.
* Pre-modern counts are registered households / persons ("户/口"), not population estimates.
* Density = recorded persons ÷ geodesic area of the outline shown. Pre-modern outlines are Jiangshan
  schematic reconstructions, modern ones Natural Earth provinces; areas are therefore approximate.
* A regional record is shown on the map only within ±window years of its record year (and inside the
  validity of its outline snapshot). The nearer record wins; ties go to the later record.
* Changes are only computed between records drawn on the same set of divisions (the curated comparisons).
"""
from __future__ import annotations

import json
import logging
import math
from pathlib import Path

from shapely.geometry import mapping, shape

from ..config import ROOT
from ..gis.geometry import geodesic_area_km2, representative_point, round_coords, simplify
from .store import AtlasStore

log = logging.getLogger("atlas.population")

CURATED_DIR = ROOT / "data" / "curated"
REGIONAL_FILE = CURATED_DIR / "population_regional.json"
NATIONAL_FILE = CURATED_DIR / "population.json"
PROVINCES_FILE = CURATED_DIR / "geo" / "china_provinces_ne.geojson"
CONFIDENCE = {"high", "medium", "low"}
DATA_LABELS = {"Recorded", "Reconstructed", "Estimated", "Approximate", "Modern Reference", "Unknown"}
GEOMETRY_KINDS = {"jiangshan_admin", "modern_provinces"}
MODERN_VALIDITY = (1949, 2027)  # provinces outline used for post-1949 records
SIMPLIFY_DEG = 0.03


class PopulationDataError(ValueError):
    """The curated population file is inconsistent."""


def load_curated(path: Path | None = None) -> dict:
    return json.loads((path or REGIONAL_FILE).read_text(encoding="utf-8"))


def national_records(store: AtlasStore | None = None) -> dict:
    """National series, read from data/curated so a data rebuild is not needed after an edit."""
    if NATIONAL_FILE.exists():
        return json.loads(NATIONAL_FILE.read_text(encoding="utf-8"))
    if store is None:
        raise FileNotFoundError(NATIONAL_FILE)
    return store.json("population.json")


# ---------------------------------------------------------------------------------------- validation
def validate(data: dict) -> list[str]:
    """Return a list of human-readable problems (empty = valid)."""
    errs: list[str] = []
    sources = data.get("sources", {})
    for sid, s in sources.items():
        for k in ("title", "url", "citation", "kind", "license"):
            if not s.get(k):
                errs.append(f"source {sid}: missing {k}")
        if s.get("url") and not str(s["url"]).startswith("https://"):
            errs.append(f"source {sid}: url must be https")
    ids = set()
    for s in data.get("snapshots", []):
        sid = s.get("id", "?")
        if sid in ids:
            errs.append(f"duplicate snapshot id {sid}")
        ids.add(sid)
        for k in ("year", "valid_from", "valid_to", "temporal_precision", "spatial_precision", "confidence_level",
                  "data_label", "reconstruction_method", "source_ids", "count_type", "label_zh", "density_unit_zh"):
            if s.get(k) in (None, "", []):
                errs.append(f"{sid}: missing {k}")
        if s.get("year") == 0:
            errs.append(f"{sid}: year 0 does not exist")
        if not (s.get("valid_from", 0) <= s.get("year", 0) < s.get("valid_to", 0)):
            errs.append(f"{sid}: year outside [valid_from, valid_to)")
        if s.get("confidence_level") not in CONFIDENCE:
            errs.append(f"{sid}: bad confidence_level")
        if s.get("data_label") not in DATA_LABELS:
            errs.append(f"{sid}: bad data_label")
        if (s.get("geometry") or {}).get("kind") not in GEOMETRY_KINDS:
            errs.append(f"{sid}: bad geometry kind")
        for src in s.get("source_ids", []):
            if src not in sources:
                errs.append(f"{sid}: unknown source {src}")
        names = [r.get("region") for r in s.get("regions", [])]
        if len(names) != len(set(names)):
            errs.append(f"{sid}: duplicate region")
        if set(names) & {n["region"] for n in s.get("no_record", [])}:
            errs.append(f"{sid}: region both recorded and without record")
        for r in s.get("regions", []):
            p, h = r.get("persons"), r.get("households")
            if not isinstance(p, int) or p <= 0:
                errs.append(f"{sid}/{r.get('region')}: persons must be a positive integer (N/A belongs in no_record)")
            if h is not None and (not isinstance(h, int) or h <= 0):
                errs.append(f"{sid}/{r.get('region')}: bad households")
            comps = r.get("components")
            if comps:
                if sum(c["persons"] for c in comps) != p:
                    errs.append(f"{sid}/{r['region']}: components do not add up (persons)")
                if h is not None and sum(c["households"] for c in comps) != h:
                    errs.append(f"{sid}/{r['region']}: components do not add up (households)")
        nt = s.get("national_total") or {}
        if nt.get("persons"):
            counted = sum(r["persons"] for r in s.get("regions", []) if r.get("in_national_total", True)
                          and isinstance(r.get("persons"), int))
            expect = nt["persons"] - nt.get("unallocated_persons", 0) - nt.get("source_discrepancy_persons", 0)
            if counted != expect:
                errs.append(f"{sid}: regions add up to {counted}, expected {expect} from the national total")
            if nt.get("source_discrepancy_persons") and not nt.get("note_zh"):
                errs.append(f"{sid}: a source discrepancy needs a note")
    for c in data.get("comparisons", []):
        if c.get("from") not in ids or c.get("to") not in ids:
            errs.append(f"comparison {c}: unknown snapshot")
        if not c.get("basis_zh"):
            errs.append(f"comparison {c}: missing basis_zh")
    return errs


# ---------------------------------------------------------------------------------------- geometry
def _province_features() -> list[dict]:
    return json.loads(PROVINCES_FILE.read_text(encoding="utf-8"))["features"]


def _outlines(store: AtlasStore, snap: dict) -> tuple[list[tuple[str, object, str | None]], tuple[int, int]]:
    """(name, geometry, code) per division, and the years the outline set is valid for."""
    g = snap["geometry"]
    if g["kind"] == "modern_provinces":
        feats = _province_features()
        return [(f["properties"]["name_zh"], shape(f["geometry"]), f["properties"]["code"]) for f in feats], MODERN_VALIDITY
    feats = store.snapshot_by_id("jiangshan", "admin_region", g["snapshot_id"])
    if not feats:
        raise PopulationDataError(f"{snap['id']}: admin snapshot {g['snapshot_id']} not found in the validated data")
    validity = store.snapshot_validity("jiangshan", "admin_region", g["snapshot_id"]) or (snap["year"], snap["year"] + 1)
    return [(f.props["name_zh"], f.geom, None) for f in feats if f.geom is not None], validity


def _sphere_mean(points: list[tuple[float, float, float]]) -> dict | None:
    """Weighted mean of (lon, lat, weight) on the sphere."""
    x = y = z = w = 0.0
    for lon, lat, wt in points:
        la, lo = math.radians(lat), math.radians(lon)
        x += wt * math.cos(la) * math.cos(lo)
        y += wt * math.cos(la) * math.sin(lo)
        z += wt * math.sin(la)
        w += wt
    if w <= 0:
        return None
    lon = math.degrees(math.atan2(y, x))
    lat = math.degrees(math.atan2(z, math.hypot(x, y)))
    return {"lon": round(lon, 3), "lat": round(lat, 3)}


def _window(snap: dict, validity: tuple[int, int], years: int) -> list[int]:
    lo = max(snap["year"] - years, validity[0])
    hi = min(snap["year"] + years, validity[1] - 1)
    return [lo, hi]


def build_payload(store: AtlasStore, data: dict | None = None, tolerance: float = SIMPLIFY_DEG) -> dict:
    data = data or load_curated()
    errs = validate(data)
    if errs:
        raise PopulationDataError("; ".join(errs[:8]))
    window = int(data["meta"].get("window_years", 10))
    out_snaps = []
    for snap in data["snapshots"]:
        outlines, validity = _outlines(store, snap)
        recs = {r["region"]: r for r in snap["regions"]}
        no_rec = {n["region"]: n["reason_zh"] for n in snap.get("no_record", [])}
        missing = set(recs) - {n for n, _, _ in outlines}
        if missing:
            raise PopulationDataError(f"{snap['id']}: no outline for {sorted(missing)}")
        feats, centre_pts, mapped_area = [], [], 0.0
        densities = []
        for name, geom, code in outlines:
            area = geodesic_area_km2(geom)
            pt = representative_point(geom)
            r = recs.get(name)
            props = {"region": name, "code": code, "snapshot_id": snap["id"], "area_km2": round(area, 1),
                     "label": [round(pt.x, 3), round(pt.y, 3)]}
            if r:
                d = r["persons"] / area if area > 0 else None
                props.update(status="recorded", persons=r["persons"], households=r.get("households"),
                             density=round(d, 3) if d is not None else None,
                             households_density=round(r["households"] / area, 3) if r.get("households") and area > 0 else None,
                             name_in_source=r.get("name_in_source"), note_zh=r.get("note_zh"),
                             in_national_total=r.get("in_national_total", True), source_id=r.get("source_id"),
                             components=r.get("components"))
                centre_pts.append((pt.x, pt.y, r["persons"]))
                mapped_area += area
                if d is not None:
                    densities.append(d)
            else:
                props.update(status="no_record", persons=None, households=None, density=None,
                             reason_zh=no_rec.get(name, "该政区没有分区户口记录。"))
            g = round_coords(simplify(geom, tolerance) if tolerance > 0 else geom, 3)
            feats.append({"type": "Feature", "id": f"{snap['id']}:{name}", "geometry": mapping(g), "properties": props})
        total = snap["national_total"]["persons"]
        in_nat = sum(r["persons"] for r in snap["regions"] if r.get("in_national_total", True))
        for f in feats:
            p = f["properties"]
            if p["status"] == "recorded" and p["in_national_total"]:
                p["share"] = round(p["persons"] / in_nat, 5)
        meta = {k: v for k, v in snap.items() if k not in ("regions", "no_record")}
        out_snaps.append({
            **meta,
            "display_window": _window(snap, validity, window),
            "outline_validity": list(validity),
            "centre": _sphere_mean(centre_pts),
            "recorded_persons": in_nat,
            "coverage_of_national": round(in_nat / total, 5) if total else None,
            "recorded_area_km2": round(mapped_area, 1),
            "density_range": [round(min(densities), 3), round(max(densities), 3)] if densities else None,
            "regions": {"type": "FeatureCollection", "features": feats},
        })
    by_id = {s["id"]: s for s in out_snaps}
    comparisons = []
    for c in data.get("comparisons", []):
        a, b = by_id[c["from"]], by_id[c["to"]]
        fa = {f["properties"]["region"]: f["properties"] for f in a["regions"]["features"] if f["properties"]["status"] == "recorded"}
        rows = []
        for f in b["regions"]["features"]:
            pb = f["properties"]
            pa = fa.get(pb["region"])
            if not pa or pb["status"] != "recorded":
                continue
            rows.append({"region": pb["region"], "code": pb.get("code"), "from_persons": pa["persons"], "to_persons": pb["persons"],
                         "change_pct": round((pb["persons"] / pa["persons"] - 1) * 100, 2),
                         "from_density": pa["density"], "to_density": pb["density"],
                         "from_share": pa.get("share"), "to_share": pb.get("share")})
        comparisons.append({**c, "rows": rows, "years": [a["year"], b["year"]]})
    return {
        "meta": data["meta"], "sources": data["sources"], "snapshots": out_snaps, "comparisons": comparisons,
        "centre_track": [{"snapshot_id": s["id"], "year": s["year"], **(s["centre"] or {})} for s in out_snaps if s["centre"]],
    }


def get_payload(store: AtlasStore, tolerance: float = SIMPLIFY_DEG) -> dict:
    cache = getattr(store, "_population_regional", None)
    if cache is None:
        cache = store._population_regional = {}  # type: ignore[attr-defined]
    key = round(tolerance, 4)
    if key not in cache:
        cache[key] = build_payload(store, tolerance=key)
    return cache[key]


def pick_snapshot(snapshots: list[dict], year: int) -> tuple[dict | None, int | None]:
    """The regional record shown for a map year: nearest record whose display window contains the year."""
    best = None
    for s in snapshots:
        lo, hi = s["display_window"]
        if lo <= year <= hi:
            key = (abs(s["year"] - year), -s["year"])
            if best is None or key < best[0]:
                best = (key, s)
    if best is None:
        return None, None
    return best[1], best[1]["year"] - year


def at_year(store: AtlasStore, year: int) -> dict:
    payload = get_payload(store)
    snap, offset = pick_snapshot(payload["snapshots"], year)
    nearest = min(payload["snapshots"], key=lambda s: (abs(s["year"] - year), -s["year"])) if payload["snapshots"] else None
    return {
        "year": year,
        "snapshot_id": snap["id"] if snap else None,
        "record_year": snap["year"] if snap else None,
        "offset_years": offset,
        "nearest": {"snapshot_id": nearest["id"], "year": nearest["year"]} if nearest else None,
        "note_zh": None if snap else "该年份前后10年内没有分区户口记录；地图不显示分区密度（不插值）。",
    }
