"""Unit tests of the source adapters and of the validated data layer."""
import json
import sqlite3
from pathlib import Path

import pytest

from atlas.models.enums import ControlType
from atlas.pipeline import historical_basemaps as hb
from atlas.pipeline.common import VALIDATED, feature
from atlas.pipeline.jiangshan import refine_control

V = VALIDATED


@pytest.mark.parametrize("title,role,expected", [
    ("唐", "main", ControlType.DIRECT),
    ("安西都护府", "protectorate", ControlType.MILITARY),
    ("漠北羁縻府州（薛延陀）", "protectorate", ControlType.JIMI),
    ("吐谷浑（唐册封诺曷钵）", "protectorate", ControlType.VASSAL),
    ("奴儿干都司", "protectorate", ControlType.MILITARY),
    ("哈密卫（关西七卫）", "protectorate", ControlType.MILITARY),
    ("交趾布政司", "protectorate", ControlType.DIRECT),
    ("中天竺（王玄策破敌）", "protectorate", ControlType.UNKNOWN),
    ("外蒙古（自治/苏控）", "protectorate", ControlType.DISPUTED),
    ("吐蕃", "rival", ControlType.UNKNOWN),
    ("占城", "neighbor", ControlType.UNKNOWN),
])
def test_refine_control(title, role, expected):
    ct, basis = refine_control(title, role)
    assert ct == expected
    assert basis


def test_hb_year_parsing_and_carry_forward(tmp_path):
    for name in ("world_bc1.geojson", "world_100.geojson", "world_bc323.geojson"):
        (tmp_path / name).write_text("{}")
    items = hb.snapshot_files(tmp_path)
    assert [y for y, _ in items] == [-323, -1, 100]
    iv = hb.intervals(items)
    assert iv[0][:2] == (-323, -1) and iv[1][:2] == (-1, 100) and iv[-1][1] == hb.LAST_VALID_TO
    with pytest.raises(ValueError):
        hb.parse_year(Path("foo.geojson"))


def test_feature_requires_standard_fields():
    with pytest.raises(ValueError):
        feature(None, {"id": "x"})


# --------------------------------------------------------------------- validated layer
@pytest.fixture(scope="module")
def report():
    return json.loads((V / "validation_report.json").read_text(encoding="utf-8"))


def test_validation_has_no_errors(report):
    assert report["errors"] == []
    assert report["info"]["years_total"] == 2796


def test_known_source_label_errors_are_reported_not_fixed(report):
    msgs = " ".join(w["message"] for w in report["warnings"] if w["code"] == "anachronistic_label")
    assert "Sui Empire" in msgs and "700" in msgs
    assert "Liao" in msgs and "1200" in msgs


def test_catalog_has_no_year_zero_and_valid_controls():
    db = sqlite3.connect(V / "catalog.sqlite")
    assert db.execute("SELECT COUNT(*) FROM features WHERE valid_from=0 OR valid_to=0").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM snapshots WHERE valid_from>=valid_to").fetchone()[0] == 0
    allowed = {c.value for c in ControlType}
    got = {r[0] for r in db.execute("SELECT DISTINCT control_type FROM features WHERE layer='territory'")}
    assert got <= allowed


def test_snapshot_intervals_do_not_overlap_per_source():
    db = sqlite3.connect(V / "catalog.sqlite")
    for (src,) in db.execute("SELECT DISTINCT source_id FROM snapshots WHERE layer='territory'"):
        rows = db.execute("SELECT valid_from, valid_to FROM snapshots WHERE source_id=? AND layer='territory' "
                          "ORDER BY valid_from", (src,)).fetchall()
        for (a0, a1), (b0, b1) in zip(rows, rows[1:]):
            assert b0 >= a1, f"{src}: overlapping snapshots {a0}-{a1} / {b0}-{b1}"


def test_jiangshan_prefecture_layer_not_imported():
    """CHGIS-derived prefectures must never be in the validated data (licence)."""
    db = sqlite3.connect(V / "catalog.sqlite")
    assert db.execute("SELECT COUNT(*) FROM snapshots WHERE layer LIKE '%prefect%'").fetchone()[0] == 0
    assert not list(V.rglob("*prefecture*"))


def test_research_only_source_flagged():
    fc = json.loads(next((V / "territories" / "toolbay").glob("*.geojson")).read_text(encoding="utf-8"))
    assert all(f["properties"]["redistributable"] is False for f in fc["features"])


def test_every_feature_has_provenance():
    for path in list((V / "layers").glob("*.geojson")):
        fc = json.loads(path.read_text(encoding="utf-8"))
        for f in fc["features"][:200]:
            p = f["properties"]
            for k in ("source_id", "confidence_level", "reconstruction_method", "temporal_precision"):
                assert p.get(k) is not None, f"{path.name}:{p.get('id')} missing {k}"


def test_curated_tables_cited():
    ev = json.loads((V / "yellow_river_events.json").read_text(encoding="utf-8"))["events"]
    assert all(e["citations"] for e in ev)
    pop = json.loads((V / "population.json").read_text(encoding="utf-8"))["records"]
    assert all(r["source"] and r["year"] != 0 for r in pop)
