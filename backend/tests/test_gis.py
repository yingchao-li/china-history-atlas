import pytest
from shapely.geometry import GeometryCollection, LineString, MultiPolygon, Point, Polygon, box

from atlas.gis.compare import polygon_metrics
from atlas.gis.geometry import (bbox_polygon, geodesic_area_km2, geodesic_length_km, haversine_km, make_valid_linear,
                                make_valid_polygonal, simplify, zoom_tolerance)
from atlas.hydrology.yellow_river import line_metrics, mouth_of
from atlas.pipeline.common import decode_vlq_ring, js_literal, slug, stable_id


def test_geodesic_area_one_degree_cell_at_equator():
    # 1°×1° at the equator on WGS84 ≈ 12,309 km²
    assert geodesic_area_km2(box(0, 0, 1, 1)) == pytest.approx(12309, rel=0.01)


def test_geodesic_area_shrinks_with_latitude():
    assert geodesic_area_km2(box(100, 60, 101, 61)) < geodesic_area_km2(box(100, 20, 101, 21)) / 1.5


def test_area_of_non_polygon_is_zero():
    assert geodesic_area_km2(Point(0, 0)) == 0
    assert geodesic_area_km2(None) == 0


def test_length_and_haversine_agree():
    ln = LineString([(116.4, 39.9), (121.5, 31.2)])  # Beijing → Shanghai
    assert geodesic_length_km(ln) == pytest.approx(haversine_km(116.4, 39.9, 121.5, 31.2), rel=0.01)
    assert 1000 < geodesic_length_km(ln) < 1150


def test_make_valid_bowtie():
    bowtie = Polygon([(0, 0), (1, 1), (1, 0), (0, 1)])
    assert not bowtie.is_valid
    fixed = make_valid_polygonal(bowtie)
    assert fixed.is_valid and fixed.area > 0


def test_make_valid_filters_types():
    gc = GeometryCollection([Point(0, 0), box(0, 0, 1, 1)])
    assert make_valid_polygonal(gc).geom_type == "Polygon"
    assert make_valid_polygonal(Point(0, 0)) is None
    assert make_valid_linear(GeometryCollection([LineString([(0, 0), (1, 1)]), Point(3, 3)])).geom_type == "LineString"


def test_simplify_and_tolerance():
    assert zoom_tolerance(None) == 0
    assert zoom_tolerance(2) > zoom_tolerance(8) > 0
    g = Polygon([(0, 0), (1, 0.0001), (2, 0), (2, 2), (0, 2)])
    assert len(simplify(g, 0.01).exterior.coords) < len(g.exterior.coords)
    assert simplify(g, 0) is g


def test_polygon_metrics_identity_and_disjoint():
    a = box(100, 30, 102, 32)
    m = polygon_metrics(a, a)
    assert m["iou"] == pytest.approx(1.0)
    assert m["hausdorff_km"] == pytest.approx(0, abs=0.1)
    d = polygon_metrics(a, box(110, 30, 112, 32))
    assert d["iou"] == 0 and d["intersection_km2"] == 0
    assert polygon_metrics(None, a)["available"] is False


def test_polygon_metrics_half_overlap():
    a, b = box(100, 30, 102, 31), box(101, 30, 103, 31)
    m = polygon_metrics(a, b)
    assert m["iou"] == pytest.approx(1 / 3, rel=0.02)
    assert m["only_a_km2"] == pytest.approx(m["only_b_km2"], rel=0.02)


def test_line_metrics():
    a = LineString([(115, 35), (118, 37)])
    m = line_metrics(a, a)
    assert m["hausdorff_km"] == 0 and m["buffer_overlap_ratio"] == pytest.approx(1)
    b = LineString([(115, 33), (118, 33.5)])
    m2 = line_metrics(a, b)
    assert m2["hausdorff_km"] > 100 and m2["buffer_overlap_ratio"] < 0.2


def test_mouth_is_easternmost_end():
    assert mouth_of(LineString([(119, 37.7), (113, 35)])).x == 119
    assert mouth_of(None) is None


def _encode(coords, scale=100):
    alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-"
    out, px, py = [], 0, 0
    for x, y in coords:
        ix, iy = round(x * scale), round(y * scale)
        for v in (ix - px, iy - py):
            z = (v << 1) if v >= 0 else ((~v) << 1) | 1
            while True:
                chunk = z & 31
                z >>= 5
                out.append(alpha[chunk | (32 if z else 0)])
                if not z:
                    break
        px, py = ix, iy
    return "".join(out)


def test_vlq_roundtrip():
    coords = [(108.94, 34.34), (112.45, 34.62), (-0.5, -10.25), (150.0, 60.0)]
    got = decode_vlq_ring(_encode(coords))
    assert [v for c in got for v in c] == pytest.approx([v for c in coords for v in c])


def test_js_literal_parses_data_without_executing():
    src = 'const X = 1; window.DATA = [{"a": 1}, {"b": [2, 3]}]; alert("never run");'
    assert js_literal(src, "window.DATA =") == [{"a": 1}, {"b": [2, 3]}]
    with pytest.raises(KeyError):
        js_literal(src, "window.MISSING =")


def test_slug_and_ids():
    assert slug("Tang Empire") == "tang-empire"
    assert stable_id("a", 1) == stable_id("a", 1) != stable_id("a", 2)
    assert bbox_polygon((0, 0, 1, 1)).area == 1
    assert isinstance(make_valid_polygonal(MultiPolygon([box(0, 0, 1, 1)])), MultiPolygon)
