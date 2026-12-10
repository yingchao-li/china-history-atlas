"""Adapter for aourednik/historical-basemaps (GPL-3.0).

Each world snapshot ``world_<year>.geojson`` is a single nominal year. It is
*carried forward* until the next snapshot (temporal_precision = "snapshot"),
and the API always reports the gap between the requested year and the data year.

Chinese labels are year-aware; labels that are wrong for their own snapshot year are corrected visibly
(``label_corrected_from`` + note), never silently — see ``atlas/models/hb_labels.py``.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Iterator

from shapely.geometry import shape

from ..gis.geometry import bbox_polygon, geodesic_area_km2, make_valid_polygonal
from ..models import hb_labels
from ..models.enums import ControlType, LayerKind
from .common import RAW, ROI, feature, read_json

SOURCE_ID = "hb"
BASE = RAW / SOURCE_ID / "geojson"
LAST_VALID_TO = 2027  # last snapshot (2012) carried to the end of the supported range

PRECISION_TEXT = {1: "approximate (BORDERPRECISION=1)", 2: "moderately precise (BORDERPRECISION=2)",
                  3: "determined by international law (BORDERPRECISION=3)"}

# Chinese names and upstream label corrections live in models/hb_labels.py (shared with the API, which applies
# them to snapshots built before that module existed).
NAME_ZH = hb_labels.TRANSLATIONS  # kept for backwards compatibility of imports


def parse_year(path: Path) -> int:
    m = re.match(r"world_(bc)?(\d+)\.geojson$", path.name)
    if not m:
        raise ValueError(path.name)
    y = int(m.group(2))
    return -y if m.group(1) else y


def snapshot_files(base: Path = BASE) -> list[tuple[int, Path]]:
    items = sorted((parse_year(p), p) for p in base.glob("world_*.geojson"))
    return items


def intervals(items: list[tuple[int, Path]]) -> list[tuple[int, int, Path]]:
    out = []
    for i, (y, p) in enumerate(items):
        nxt = items[i + 1][0] if i + 1 < len(items) else LAST_VALID_TO
        out.append((y, nxt, p))
    return out


def territories(base: Path = BASE, roi=ROI, min_year: int = -1000) -> Iterator[dict]:
    clip = bbox_polygon(roi)
    for y0, y1, path in intervals(snapshot_files(base)):
        if y1 <= min_year:
            continue
        fc = read_json(path)
        for i, f in enumerate(fc["features"]):
            if not f.get("geometry"):
                continue
            g = make_valid_polygonal(shape(f["geometry"]))
            if g is None or not g.intersects(clip):
                continue
            g = make_valid_polygonal(g.intersection(clip))
            if g is None or g.area < 1e-4:
                continue
            p = f["properties"] or {}
            name = p.get("NAME")
            subj = p.get("SUBJECTO")
            prec = p.get("BORDERPRECISION")
            # SUBJECTO differing from NAME means "authority exercised by" another power. The
            # nature of that authority (colony, protectorate, vassal...) is not encoded → unknown.
            subject_of = subj if subj and name and subj != name and subj not in ("1",) else None
            yield feature(g, hb_labels.relabel({
                "id": f"hb-{y0}-{i}", "layer": LayerKind.TERRITORY.value, "source_id": SOURCE_ID,
                "snapshot_id": path.stem,
                "name_zh": None,  # set by hb_labels.relabel (year-aware, with visible corrections)
                "name_en": name or "(unnamed area)",
                "polity_name_zh": None,
                "polity_name_en": subject_of or name,
                "parent_polity_zh": None,
                "role_raw": "subject" if subject_of else ("unnamed" if not name else "polity"),
                "control_type": ControlType.UNKNOWN.value,
                "control_basis": (f"source SUBJECTO='{subject_of}' (nature of authority not stated)"
                                  if subject_of else "not stated by source"),
                "is_main": False,
                "color": None, "anchor": None,
                "valid_from": y0, "valid_to": y1, "data_year": y0,
                "temporal_precision": "snapshot",
                "spatial_precision": PRECISION_TEXT.get(prec, "unknown"),
                "border_precision": prec,
                "confidence_level": "low" if prec in (1, None) else ("medium" if prec == 2 else "high"),
                "reconstruction_method": "historical-basemaps: world-scale compiled basemap, carried forward to next snapshot",
                "part_of": p.get("PARTOF"),
                "area_km2": round(geodesic_area_km2(g), 1),
                "label_issue": None,
                "notes": None,
            }))
