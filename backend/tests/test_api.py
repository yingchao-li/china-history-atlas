"""API integration tests, including the acceptance scenarios of the specification."""
import pytest
from shapely.geometry import Point, shape


def names(fc):
    return {f["properties"].get("polity_name_zh") or f["properties"].get("name_zh") for f in fc["features"]}


# ----------------------------------------------------------------------------- basics
def test_health_and_years(client):
    assert client.get("/api/health").json()["status"] == "ok"
    y = client.get("/api/years").json()
    assert y["count"] == 2796 and y["has_year_zero"] is False
    assert y["min_year"] == -770 and y["max_year"] == 2026


@pytest.mark.parametrize("url", ["/api/map/0", "/api/territories/0", "/api/yellow-river/0", "/api/map/-771", "/api/map/2027"])
def test_invalid_years_rejected(client, url):
    r = client.get(url)
    assert r.status_code == 422


def test_sources_registry(client):
    s = client.get("/api/sources").json()
    ids = {x["id"] for x in s["sources"]}
    assert {"jiangshan", "hb", "ne", "ne_chn", "curated", "chgis"} <= ids
    tb = next(x for x in s["sources"] if x["id"] == "toolbay")
    assert tb["research_only"] and tb["redistributable"] is False


def test_bbox_validation(client):
    assert client.get("/api/territories/618?bbox=1,2,3").status_code == 422
    r = client.get("/api/territories/618?bbox=100,20,120,40&zoom=4").json()
    assert r["features"]


def test_resolution_metadata_always_present(client):
    exact = client.get("/api/territories/-500?source=hb").json()["resolution"]
    assert exact["mode"] == "exact_snapshot" and exact["data_year"] == -500 and exact["gap_years"] == 0
    carried = client.get("/api/territories/-450?source=hb").json()["resolution"]
    assert carried["mode"] == "carried_forward" and carried["data_year"] == -500 and carried["gap_years"] == 50
    assert "沿用" in carried["note_zh"]
    jl = client.get("/api/territories/1111?source=jiangshan").json()["resolution"]
    assert jl["mode"] == "interval" and jl["valid_from"] <= 1111 < jl["valid_to"]


def test_gap_year_316_bridged_not_switched(client):
    r = client.get("/api/territories/316").json()["resolution"]
    assert r["source_id"] == "jiangshan" and r["mode"] == "gap_fill" and r["gap_years"] == 1


def test_unavailable_source_year(client):
    r = client.get("/api/territories/-700?source=jiangshan").json()
    assert r["resolution"]["mode"] == "unavailable" and r["features"] == []


def test_control_type_filter(client):
    r = client.get("/api/territories/669?source=jiangshan&control_types=military_administration").json()
    assert r["features"] and {f["properties"]["control_type"] for f in r["features"]} == {"military_administration"}


# ----------------------------------------------------------------------------- scenario 1: 221 BCE
def test_scenario_qin_221bce(client):
    m = client.get("/api/map/-221").json()
    terr = m["territories"]
    assert terr["resolution"]["source_id"] == "jiangshan"
    mains = [f for f in terr["features"] if f["properties"]["is_main"]]
    assert mains and mains[0]["properties"]["name_zh"] == "秦"
    caps = client.get("/api/cities/-221?capitals_only=true").json()
    assert any("咸阳" in f["properties"]["name_zh"] for f in caps["features"])
    walls = client.get("/api/walls/-221").json()
    assert walls["features"], "Warring-States walls should be shown in 221 BCE"
    assert "yellow_river" in m and m["yellow_river"]["period"]["id"] == "yrp-xihan"


# ----------------------------------------------------------------------------- scenario 2: Tang 627–669
def test_scenario_tang_expansion_distinguishes_control(client):
    seen = set()
    areas = []
    for y in (627, 640, 650, 660, 669):
        p = client.get(f"/api/polities/{y}?source=jiangshan").json()
        tang = next(x for x in p["polities"] if x["name_zh"] == "唐")
        areas.append(tang["influence_area_km2"])
        seen |= set(tang["area_by_control_km2"])
    assert "direct_administrative" in seen and "military_administration" in seen
    assert areas[-1] > areas[0], "Tang influence should expand between 627 and 669"


# ----------------------------------------------------------------------------- scenario 3: 1111
def test_scenario_1111_coexisting_polities_and_river(client):
    m = client.get("/api/map/1111").json()
    n = names(m["territories"])
    for expected in ("宋", "辽", "西夏", "大理"):
        assert expected in n, f"{expected} missing in 1111"
    yr = m["yellow_river"]
    assert yr["period"]["id"] == "yrp-beisong" and yr["features"]["features"]


