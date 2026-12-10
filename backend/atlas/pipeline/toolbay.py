"""Adapter for keosu/cnhistory (raster-traced Toolbay history-map colours).

LICENCE WARNING: the upstream repository carries no licence and its data were
extracted from toolbay.cc. It is treated as *research-only*: processed locally,
flagged ``redistributable = false`` and excluded from exports unless explicitly requested.

The source gives colour patches without a colour→polity table (polity_id = null).
Names are attached here by a spatial join of the source's own label anchors
(points) to the patches of the same interval; the assignment method is recorded
on every feature ("label_join"), and patches with no anchor stay unnamed.
"""
from __future__ import annotations

from collections import defaultdict
from pathlib import Path
from typing import Iterator

from shapely import STRtree
from shapely.geometry import Point, shape

from ..gis.geometry import geodesic_area_km2, make_valid_polygonal
from ..models.enums import ControlType, LayerKind
from .common import RAW, feature, read_json

SOURCE_ID = "toolbay"
BASE = RAW / SOURCE_ID
SOURCE_MAX_YEAR = 2017


def _label_periods(base: Path) -> list[dict]:
    ents = read_json(base / "data/focus/entities.json")
    out = []
    for e in ents:
        for p in e.get("periods", []):
            pos = p.get("label_position")
            if not pos:
                continue
            out.append({
                "entity_id": e["id"], "period_id": p["id"],
                "start": p["start_year"], "end": p["end_year"],
                "zh": (p.get("names") or {}).get("zh"), "en": (p.get("names") or {}).get("en"),
                "level": p.get("display_level", 9), "pt": Point(pos),
            })
    return out


def territories(base: Path = BASE, min_year: int = -770) -> Iterator[dict]:
    timeline = read_json(base / "data/focus/territory-timeline.curated.json")
    labels = _label_periods(base)
    for it in timeline:
        y0, y1 = it["start_year"], it["end_year"]
        if y1 <= min_year:
            continue
        y1 = min(y1, SOURCE_MAX_YEAR + 1)
        path = base / it["path"]
        if not path.exists() or y0 >= y1:
            continue
        fc = read_json(path)
        feats = [(i, f) for i, f in enumerate(fc["features"]) if f.get("geometry")]
        geoms = []
        for _, f in feats:
            geoms.append(make_valid_polygonal(shape(f["geometry"])))
        valid = [(i, f, g) for (i, f), g in zip(feats, geoms) if g is not None]
        if not valid:
            continue
        tree = STRtree([g for _, _, g in valid])
        active = [lb for lb in labels if lb["start"] <= y0 < lb["end"]]
        hits: dict[int, list[dict]] = defaultdict(list)
        for lb in active:
            for k in tree.query(lb["pt"], predicate="within"):
                hits[int(k)].append(lb)
        for k, (i, f, g) in enumerate(valid):
            p = f["properties"]
            names = sorted(hits.get(k, []), key=lambda lb: (lb["level"], lb["zh"] or ""))
            primary = names[0] if names else None
            curated_pid = p.get("polity_id")
            yield feature(g, {
                "id": f"tb-{y0}-{i}", "layer": LayerKind.TERRITORY.value, "source_id": SOURCE_ID,
                "snapshot_id": Path(it["path"]).stem,
                "name_zh": primary["zh"] if primary else "（未识别色块）",
                "name_en": primary["en"] if primary else "(unidentified patch)",
                "polity_name_zh": primary["zh"] if primary else None,
                "polity_name_en": primary["en"] if primary else None,
                "parent_polity_zh": None,
                "labels_in_patch": [lb["zh"] for lb in names],
                "polity_assignment": ("upstream_editorial_correction" if curated_pid else
                                      ("label_join" if primary else "unassigned")),
                "role_raw": "colour_patch",
                "control_type": ControlType.UNKNOWN.value,
                "control_basis": "not stated by source",
                "is_main": False, "color": None, "source_color": p.get("source_color"), "anchor": None,
                "valid_from": y0, "valid_to": y1, "data_year": None,
                "temporal_precision": "year",
                "spatial_precision": "raster trace, ~0.1° pixels, inferred georeferencing",
                "confidence_level": "low",
                "reconstruction_method": "toolbay: raster colour patch traced to polygon (cnhistory)",
                "area_km2": round(geodesic_area_km2(g), 1),
                "redistributable": False,
                "notes": "Research-only source: no licence identified upstream.",
            })


def rulers(base: Path = BASE) -> list[dict]:
    """Ruler tenures joined with the names of their source entity (research-only)."""
    ents = {e["id"]: e for e in read_json(base / "data/focus/entities.json")}
    out = []
    for r in read_json(base / "data/focus/rulers.json"):
        e = ents.get(r["entity_id"])
        if not e:
            continue
        names = sorted({(p.get("names") or {}).get("zh") for p in e.get("periods", [])
                        if p["start_year"] < r["end_year"] and r["start_year"] < p["end_year"]} - {None})
        abbr = sorted({(p.get("abbreviations") or {}).get("zh") for p in e.get("periods", [])
                       if p["start_year"] < r["end_year"] and r["start_year"] < p["end_year"]} - {None})
        out.append({
            "id": r["id"], "entity_id": r["entity_id"], "polity_names_zh": names, "polity_abbr_zh": abbr,
            "ruler_zh": (r.get("names") or {}).get("zh"), "ruler_en": (r.get("names") or {}).get("en"),
            "role_zh": (r.get("role") or {}).get("zh"), "role_en": (r.get("role") or {}).get("en"),
            "valid_from": r["start_year"], "valid_to": min(r["end_year"], SOURCE_MAX_YEAR + 1),
            "source_id": SOURCE_ID, "redistributable": False,
        })
    return out
