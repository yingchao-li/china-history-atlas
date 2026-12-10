"""Foreign spheres of influence, leased territories, cessions and treaty ports."""
import copy

import pytest
from shapely.geometry import shape

from atlas.services import foreign_influence as fi

REQUIRED_PROVENANCE = ("source_id", "source_url", "citation", "license", "temporal_precision", "spatial_precision",
                       "confidence_level", "reconstruction_method", "data_label", "valid_from", "valid_to")


@pytest.fixture(scope="module")
def data():
    return fi.load_curated()


@pytest.fixture(scope="module")
def payload(store):
    return fi.get_payload(store)


def ids(fc):
    return {f["properties"]["id"] for f in fc["features"]}


# ----------------------------------------------------------------------------- curated file
def test_curated_file_is_valid(data):
    assert fi.validate(data) == []


def test_validation_catches_broken_references(data):
    bad = copy.deepcopy(data)
    bad["spheres"][0]["sources"] = ["no_such_source"]
    bad["ports"][0]["lon"] = 500
    bad["territories"][0]["phases"][0]["to"] += 5          # phases no longer span the interval
    bad["spheres"][1]["instruments"] = []                  # a sphere needs a documented basis
    problems = " | ".join(fi.validate(bad))
    assert "unknown source no_such_source" in problems
    assert "outside the China bounding box" in problems
    assert "phases do not span" in problems
    assert "needs a documented basis" in problems


def test_every_source_is_https_and_every_record_is_cited(data):
    assert all(s["url"].startswith("https://") for s in data["sources"].values())
    for group in ("spheres", "territories", "ports"):
        assert all(f["sources"] for f in data[group]), group


# ----------------------------------------------------------------------------- payload semantics
def test_every_feature_has_full_provenance_and_is_not_territory(payload):
    feats = payload["spheres"]["features"] + payload["points"]["features"]
    assert len(feats) > 50
    for f in feats:
        p = f["properties"]
        for k in REQUIRED_PROVENANCE:
            assert p.get(k) not in (None, ""), (p["id"], k)
        assert p["is_territory"] is False and p["counts_in_polity_area"] is False and p["control_type"] is None
        assert p["data_label"] in payload["meta"]["data_labels"]


def test_spheres_are_province_proxies_labelled_approximate(payload):
    for f in payload["spheres"]["features"]:
        p = f["properties"]
        assert p["data_label"] == "Approximate" and "province-level proxy" in p["spatial_precision"]
        g = shape(f["geometry"])
        assert g.is_valid and not g.is_empty and 5 < g.area < 400    # square degrees; a province-scale area
        assert p["instrument_ids"], p["id"]


def test_yangtze_sphere_is_flagged_low_confidence(payload):
    f = next(f for f in payload["spheres"]["features"] if f["properties"]["id"] == "gb_yangtze")
    assert f["properties"]["confidence_level"] == "low"
    assert "江苏" in f["properties"]["provinces"] and "浙江" not in f["properties"]["provinces"]


def test_points_are_points_and_leases_have_no_invented_area_geometry(payload):
    for f in payload["points"]["features"]:
        assert f["geometry"]["type"] == "Point"
        assert "no boundary data" in f["properties"]["spatial_precision"] or f["properties"]["layer"] == "treaty_port"


# ----------------------------------------------------------------------------- the timeline
@pytest.mark.parametrize("year,expected", [
    (1850, set()),
    (1860, set()),
    (1896, {"ru_manchuria"}),
    (1898, {"de_shandong", "gb_yangtze", "fr_south", "jp_fujian", "ru_manchuria"}),
    (1904, {"de_shandong", "gb_yangtze", "fr_south", "jp_fujian", "ru_manchuria"}),
    (1905, {"de_shandong", "gb_yangtze", "fr_south", "jp_fujian", "ru_north_manchuria", "jp_south_manchuria", "ru_jp_jilin"}),
    (1911, {"de_shandong", "gb_yangtze", "fr_south", "jp_fujian", "ru_north_manchuria", "jp_south_manchuria",
            "ru_jp_jilin", "ru_outer_mongolia", "gb_ru_tibet"}),
    (1912, {"de_shandong"}),   # only the German Shandong sphere is drawn after the Qing (to the 1914 Japanese occupation)
    (1914, {"de_shandong"}),
    (1915, set()),
])
def test_spheres_by_year(payload, year, expected):
    assert ids(fi.for_year(payload, year)["spheres"]) == expected