# ----------------------------------------------------------------------------- scenario 4: 1127 vs 1130
def test_scenario_1127_vs_1130(client):
    a = client.get("/api/territories/1127").json()
    b = client.get("/api/territories/1130").json()
    assert "南宋" in names(b) and "金" in names(b)
    yr = client.get("/api/yellow-river/compare?year_a=1127&year_b=1130").json()
    assert any(e["id"] == "yr-1128" for e in yr["events_between"])
    c1130 = yr["course_b"]
    assert any(c["kind"] in ("schematic_mismatch", "geometry_predates_event") for c in c1130["conflicts"])
    # Jiangshan's Southern-Song phase starts in 1127, so 1127 and 1130 share one snapshot: the
    # comparison must say so instead of inventing a difference.
    assert a["resolution"]["snapshot_id"] == b["resolution"]["snapshot_id"]
    cmp = client.post("/api/compare", json={"a": {"year": 1126, "polity": "宋"}, "b": {"year": 1130, "polity": "南宋"}}).json()
    assert cmp["metrics"]["available"] and cmp["metrics"]["area_b_km2"] < cmp["metrics"]["area_a_km2"]


# ----------------------------------------------------------------------------- scenario 5: Yuan 1280 multi-source
def test_scenario_yuan_1280_sources(client):
    body = {"a": {"year": 1280, "source": "jiangshan", "polity": "元"},
            "b": {"year": 1280, "source": "hb", "polity": "Great Khanate"}}
    r = client.post("/api/compare", json=body).json()
    m = r["metrics"]
    assert m["available"] and 0 < m["iou"] < 1
    for k in ("intersection_km2", "union_km2", "symmetric_difference_km2", "hausdorff_km", "geodesic_area_difference_km2"):
        assert k in m
    assert r["b"]["resolution"]["mode"] in ("carried_forward", "exact_snapshot")


# ----------------------------------------------------------------------------- scenario 6: 1850–1860
def test_scenario_yellow_river_1855(client):
    before = client.get("/api/yellow-river/1854").json()
    after = client.get("/api/yellow-river/1856").json()
    assert before["period"]["id"] == "yrp-mingqing" and after["period"]["id"] == "yrp-beixi"
    cmp = client.get("/api/yellow-river/compare?year_a=1854&year_b=1856").json()
    assert cmp["same_geometry"] is False
    assert cmp["metrics"]["mouth_shift_km"] > 200
    assert any(e["id"] == "yr-1855" for e in cmp["events_between"])
    ev = client.get("/api/events/1855").json()
    assert any(f["properties"]["id"] == "yr-1855" for f in ev["features"])


# ----------------------------------------------------------------------------- scenario 7: 1937/1939/1948
def test_scenario_huayuankou(client):
    c39 = client.get("/api/yellow-river/1939").json()
    assert c39["period"]["id"] == "yrp-huafan"
    styles = {f["properties"]["style"] for f in c39["features"]["features"]}
    assert "abandoned_temporarily" in styles and "historical_current" not in styles
    c48 = client.get("/api/yellow-river/1948").json()
    assert c48["period"]["id"] == "yrp-guigu"
    cmp = client.get("/api/yellow-river/compare?year_a=1937&year_b=1948").json()
    assert cmp["same_geometry"] is True and cmp["notes_zh"]
    assert {e["id"] for e in cmp["events_between"]} >= {"yr-1938", "yr-1947"}


# ----------------------------------------------------------------------------- scenario 8: 2026 official
def test_scenario_2026_official_map(client):
    m = client.get("/api/modern/2026").json()
    assert m["available"] and m["view"] == "official"
    china = [shape(f["geometry"]) for f in m["claim"]["features"] if f["properties"]["is_prc_official"]]
    assert china
    from shapely.ops import unary_union
    u = unary_union(china)
    assert u.contains(Point(121.0, 23.7)), "Taiwan must be part of the official-view polygon"
    assert u.contains(Point(92.0, 27.8)), "藏南 must be part of the official-view polygon"
    sar = {f["properties"]["adm0_a3"]: f["properties"]["is_prc_official"] for f in m["claim"]["features"]
           if f["properties"]["adm0_a3"] in ("HKG", "MAC")}
    assert sar == {"HKG": True, "MAC": True}, "HK and Macao shown as part of China in the official view"
    assert len(m["maritime_claim"]["features"]) >= 9
    assert m["area"]["official_claim_land_km2"] > 9_000_000


def test_modern_handover_years(client):
    m96 = client.get("/api/modern/1996?view=control").json()
    hk96 = [f for f in m96["control"]["features"] if f["properties"]["adm0_a3"] == "HKG"]
    assert hk96 and "英国" in hk96[0]["properties"]["name_zh"]
    m98 = client.get("/api/modern/1998?view=control").json()
    hk98 = [f for f in m98["control"]["features"] if f["properties"]["adm0_a3"] == "HKG"]
    assert hk98 and "英国" not in hk98[0]["properties"]["name_zh"]
    assert client.get("/api/modern/1900").json()["available"] is False


