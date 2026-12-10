"""Historical population: national series provenance, regional records, density, windows and changes."""
from __future__ import annotations

import copy

import pytest
from shapely.geometry import shape

from atlas.gis.geometry import geodesic_area_km2
from atlas.services import population as pop

PROVENANCE = ("source_id", "source_url", "citation", "license", "valid_from", "valid_to", "temporal_precision",
              "spatial_precision", "confidence_level", "reconstruction_method", "data_label")


@pytest.fixture(scope="module")
def data():
    return pop.load_curated()


@pytest.fixture(scope="module")
def payload(store):
    return pop.build_payload(store)


def _snap(payload, sid):
    return next(s for s in payload["snapshots"] if s["id"] == sid)


def _props(snap, region):
    return next(f["properties"] for f in snap["regions"]["features"] if f["properties"]["region"] == region)


# ------------------------------------------------------------------------------------------ national
def test_national_records_carry_provenance():
    recs = pop.national_records()["records"]
    assert len(recs) >= 30
    for r in recs:
        for k in PROVENANCE:
            assert r.get(k) not in (None, ""), (r["year"], k)
        assert r["year"] != 0
        assert r["valid_from"] == r["year"] and r["valid_to"] == r["year"] + 1
        assert r["source_url"].startswith("https://")
        assert r["data_label"] in pop.DATA_LABELS
        assert r["confidence_level"] in pop.CONFIDENCE


def test_regional_national_totals_agree_with_the_national_series(data):
    national = {r["year"]: r["persons"] for r in pop.national_records()["records"]}
    for s in data["snapshots"]:
        assert s["national_total"]["persons"] == national[s["year"]], s["id"]


# ------------------------------------------------------------------------------------------ validation
def test_curated_file_is_valid(data):
    assert pop.validate(data) == []


@pytest.mark.parametrize("mutate, message", [
    (lambda d: d["sources"]["da_ming_huidian_19"].pop("url"), "missing url"),
    (lambda d: d["snapshots"][0]["regions"][0].update(persons=0), "positive integer"),
    (lambda d: d["snapshots"][0]["regions"][0].update(persons=d["snapshots"][0]["regions"][0]["persons"] + 7), "add up to"),
    (lambda d: next(r for r in d["snapshots"][0]["regions"] if r.get("components"))["components"][0].update(persons=1),
     "components do not add up"),
    (lambda d: d["snapshots"][0]["no_record"].append({"region": "浙江", "reason_zh": "x"}), "both recorded"),
    (lambda d: d["snapshots"][0].update(year=0), "year 0"),
    (lambda d: d["snapshots"][0].update(confidence_level="certain"), "confidence_level"),
    (lambda d: d["snapshots"][0]["source_ids"].append("nowhere"), "unknown source"),
    (lambda d: d["comparisons"].append({"from": "ming_1393", "to": "nope", "basis_zh": "x"}), "unknown snapshot"),
])
def test_validation_catches_inconsistencies(data, mutate, message):
    d = copy.deepcopy(data)
    mutate(d)
    errs = pop.validate(d)
    assert any(message in e for e in errs), errs


def test_build_refuses_invalid_data(store, data):
    d = copy.deepcopy(data)
    d["snapshots"][0]["regions"][0]["persons"] = -1
    with pytest.raises(pop.PopulationDataError):
        pop.build_payload(store, d)


# ------------------------------------------------------------------------------------------ payload
def test_every_outline_is_either_recorded_or_explained(payload):
    for s in payload["snapshots"]:
        for f in s["regions"]["features"]:
            p = f["properties"]
            assert p["status"] in ("recorded", "no_record")
            if p["status"] == "no_record":
                assert p["persons"] is None and p["density"] is None  # N/A, never 0
                assert p["reason_zh"]
            else:
                assert p["persons"] > 0 and p["density"] > 0


def test_density_is_persons_over_geodesic_area(store, payload):
    s = _snap(payload, "ming_1393")
    zj = _props(s, "浙江")
    outline = next(f for f in store.snapshot_by_id("jiangshan", "admin_region", "s_ming_a0") if f.props["name_zh"] == "浙江")
    area = geodesic_area_km2(outline.geom)
    assert zj["area_km2"] == pytest.approx(area, rel=1e-6)
    assert zj["density"] == pytest.approx(10487567 / area, rel=1e-4)
    assert zj["households"] == 2138225