def test_leased_territory_holders_change_on_the_right_years(payload):
    def holder(year, tid):
        r = fi.for_year(payload, year)
        f = next((f for f in r["points"]["features"] if f["properties"]["id"] == tid), None)
        return f["properties"].get("holder") if f else None

    assert holder(1897, "kiaochow") is None and holder(1898, "kiaochow") == "germany"
    assert holder(1914, "kiaochow") == "germany" and holder(1915, "kiaochow") == "japan"
    assert holder(1922, "kiaochow") == "japan" and holder(1923, "kiaochow") is None
    assert holder(1904, "kwantung") == "russia" and holder(1905, "kwantung") == "japan"
    assert holder(1945, "kwantung") == "japan" and holder(1946, "kwantung") is None
    assert holder(1930, "weihaiwei") == "britain" and holder(1931, "weihaiwei") is None
    assert holder(1942, "guangzhouwan") == "france" and holder(1943, "guangzhouwan") == "japan"
    assert holder(1860, "kowloon") == "britain" and holder(1859, "kowloon") is None
    assert holder(1997, "new_territories") == "britain" and holder(1998, "new_territories") is None
    assert holder(1886, "macau") is None and holder(1887, "macau") == "portugal"


def test_treaty_port_opening_years(payload):
    def open_ports(year):
        return ids(fi.for_year(payload, year)["points"]) & {f["properties"]["id"] for f in payload["points"]["features"]
                                                            if f["properties"]["layer"] == "treaty_port"}
    assert open_ports(1841) == set()
    assert open_ports(1842) == {"port_guangzhou", "port_xiamen", "port_fuzhou", "port_ningbo"}   # Shanghai effective 1843
    assert "port_shanghai" in open_ports(1843)
    assert "port_chongqing" not in open_ports(1890) and "port_chongqing" in open_ports(1891)
    assert "port_suzhou" in open_ports(1896) and "port_suzhou" not in open_ports(1895)
    assert "port_changsha" in open_ports(1904) and "port_changsha" not in open_ports(1903)
    assert "port_taiwanfu" in open_ports(1895) and "port_taiwanfu" not in open_ports(1896)   # ceded to Japan 1895
    assert open_ports(1944) == set()                                                         # treaty rights ended 1943


def test_year_filtering_matches_the_declared_interval(payload):
    for y in (1842, 1860, 1898, 1905, 1911, 1930, 1943, 1990):
        r = fi.for_year(payload, y)
        for f in r["spheres"]["features"] + r["points"]["features"]:
            assert f["properties"]["valid_from"] <= y < f["properties"]["valid_to"]


# ----------------------------------------------------------------------------- API
def test_api_full_payload_and_cache_header(client):
    r = client.get("/api/foreign-influence")
    assert r.status_code == 200 and "max-age" in r.headers["cache-control"]
    j = r.json()
    assert j["geometry_snapshot"] == "s_qing_g" and j["year_range"][0] == 1842
    assert "不是领土" in j["meta"]["warning_zh"]
    assert len(j["spheres"]["features"]) == 10


def test_api_year_filter_and_validation(client):
    j = client.get("/api/foreign-influence?year=1898").json()
    assert j["year"] == 1898 and len(j["spheres"]["features"]) == 5
    assert client.get("/api/foreign-influence?year=0").status_code == 422


def test_spheres_never_enter_polity_area_statistics(client):
    """Claims must not be counted as territory: statistics for the Qing in 1905 are identical with or without them."""
    st = client.get("/api/statistics/1905").json()
    text = str(st)
    assert "foreign" not in text and "sphere" not in text
    pol = client.get("/api/polities/1905").json()
    assert not any("势力范围" in (p.get("name_zh") or "") for p in pol["polities"])


def test_sphere_label_points_lie_inside_their_polygon(store):
    from shapely.geometry import Point, shape

    payload = fi.build_payload(store)
    for f in payload["spheres"]["features"]:
        lon, lat = f["properties"]["label"]
        assert shape(f["geometry"]).buffer(1e-6).contains(Point(lon, lat)), f["id"]