def test_research_view_separates_claim_and_control(client):
    m = client.get("/api/modern/2026?view=research").json()
    assert {"claim", "control", "disputed"} <= set(m)
    ctrl = {f["properties"]["adm0_a3"] for f in m["control"]["features"]}
    assert "TWN" in ctrl, "de-facto control layer keeps Taiwan separate"


# ----------------------------------------------------------------------------- statistics & misc
def test_statistics_and_population_na(client):
    s = client.get("/api/statistics/755?source=jiangshan").json()
    assert s["population_records"] and s["population_records"][0]["persons"] == 52919309
    s2 = client.get("/api/statistics/-600").json()
    assert s2["population_records"] == []  # no record → N/A, never invented


def test_series_and_history(client):
    s = client.get("/api/statistics/series").json()["series"]
    assert len(s) > 100 and all(x["valid_from"] < x["valid_to"] for x in s)
    h = client.get("/api/polities/唐/history").json()["series"]
    assert h and h[0]["valid_from"] == 618


def test_layers_endpoints(client):
    assert client.get("/api/lakes/300").json()["features"], "Yunmeng Ze shown before 317"
    assert not [f for f in client.get("/api/lakes/400").json()["features"] if f["properties"]["name_zh"] == "云梦泽"]
    assert client.get("/api/coastlines/1000").json()["features"]
    assert client.get("/api/canals/1500").json()["features"]
    assert client.get("/api/rivers/1000").json()["features"]
    assert client.get("/api/reference?zoom=4").json()["rivers"]["features"]
    assert client.get("/api/regions/669").json()["features"]
    assert client.get("/api/regions/700").json()["resolution"]["mode"] == "unavailable"  # source has none for Wu Zhou
    assert client.get("/api/event-timeline").json()["events"]
    assert client.get("/api/yellow-river/courses").json()["periods"]
    assert client.get("/api/yellow-river/events").json()["events"]
    assert client.get("/api/coverage").json()["sources"]
    assert client.get("/api/population").json()["records"]
    assert client.get("/api/basemap?zoom=3").json()["land"]["features"]


def test_search(client):
    r = client.get("/api/search?q=长安").json()["results"]
    assert any(x["type"] == "city" for x in r)
    assert client.get("/api/search?q=唐").json()["results"]


def test_map_modern_year_uses_modern_layers(client):
    m = client.get("/api/map/2000?zoom=3").json()
    assert m["territories"] is None and m["modern"]["available"]


@pytest.mark.parametrize("fmt", ["geojson", "csv", "topojson"])
def test_export_vector(client, fmt):
    r = client.post("/api/export", json={"year": 1111, "format": fmt, "source": "jiangshan"})
    assert r.status_code == 200 and len(r.content) > 1000


def test_export_png_and_research_only_guard(client):
    r = client.post("/api/export", json={"year": -221, "format": "png", "resolution": "1080p"})
    assert r.status_code == 200 and r.content[:4] == b"\x89PNG"
    g = client.post("/api/export", json={"year": -600, "format": "geojson", "source": "toolbay"})
    assert g.status_code == 403
    too_many = client.post("/api/export", json={"year": -770, "year_end": 2026, "step": 1, "format": "gif"})
    assert too_many.status_code == 422


def test_yellow_river_compare_with_unavailable_period(client):
    cmp = client.get("/api/yellow-river/compare?year_a=1937&year_b=1939").json()
    assert cmp["metrics"] is None
    assert any("1939" in n for n in cmp["notes_zh"])


def test_yellow_river_conflicts_only_when_meaningful(client):
    assert client.get("/api/yellow-river/2026").json()["conflicts"] == [
        c for c in client.get("/api/yellow-river/2026").json()["conflicts"] if c["kind"] == "modern_proxy"]
    c1130 = client.get("/api/yellow-river/1130").json()["conflicts"]
    assert {c.get("event_id") for c in c1130} >= {"yr-1128"}
    assert client.get("/api/yellow-river/1500").json()["conflicts"] == []


def test_scenario_9_animation_export_skips_unlicensed_source(client):
    """Spring-and-Autumn → modern animation: frames whose auto source would be Toolbay fall back to a licensed source."""
    r = client.post("/api/export", json={"year": -770, "year_end": 2026, "step": 500, "format": "gif", "resolution": "1080p"})
    assert r.status_code == 200 and r.content[:3] == b"GIF"
    z = client.post("/api/export", json={"year": 1850, "year_end": 1860, "step": 5, "format": "png", "layers": ["yellow_river"]})
    assert z.status_code == 200 and z.content[:2] == b"PK"  # batch → ZIP
