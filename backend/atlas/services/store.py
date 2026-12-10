"""Read-only access to the validated data layer with temporal resolution.

Territories / admin regions are partitioned by snapshot on disk and indexed in
``catalog.sqlite``; small layers (hydrology, corridors, events, cities, modern,
reference) are loaded once into memory. Nothing here ever invents geometry:
when no snapshot contains the requested year the result says so explicitly.
"""
from __future__ import annotations

import json
import sqlite3
import threading
from dataclasses import asdict, dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterable

from shapely.geometry import box, mapping, shape
from shapely.geometry.base import BaseGeometry

from ..config import RESEARCH_ONLY_SOURCES, settings
from ..gis.geometry import simplify, zoom_tolerance
from ..temporal.calendar import OPEN_END, OPEN_START, format_year, in_interval, years_between

SMALL_LAYERS = {
    "historical_hydro": "layers/historical_hydro.geojson",
    "corridors": "layers/corridors.geojson",
    "events_jiangshan": "layers/events_jiangshan.geojson",
    "events_yellow_river": "layers/events_yellow_river.geojson",
    "cities": "layers/cities.geojson",
    "modern_claim": "layers/modern_claim.geojson",
    "modern_control": "layers/modern_control.geojson",
    "modern_disputed": "layers/modern_disputed.geojson",
    "maritime_claim": "layers/maritime_claim.geojson",
    "ref_rivers": "layers/ref_rivers.geojson",
    "ref_lakes": "layers/ref_lakes.geojson",
    "ref_coastline": "layers/ref_coastline.geojson",
    "ref_land": "layers/ref_land.geojson",
    "ref_physical_regions": "layers/ref_physical_regions.geojson",
}


@dataclass
class Resolution:
    """How a requested year was matched to stored data (always returned to the client)."""
    requested_year: int
    source_id: str | None
    layer: str
    snapshot_id: str | None
    valid_from: int | None
    valid_to: int | None
    data_year: int | None
    mode: str                 # exact_snapshot | carried_forward | interval | gap_fill | unavailable
    gap_years: int | None
    temporal_precision: str | None
    caption_zh: str | None = None
    note_zh: str | None = None
    research_only: bool = False

    def as_dict(self) -> dict:
        return asdict(self)


@dataclass
class Feat:
    props: dict
    geom: BaseGeometry | None

    @property
    def valid_from(self):
        return self.props.get("valid_from")

    @property
    def valid_to(self):
        return self.props.get("valid_to")


def _load_feats(path: Path) -> list[Feat]:
    fc = json.loads(path.read_text(encoding="utf-8"))
    return [Feat(f["properties"], shape(f["geometry"]) if f.get("geometry") else None) for f in fc["features"]]


