"""Foreign spheres of influence, leased territories, cessions and treaty ports (late Qing – 1949).

Design rules (see data/curated/foreign_influence.json -> meta):
* A "sphere of influence" is a diplomatic claim, a Qing non-alienation pledge or a railway / mining preference.
  It is NOT territory and NOT an area of control. It is never added to polity area statistics.
* Sphere polygons are province-level proxies: the union of the late-Qing province outlines (Jiangshan
  snapshot s_qing_g, valid 1898–1912) that the instruments name. No treaty ever drew exact borders.
* Leased territories, cessions and treaty ports are points only. No boundary is invented.
"""
from __future__ import annotations

import json
import logging
from collections import defaultdict
from pathlib import Path
from typing import Any

from shapely.geometry import mapping
from shapely.ops import unary_union

from ..config import ROOT
from .store import AtlasStore

log = logging.getLogger("atlas.foreign_influence")

CURATED_FILE = ROOT / "data" / "curated" / "foreign_influence.json"
SOURCE_ID = "curated:foreign_influence"
SPHERE_KINDS = {"sphere", "railway_sphere", "interest", "treaty_restraint", "divided"}
TERRITORY_KINDS = {"leased_territory", "cession", "treaty_administration"}
CONFIDENCE = {"high", "medium", "low"}
# province outlines used for every sphere (see meta.geometry_basis)
GEOMETRY_YEAR = 1905
SIMPLIFY_DEG = 0.02
CHINA_BBOX = (70.0, 15.0, 140.0, 55.0)  # lon_min, lat_min, lon_max, lat_max


class FeatureDataError(ValueError):
    """The curated foreign-influence file is inconsistent."""


