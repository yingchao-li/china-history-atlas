"""Adapter and validation tests against the real raw data (skipped if a source was not downloaded)."""
import json
from itertools import islice

import pytest
from shapely.geometry import box, mapping

from atlas.pipeline import build, historical_basemaps, jiangshan, natural_earth, toolbay
from atlas.pipeline import validate as V
from atlas.pipeline.common import RAW, STANDARD_FIELDS, write_fc

needs = lambda sid, rel: pytest.mark.skipif(not (RAW / sid / rel).exists(), reason=f"{sid} raw data missing")  # noqa: E731


@pytest.fixture(scope="module")
def js_bundle():
    if not (RAW / "jiangshan/js/atlas_snapshots.js").exists():
        pytest.skip("jiangshan raw data missing")
    return jiangshan.load()


def test_jiangshan_phases_are_contiguous(js_bundle):
    ph = jiangshan.phase_intervals(js_bundle)
    assert len(ph) > 200
    by_dyn = {}
    for p in ph:
        by_dyn.setdefault(p["dynasty_key"], []).append(p)
    for items in by_dyn.values():
        for a, b in zip(items, items[1:]):
            assert a["valid_to"] == b["valid_from"]
    assert {d["key"] for d in jiangshan.dynasty_periods(js_bundle)} >= {"tang", "yuan", "qing"}


def test_jiangshan_layers(js_bundle):
    terr = list(islice(jiangshan.territories(js_bundle), 300))
    for f in terr:
        assert all(k in f["properties"] for k in STANDARD_FIELDS)
        assert f["properties"]["area_km2"] > 0
    assert list(islice(jiangshan.admin_regions(js_bundle), 5))
    hydro = list(jiangshan.historical_hydrology(js_bundle))
    huang = sorted((f["properties"]["valid_from"] or -99999) for f in hydro if f["properties"].get("river_key") == "Huang")
    assert huang[:1] == [-99999] and 1855 in huang
    walls = [f["properties"]["name_zh"] for f in jiangshan.corridors(js_bundle) if f["properties"]["layer"] == "wall"]
    assert any("明长城" in w for w in walls)
    evs = list(jiangshan.events(js_bundle))
    assert sum(1 for e in evs if e["properties"]["citations"]) > 100
    caps = [c["properties"]["name_zh"] for c in jiangshan.cities(js_bundle) if c["properties"]["is_capital"]]
    assert "长安" in caps


@needs("ne", "geojson")
def test_natural_earth_worldviews():
    claim = list(natural_earth.modern_claim())
    china = [f for f in claim if f["properties"]["adm0_a3"] == "CHN"]
    assert china and china[0]["properties"]["is_prc_official"]
    ctrl = [f for f in natural_earth.modern_control() if f["properties"]["adm0_a3"] == "HKG"]
    assert len(ctrl) == 2 and ctrl[0]["properties"]["valid_to"] == 1997
    assert len(list(natural_earth.maritime_claim())) == 9
    assert list(natural_earth.modern_disputed())
    assert list(islice(natural_earth.modern_rivers(), 3)) and list(islice(natural_earth.modern_lakes(), 3))
    assert list(islice(natural_earth.coastline(), 3)) and list(natural_earth.land())
    assert list(islice(natural_earth.physical_regions(), 3))


@needs("hb", "geojson")
def test_historical_basemaps_adapter():
    feats = list(islice(historical_basemaps.territories(), 400))
    assert feats and all(f["properties"]["temporal_precision"] == "snapshot" for f in feats)
    tibet = [f for f in historical_basemaps.territories(min_year=1960) if f["properties"]["data_year"] == 1960
             and f["properties"]["name_en"] == "Tibet"]
    assert tibet and tibet[0]["properties"]["label_issue"]


@needs("toolbay", "data")
def test_toolbay_adapter():
    feats = list(islice(toolbay.territories(), 200))
    assert feats and all(f["properties"]["redistributable"] is False for f in feats)
    assert any(f["properties"]["polity_assignment"] == "label_join" for f in feats)
    rulers = toolbay.rulers()
    assert any("李世民" in (r["ruler_zh"] or "") for r in rulers)


def test_yellow_river_event_features():
    feats = build.yellow_river_event_features()
    ids = {f["properties"]["id"] for f in feats}
    assert {"yr-1855", "yr-1938", "yr-1947", "yr-1128", "yr-1194"} <= ids
    assert all(f["properties"]["citations"] for f in feats)


def test_validate_on_synthetic_data(tmp_path, monkeypatch):
    proc, out = tmp_path / "processed", tmp_path / "validated"

    def terr(fid, vf, vt, snap, geom, **kw):
        p = {k: None for k in STANDARD_FIELDS}
        p.update(id=fid, layer="territory", source_id="hb", valid_from=vf, valid_to=vt, snapshot_id=snap,
                 temporal_precision="snapshot", data_year=vf, confidence_level="low", reconstruction_method="t",
                 name_zh=fid, name_en=fid, control_type="unknown_control")
        p.update(kw)
        return {"type": "Feature", "geometry": mapping(geom), "properties": p}

    feats = [
        terr("a", 600, 700, "world_600", box(100, 30, 110, 40), name_en="Sui Empire"),
        terr("b", 700, 800, "world_700", box(100, 30, 110, 40), name_en="Sui Empire"),  # anachronism
        terr("c", 800, 900, "world_800", box(0, 0, 1, 1)),
        terr("zero", 0, 5, "world_zero", box(0, 0, 1, 1)),  # year 0 → error
        terr("dup", 900, 1000, "world_900", box(0, 0, 1, 1)),
        terr("dup", 900, 1000, "world_900", box(0, 0, 1, 1)),  # duplicate id → error
    ]
    write_fc(proc / "territories" / "hb.geojson", feats)
    (proc / "meta").mkdir(parents=True)
    monkeypatch.setattr(V, "PROCESSED", proc)
    monkeypatch.setattr(V, "VALIDATED", out)
    monkeypatch.setattr(V, "ROOT", tmp_path)
    rep = V.run()
    codes = {e["code"] for e in rep.errors}
    assert {"year_zero", "duplicate_id"} <= codes
    assert any(w["code"] == "anachronistic_label" for w in rep.warnings)
    assert (out / "catalog.sqlite").exists() and (tmp_path / "docs/VALIDATION_REPORT.md").exists()
    rows = json.loads((out / "validation_report.json").read_text())["info"]
    assert rows["years_total"] == 2796
