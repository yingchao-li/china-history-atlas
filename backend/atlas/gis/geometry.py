"""Geometry helpers: validity repair, geodesic measures, simplification."""
from __future__ import annotations

import math
from functools import lru_cache
from typing import Iterable

import numpy as np
import shapely
from pyproj import Geod, Transformer
from shapely.geometry import (GeometryCollection, LineString, MultiLineString, MultiPolygon, Point,
                              Polygon, mapping, shape)
from shapely.geometry.base import BaseGeometry

GEOD = Geod(ellps="WGS84")
# Equal-area projection centred on China (Albers, standard parallels 25N/47N) used for
# planar overlay metrics (Hausdorff, buffers). Areas are always computed geodesically.
CHINA_ALBERS = "+proj=aea +lat_1=25 +lat_2=47 +lat_0=0 +lon_0=105 +datum=WGS84 +units=m +no_defs"


@lru_cache(maxsize=4)
def _transformer(dst: str = CHINA_ALBERS) -> Transformer:
    return Transformer.from_crs("EPSG:4326", dst, always_xy=True)


def to_albers(geom: BaseGeometry) -> BaseGeometry:
    tr = _transformer()

    def _fn(coords):
        x, y = tr.transform(coords[:, 0], coords[:, 1])
        return np.column_stack([x, y])

    return shapely.transform(geom, _fn)


def make_valid_polygonal(geom: BaseGeometry | None) -> BaseGeometry | None:
    """Repair a polygonal geometry, keeping only its polygonal parts."""
    if geom is None or geom.is_empty:
        return None
    if not geom.is_valid:
        geom = shapely.make_valid(geom)
    if isinstance(geom, (Polygon, MultiPolygon)):
        return geom
    if isinstance(geom, GeometryCollection):
        polys = [g for g in geom.geoms if isinstance(g, (Polygon, MultiPolygon))]
        if not polys:
            return None
        out = shapely.union_all(polys)
        return out if not out.is_empty else None
    return None


def make_valid_linear(geom: BaseGeometry | None) -> BaseGeometry | None:
    if geom is None or geom.is_empty:
        return None
    if isinstance(geom, (LineString, MultiLineString)):
        return geom
    if isinstance(geom, GeometryCollection):
        lines = [g for g in geom.geoms if isinstance(g, (LineString, MultiLineString))]
        return shapely.union_all(lines) if lines else None
    return None


def geodesic_area_km2(geom: BaseGeometry | None) -> float:
    """Ellipsoidal (WGS84) area in km² for polygonal geometries."""
    if geom is None or geom.is_empty:
        return 0.0
    if isinstance(geom, (Polygon, MultiPolygon)):
        area, _ = GEOD.geometry_area_perimeter(geom)
        return abs(area) / 1e6
    if isinstance(geom, GeometryCollection):
        return sum(geodesic_area_km2(g) for g in geom.geoms)
    return 0.0


def geodesic_length_km(geom: BaseGeometry | None) -> float:
    if geom is None or geom.is_empty:
        return 0.0
    if isinstance(geom, (LineString, MultiLineString)):
        return GEOD.geometry_length(geom) / 1000.0
    if isinstance(geom, GeometryCollection):
        return sum(geodesic_length_km(g) for g in geom.geoms)
    return 0.0


def round_coords(geom: BaseGeometry, ndigits: int = 4) -> BaseGeometry:
    return shapely.set_precision(geom, 10 ** (-ndigits)) if geom is not None else geom


def simplify(geom: BaseGeometry, tolerance_deg: float) -> BaseGeometry:
    if tolerance_deg <= 0:
        return geom
    out = geom.simplify(tolerance_deg, preserve_topology=True)
    return out if not out.is_empty else geom


def zoom_tolerance(zoom: float | None) -> float:
    """Simplification tolerance (degrees) appropriate for a web-map zoom level."""
    if zoom is None:
        return 0.0
    # ~ half a pixel at 256px tiles: 360 / (256 * 2^z) / 2
    return max(0.0, 360.0 / (256 * (2 ** max(zoom, 0))) / 2)


def bbox_polygon(bbox: Iterable[float]) -> Polygon:
    w, s, e, n = bbox
    return Polygon([(w, s), (e, s), (e, n), (w, n)])


def geom_from_geojson(obj: dict) -> BaseGeometry:
    return shape(obj)


def geom_to_geojson(geom: BaseGeometry) -> dict:
    return mapping(geom)


def representative_point(geom: BaseGeometry) -> Point:
    return geom.representative_point()


def haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))
