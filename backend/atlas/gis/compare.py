"""Polygon comparison metrics between two territorial reconstructions."""
from __future__ import annotations

from shapely.geometry import mapping
from shapely.geometry.base import BaseGeometry

from .geometry import geodesic_area_km2, make_valid_polygonal, to_albers


def polygon_metrics(a: BaseGeometry | None, b: BaseGeometry | None) -> dict:
    a = make_valid_polygonal(a)
    b = make_valid_polygonal(b)
    if a is None or b is None:
        return {"available": False, "reason": "one side has no polygonal geometry"}
    inter = make_valid_polygonal(a.intersection(b))
    union = make_valid_polygonal(a.union(b))
    sym = make_valid_polygonal(a.symmetric_difference(b))
    only_a = make_valid_polygonal(a.difference(b))
    only_b = make_valid_polygonal(b.difference(a))
    area_a, area_b = geodesic_area_km2(a), geodesic_area_km2(b)
    area_i, area_u = geodesic_area_km2(inter), geodesic_area_km2(union)
    pa, pb = to_albers(a.boundary), to_albers(b.boundary)
    hausdorff = pa.hausdorff_distance(pb) / 1000
    # symmetric mean boundary distance
    def mean_d(x, y, n=300):
        L = x.length
        if L == 0:
            return 0.0
        return sum(x.interpolate(L * i / (n - 1)).distance(y) for i in range(n)) / n
    mbd = (mean_d(pa, pb) + mean_d(pb, pa)) / 2 / 1000
    return {
        "available": True,
        "area_a_km2": round(area_a, 1), "area_b_km2": round(area_b, 1),
        "intersection_km2": round(area_i, 1), "union_km2": round(area_u, 1),
        "symmetric_difference_km2": round(geodesic_area_km2(sym), 1),
        "only_a_km2": round(geodesic_area_km2(only_a), 1), "only_b_km2": round(geodesic_area_km2(only_b), 1),
        "iou": round(area_i / area_u, 4) if area_u else None,
        "geodesic_area_difference_km2": round(area_b - area_a, 1),
        "hausdorff_km": round(hausdorff, 1),
        "mean_boundary_distance_km": round(mbd, 1),
        "geometries": {
            "intersection": mapping(inter) if inter is not None else None,
            "union": mapping(union) if union is not None else None,
            "symmetric_difference": mapping(sym) if sym is not None else None,
            "only_a": mapping(only_a) if only_a is not None else None,
            "only_b": mapping(only_b) if only_b is not None else None,
        },
        "method": "areas: WGS84 ellipsoid (pyproj.Geod); distances: Albers equal-area (lon0=105E, 25N/47N)",
    }