def load_curated(path: Path | None = None) -> dict:
    return json.loads((path or CURATED_FILE).read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------------------- validation
def validate(data: dict) -> list[str]:
    """Return a list of human-readable problems (empty = valid)."""
    errs: list[str] = []
    powers = data.get("powers", {})
    sources = data.get("sources", {})
    instruments = {i["id"]: i for i in data.get("instruments", [])}
    if len(instruments) != len(data.get("instruments", [])):
        errs.append("duplicate instrument ids")

    for sid, s in sources.items():
        for k in ("title", "url", "citation", "kind"):
            if not s.get(k):
                errs.append(f"source {sid}: missing {k}")
        if s.get("url") and not str(s["url"]).startswith("https://"):
            errs.append(f"source {sid}: url must be https")
    for iid, ins in instruments.items():
        for k in ("date", "name_zh", "name_en", "type", "summary_zh", "sources"):
            if not ins.get(k):
                errs.append(f"instrument {iid}: missing {k}")
        for sid in ins.get("sources", []):
            if sid not in sources:
                errs.append(f"instrument {iid}: unknown source {sid}")
        for p in ins.get("parties", []):
            if p not in powers:
                errs.append(f"instrument {iid}: unknown power {p}")

    seen: set[str] = set()

    def common(kind_label: str, f: dict, ids: set[str]) -> None:
        fid = f.get("id", "?")
        if fid in seen:
            errs.append(f"duplicate feature id {fid}")
        seen.add(fid)
        if f.get("confidence_level") not in CONFIDENCE:
            errs.append(f"{kind_label} {fid}: bad confidence_level")
        vf, vt = f.get("valid_from"), f.get("valid_to")
        if not isinstance(vf, int) or not isinstance(vt, int) or vf >= vt:
            errs.append(f"{kind_label} {fid}: invalid interval [{vf}, {vt})")
        if not f.get("sources"):
            errs.append(f"{kind_label} {fid}: no sources")
        for sid in f.get("sources", []):
            if sid not in sources:
                errs.append(f"{kind_label} {fid}: unknown source {sid}")
        for iid in ids:
            if iid not in instruments:
                errs.append(f"{kind_label} {fid}: unknown instrument {iid}")

    for s in data.get("spheres", []):
        common("sphere", s, set(s.get("instruments", [])))
        if s.get("kind") not in SPHERE_KINDS:
            errs.append(f"sphere {s['id']}: bad kind {s.get('kind')}")
        if s.get("power") not in powers:
            errs.append(f"sphere {s['id']}: unknown power {s.get('power')}")
        for p in s.get("powers", []):
            if p not in powers:
                errs.append(f"sphere {s['id']}: unknown power {p}")
        if not s.get("provinces"):
            errs.append(f"sphere {s['id']}: no provinces")
        if not s.get("instruments"):
            errs.append(f"sphere {s['id']}: no instruments (a sphere needs a documented basis)")

    for t in data.get("territories", []):
        common("territory", t, set(t.get("instruments", [])))
        if t.get("kind") not in TERRITORY_KINDS:
            errs.append(f"territory {t['id']}: bad kind {t.get('kind')}")
        _check_point(errs, "territory", t)
        ph = t.get("phases") or []
        if not ph:
            errs.append(f"territory {t['id']}: no phases")
        else:
            if ph[0]["from"] != t["valid_from"] or ph[-1]["to"] != t["valid_to"]:
                errs.append(f"territory {t['id']}: phases do not span [{t['valid_from']}, {t['valid_to']})")
            for a, b in zip(ph, ph[1:]):
                if a["to"] != b["from"]:
                    errs.append(f"territory {t['id']}: phases are not contiguous at {a['to']}")
            for p in ph:
                if p["holder"] not in powers:
                    errs.append(f"territory {t['id']}: unknown holder {p['holder']}")
                if p["from"] >= p["to"]:
                    errs.append(f"territory {t['id']}: empty phase {p}")

    for p in data.get("ports", []):
        common("port", p, set())
        _check_point(errs, "port", p)
        t = p.get("treaty", "")
        if t not in instruments and not str(t).startswith("chronology"):
            errs.append(f"port {p['id']}: treaty {t!r} is neither an instrument id nor a 'chronology …' note")
        ey = p.get("effective_year")
        if ey is not None and p["valid_from"] != ey:
            errs.append(f"port {p['id']}: valid_from {p['valid_from']} != effective_year {ey}")
        if ey is None and p["valid_from"] != p.get("treaty_year"):
            errs.append(f"port {p['id']}: without effective_year valid_from must equal treaty_year")
    return errs


def _check_point(errs: list[str], label: str, f: dict) -> None:
    lon, lat = f.get("lon"), f.get("lat")
    if not isinstance(lon, (int, float)) or not isinstance(lat, (int, float)):
        errs.append(f"{label} {f.get('id')}: missing coordinates")
        return
    x0, y0, x1, y1 = CHINA_BBOX
    if not (x0 <= lon <= x1 and y0 <= lat <= y1):
        errs.append(f"{label} {f['id']}: coordinates {lon},{lat} outside the China bounding box")
    if not f.get("coordinate_source"):
        errs.append(f"{label} {f['id']}: no coordinate_source")


# ---------------------------------------------------------------------------------------- assembly
def _province_geoms(store: AtlasStore) -> dict[str, Any]:
    from . import atlas_service as svc
    res = svc.resolve(store, GEOMETRY_YEAR, "jiangshan", layer="admin_region")
    by_name: dict[str, list] = defaultdict(list)
    for f in store.snapshot_features(res):
        if f.geom is not None:
            by_name[f.props["name_zh"]].append(f.geom)
    return {k: unary_union(v) for k, v in by_name.items()}, res


def _provenance(data: dict, src_ids: list[str]) -> dict:
    srcs = data["sources"]
    first = srcs[src_ids[0]]
    return {
        "source_id": SOURCE_ID,
        "source_ids": src_ids,
        "source_url": first["url"],
        "citation": "；".join(f"{srcs[s]['title']} — {srcs[s]['citation']}" for s in src_ids),
        "license": data["meta"]["license"],
    }


def build_payload(store: AtlasStore, data: dict | None = None) -> dict:
    """Assemble the full static payload (all years). Filtering by year happens in ``for_year`` / the client."""
    data = data or load_curated()
    errs = validate(data)
    if errs:
        raise FeatureDataError("; ".join(errs[:8]) + (f" … (+{len(errs) - 8} more)" if len(errs) > 8 else ""))
    meta = data["meta"]
    prov, res = _province_geoms(store)

    spheres = []
    for s in data["spheres"]:
        missing = [n for n in s["provinces"] + s.get("partial_provinces", []) if n not in prov]
        if missing:
            raise FeatureDataError(f"sphere {s['id']}: provinces not in snapshot {res.snapshot_id}: {missing}")
        geom = unary_union([prov[n] for n in s["provinces"]]).simplify(SIMPLIFY_DEG, preserve_topology=True)
        rp = geom.representative_point()  # always inside the polygon, unlike the centroid of a multi-province union
        props = {
            "id": s["id"], "layer": "foreign_sphere", "kind": s["kind"], "power": s["power"],
            "label": [round(rp.x, 3), round(rp.y, 3)],
            "powers": s.get("powers") or [s["power"]],
            "name_zh": s["name_zh"], "name_en": s["name_en"],
            "provinces": s["provinces"], "partial_provinces": s.get("partial_provinces", []),
            "valid_from": s["valid_from"], "valid_to": s["valid_to"],
            "basis_zh": s["basis_zh"], "notes_zh": s.get("notes_zh"),
            "instrument_ids": s["instruments"],
            "temporal_precision": "year",
            "spatial_precision": f"province-level proxy (Jiangshan {res.snapshot_id} outlines); no treaty boundary exists",
            "confidence_level": s["confidence_level"],
            "reconstruction_method": "union of the province polygons named in the instruments; claim, not control",
            "data_label": "Approximate",
            "is_territory": False, "control_type": None, "counts_in_polity_area": False,
            **_provenance(data, s["sources"]),
        }
        spheres.append({"type": "Feature", "id": s["id"], "geometry": mapping(geom), "properties": props})

    points = []
    for t in data["territories"]:
        props = {
            "id": t["id"], "layer": "foreign_territory", "kind": t["kind"],
            "name_zh": t["name_zh"], "name_en": t["name_en"],
            "valid_from": t["valid_from"], "valid_to": t["valid_to"], "phases": t["phases"],
            "area_km2": t.get("area_km2"), "area_source": t.get("area_source"),
            "notes_zh": t.get("notes_zh"), "instrument_ids": t.get("instruments", []),
            "temporal_precision": "year",
            "spatial_precision": f"point only, no boundary data ({t['coordinate_source']})",
            "confidence_level": t["confidence_level"],
            "reconstruction_method": "treaty text and cited literature; position is a modern settlement proxy",
            "data_label": "Recorded",
            "is_territory": False, "control_type": None, "counts_in_polity_area": False,
            **_provenance(data, t["sources"]),
        }
        points.append({"type": "Feature", "id": t["id"], "geometry": {"type": "Point", "coordinates": [t["lon"], t["lat"]]},
                       "properties": props})
    for p in data["ports"]:
        props = {
            "id": p["id"], "layer": "treaty_port", "kind": "treaty_port",
            "name_zh": p["name_zh"], "name_en": p["name_en"],
            "valid_from": p["valid_from"], "valid_to": p["valid_to"],
            "treaty": p["treaty"], "treaty_year": p["treaty_year"], "effective_year": p["effective_year"],
            "year_basis": "effective_year" if p["effective_year"] is not None else "treaty_year",
            "notes_zh": p.get("notes_zh"),
            "temporal_precision": "year",
            "spatial_precision": f"modern city centroid proxy ({p['coordinate_source']})",
            "confidence_level": p["confidence_level"],
            "reconstruction_method": "treaty or decree text; opening year from customs compilations",
            "data_label": "Recorded",
            "is_territory": False, "control_type": None, "counts_in_polity_area": False,
            **_provenance(data, p["sources"]),
        }
        points.append({"type": "Feature", "id": p["id"], "geometry": {"type": "Point", "coordinates": [p["lon"], p["lat"]]},
                       "properties": props})

    used_sources = {sid for f in spheres + points for sid in f["properties"]["source_ids"]}
    used_sources |= {sid for i in data["instruments"] for sid in i["sources"]}
    years = [f["properties"]["valid_from"] for f in spheres + points]
    ends = [f["properties"]["valid_to"] for f in spheres + points]
    return {
        "meta": {k: meta[k] for k in ("id", "title_zh", "title_en", "version", "verified_on", "scope_zh", "warning_zh",
                                       "warning_en", "year_rule", "license", "data_labels", "geometry_basis")},
        "year_range": [min(years), max(ends)],
        "powers": data["powers"],
        "instruments": {i["id"]: i for i in data["instruments"]},
        "sources": {k: v for k, v in data["sources"].items() if k in used_sources},
        "geometry_snapshot": res.snapshot_id,
        "spheres": {"type": "FeatureCollection", "features": spheres},
        "points": {"type": "FeatureCollection", "features": points},
    }


def for_year(payload: dict, year: int) -> dict:
    """Filter a full payload down to the features valid in ``year`` (valid_to is exclusive)."""
    def live(f: dict) -> bool:
        p = f["properties"]
        return p["valid_from"] <= year < p["valid_to"]

    out = {k: v for k, v in payload.items() if k not in ("spheres", "points")}
    out["year"] = year
    out["spheres"] = {"type": "FeatureCollection", "features": [f for f in payload["spheres"]["features"] if live(f)]}
    pts = []
    for f in payload["points"]["features"]:
        if not live(f):
            continue
        p = dict(f["properties"])
        for ph in p.get("phases") or []:
            if ph["from"] <= year < ph["to"]:
                p["holder"] = ph["holder"]
                p["status_zh"] = ph["status_zh"]
        pts.append({**f, "properties": p})
    out["points"] = {"type": "FeatureCollection", "features": pts}
    return out


def get_payload(store: AtlasStore) -> dict:
    cached = getattr(store, "_foreign_influence", None)
    if cached is None:
        cached = build_payload(store)
        store._foreign_influence = cached  # type: ignore[attr-defined]
    return cached