class AtlasStore:
    def __init__(self, data_dir: Path | None = None):
        self.root = Path(data_dir or settings.data_dir)
        if not (self.root / "catalog.sqlite").exists():
            raise FileNotFoundError(
                f"validated data not found in {self.root}. Run: python scripts/build_data.py")
        self._lock = threading.Lock()
        self.db = sqlite3.connect(f"file:{self.root / 'catalog.sqlite'}?mode=ro", uri=True, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self._small: dict[str, list[Feat]] = {}
        self._json: dict[str, Any] = {}
        self._snapshot_cache = lru_cache(maxsize=256)(self._read_snapshot)

    # ------------------------------------------------------------------ catalog helpers
    def query(self, sql: str, args: Iterable = ()) -> list[sqlite3.Row]:
        with self._lock:
            return list(self.db.execute(sql, tuple(args)))

    def sources_with(self, layer: str = "territory") -> list[str]:
        return [r[0] for r in self.query("SELECT DISTINCT source_id FROM snapshots WHERE layer=?", (layer,))]

    def json(self, name: str) -> Any:
        if name not in self._json:
            self._json[name] = json.loads((self.root / name).read_text(encoding="utf-8"))
        return self._json[name]

    # ------------------------------------------------------------------ temporal resolution
    def resolve(self, source_id: str, year: int, layer: str = "territory") -> Resolution:
        row = self.query(
            "SELECT * FROM snapshots WHERE source_id=? AND layer=? AND valid_from<=? AND valid_to>? "
            "ORDER BY valid_from DESC LIMIT 1", (source_id, layer, year, year))
        research = source_id in RESEARCH_ONLY_SOURCES
        if row:
            r = row[0]
            if r["temporal_precision"] == "snapshot":
                gap = years_between(r["data_year"], year)
                mode = "exact_snapshot" if gap == 0 else "carried_forward"
                note = None if gap == 0 else (
                    f"沿用{format_year(r['data_year'])}断面（相差{gap}年；下一断面始于{format_year(r['valid_to'])}）")
                return Resolution(year, source_id, layer, r["snapshot_id"], r["valid_from"], r["valid_to"],
                                  r["data_year"], mode, gap, "snapshot", r["caption_zh"], note, research)
            return Resolution(year, source_id, layer, r["snapshot_id"], r["valid_from"], r["valid_to"], None,
                              "interval", 0, r["temporal_precision"], r["caption_zh"],
                              f"该断面适用于{format_year(r['valid_from'])}至{format_year(r['valid_to'])}前", research)
        prev = self.query(
            "SELECT * FROM snapshots WHERE source_id=? AND layer=? AND valid_to<=? ORDER BY valid_to DESC LIMIT 1",
            (source_id, layer, year))
        nxt = self.query(
            "SELECT * FROM snapshots WHERE source_id=? AND layer=? AND valid_from>? ORDER BY valid_from ASC LIMIT 1",
            (source_id, layer, year))
        if prev and nxt:   # an internal gap (e.g. jiangshan has no phase for 316)
            p = prev[0]
            gap = years_between(p["valid_to"], year) + 1
            if gap <= settings.max_gap_fill_years:
                return Resolution(year, source_id, layer, p["snapshot_id"], p["valid_from"], p["valid_to"],
                                  p["data_year"], "gap_fill", gap, p["temporal_precision"], p["caption_zh"],
                                  f"数据源在{format_year(year)}无断面，沿用前一断面（{gap}年）", research)
        return Resolution(year, source_id, layer, None, None, None, None, "unavailable", None, None, None,
                          f"{source_id} 在{format_year(year)}没有{layer}数据", research)

    def resolve_auto(self, year: int, layer: str = "territory") -> Resolution:
        """First source (in priority order) that has data; a short internal gap of the
        preferred source is bridged rather than switching sources for a single year."""
        fallback: Resolution | None = None
        for src in settings.auto_sources:
            if src in RESEARCH_ONLY_SOURCES and not settings.enable_research_only:
                continue
            if src not in self.sources_with(layer):
                continue
            r = self.resolve(src, year, layer)
            if r.mode in ("interval", "exact_snapshot", "gap_fill"):
                return r
            if r.mode == "carried_forward" and fallback is None:
                fallback = r
        return fallback or Resolution(year, None, layer, None, None, None, None, "unavailable", None, None, None,
                                      "所有数据源在该年份均无数据")

    # ------------------------------------------------------------------ snapshot features
    def _read_snapshot(self, source_id: str, layer: str, snapshot_id: str) -> list[Feat]:
        row = self.query("SELECT path FROM snapshots WHERE source_id=? AND layer=? AND snapshot_id=?",
                         (source_id, layer, snapshot_id))
        if not row:
            return []
        feats = _load_feats(self.root / row[0]["path"])
        if source_id == "hb" and layer == "territory":
            # year-aware Chinese labels and visible corrections of upstream errors (also for data built earlier)
            from ..models.hb_labels import relabel
            feats = [Feat(relabel(f.props), f.geom) for f in feats]
        return feats

    def snapshot_by_id(self, source_id: str, layer: str, snapshot_id: str) -> list[Feat]:
        """Features of one named snapshot (cached), independent of any requested year."""
        return self._snapshot_cache(source_id, layer, snapshot_id)

    def snapshot_validity(self, source_id: str, layer: str, snapshot_id: str) -> tuple[int, int] | None:
        row = self.query("SELECT valid_from, valid_to FROM snapshots WHERE source_id=? AND layer=? AND snapshot_id=?",
                         (source_id, layer, snapshot_id))
        return (row[0]["valid_from"], row[0]["valid_to"]) if row else None

    def snapshot_features(self, res: Resolution) -> list[Feat]:
        if res.snapshot_id is None or res.source_id is None:
            return []
        return self._snapshot_cache(res.source_id, res.layer, res.snapshot_id)

    # ------------------------------------------------------------------ small layers
    def small(self, name: str) -> list[Feat]:
        if name not in self._small:
            p = self.root / SMALL_LAYERS[name]
            self._small[name] = _load_feats(p) if p.exists() else []
        return self._small[name]

    def small_at(self, name: str, year: int | None) -> list[Feat]:
        feats = self.small(name)
        if year is None:
            return feats
        return [f for f in feats if in_interval(year, f.valid_from, f.valid_to)]


# ---------------------------------------------------------------------- serialisation
def filter_bbox(feats: list[Feat], bbox: tuple[float, float, float, float] | None) -> list[Feat]:
    if not bbox:
        return feats
    b = box(*bbox)
    return [f for f in feats if f.geom is not None and f.geom.intersects(b)]


_simplify_cache: dict[tuple[str, float], dict] = {}


def to_fc(feats: list[Feat], zoom: float | None = None, props_keep: set[str] | None = None,
          extra: dict | None = None) -> dict:
    tol = round(zoom_tolerance(zoom), 5) if zoom is not None else 0.0
    out = []
    for f in feats:
        props = f.props if props_keep is None else {k: v for k, v in f.props.items() if k in props_keep}
        geom = None
        if f.geom is not None:
            key = (f.props.get("id"), tol)
            if tol > 0 and key in _simplify_cache:
                geom = _simplify_cache[key]
            else:
                g = simplify(f.geom, tol) if tol > 0 and f.geom.geom_type != "Point" else f.geom
                geom = mapping(g)
                if tol > 0 and len(_simplify_cache) < 200_000:
                    _simplify_cache[key] = geom
        out.append({"type": "Feature", "id": f.props.get("id"), "geometry": geom, "properties": props})
    fc = {"type": "FeatureCollection", "features": out}
    if extra:
        fc.update(extra)
    return fc


_store: AtlasStore | None = None


def get_store() -> AtlasStore:
    global _store
    if _store is None:
        _store = AtlasStore()
    return _store


def set_store(store: AtlasStore | None) -> None:
    global _store
    _store = store