def test_ming_1393_has_no_record_for_guizhou_and_liaodong(payload):
    s = _snap(payload, "ming_1393")
    assert _props(s, "贵州")["status"] == "no_record"
    assert "1413" in _props(s, "贵州")["reason_zh"]
    assert _props(s, "辽东都司")["status"] == "no_record"
    assert s["coverage_of_national"] == 1.0
    nz = _props(s, "南直隶")
    assert len(nz["components"]) == 18 and nz["persons"] == 10755938


def test_modern_snapshots_include_taiwan_hong_kong_macao_outside_the_census_total(payload):
    for sid in ("census_2010", "census_2020"):
        s = _snap(payload, sid)
        assert len(s["regions"]["features"]) == 34
        for name in ("台湾", "香港", "澳门"):
            p = _props(s, name)
            assert p["status"] == "recorded" and p["in_national_total"] is False and "share" not in p
        shares = sum(f["properties"].get("share", 0) for f in s["regions"]["features"])
        assert shares == pytest.approx(1.0, abs=1e-3)
    assert _props(_snap(payload, "census_2020"), "上海")["persons"] == 24870895


def test_centre_of_population_is_inside_china_and_moves(payload):
    track = payload["centre_track"]
    assert [t["year"] for t in track] == [1393, 1578, 2010, 2020]
    for t in track:
        assert 100 < t["lon"] < 122 and 25 < t["lat"] < 40
    assert track[0] != track[1]


def test_changes_only_between_same_divisions(payload):
    pairs = {(c["from"], c["to"]) for c in payload["comparisons"]}
    assert pairs == {("ming_1393", "ming_1578"), ("census_2010", "census_2020")}
    ming = next(c for c in payload["comparisons"] if c["from"] == "ming_1393")
    zj = next(r for r in ming["rows"] if r["region"] == "浙江")
    assert zj["change_pct"] == pytest.approx((5153005 / 10487567 - 1) * 100, abs=0.01)
    assert all(r["region"] != "贵州" for r in ming["rows"])  # no 1393 record → no change computed
    modern = next(c for c in payload["comparisons"] if c["from"] == "census_2010")
    assert len(modern["rows"]) == 34


@pytest.mark.parametrize("year, expect, offset", [
    (1380, None, None), (1388, "ming_1393", 5), (1393, "ming_1393", 0), (1403, "ming_1393", -10), (1404, None, None),
    (1500, None, None), (1578, "ming_1578", 0), (1588, "ming_1578", -10), (1589, None, None),
    (1999, None, None), (2000, "census_2010", 10), (2014, "census_2010", -4), (2015, "census_2020", 5),
    (2026, "census_2020", -6),
])
def test_display_window_and_nearest_record(payload, year, expect, offset):
    snap, off = pop.pick_snapshot(payload["snapshots"], year)
    assert (snap["id"] if snap else None) == expect
    assert off == offset


def test_window_is_clipped_to_the_outline_validity(payload):
    s = _snap(payload, "ming_1393")
    assert s["display_window"] == [1388, 1403]  # s_ming_a0 starts in 1388
    assert s["outline_validity"][0] == 1388


def test_outlines_are_valid_polygons(payload):
    for s in payload["snapshots"]:
        for f in s["regions"]["features"]:
            g = shape(f["geometry"])
            assert g.geom_type in ("Polygon", "MultiPolygon") and not g.is_empty


# ------------------------------------------------------------------------------------------ API
def test_api_regional(client):
    r = client.get("/api/population/regional")
    assert r.status_code == 200
    j = r.json()
    assert [s["id"] for s in j["snapshots"]] == ["ming_1393", "ming_1578", "census_2010", "census_2020"]
    assert j["meta"]["window_years"] == 10
    assert client.get("/api/population/regional?tolerance=5").status_code == 422


def test_api_regional_at(client):
    j = client.get("/api/population/regional/at/1393").json()
    assert j["snapshot_id"] == "ming_1393" and j["offset_years"] == 0
    j = client.get("/api/population/regional/at/1500").json()
    assert j["snapshot_id"] is None and j["note_zh"] and j["nearest"]["year"] == 1578
    assert client.get("/api/population/regional/at/0").status_code == 422  # same rule as /api/map/0: no year 0


def test_api_population_national_has_provenance(client):
    j = client.get("/api/population").json()
    assert all(r.get("data_label") == "Recorded" for r in j["records"])
