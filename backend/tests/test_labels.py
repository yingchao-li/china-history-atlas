"""Polity labels must fit the year shown: translated per era, upstream errors corrected, carried-forward
snapshots flagged (see models/hb_labels.py and atlas_service.for_year)."""
from __future__ import annotations

import pytest

from atlas.models import hb_labels
from atlas.services import atlas_service as svc
from atlas.services.polities import canonical_key, label_ranges


def _props(store, year, source="hb"):
    return [f["properties"] for f in svc.territories(store, year, source)["features"]]


def _by_en(store, year, name_en, source="hb"):
    return [p for p in _props(store, year, source) if p.get("name_en") == name_en]


def _names(store, year, source="hb", stale=None):
    return {p.get("polity_name_zh") or p["name_zh"] for p in _props(store, year, source)
            if stale is None or bool(p.get("stale")) == stale}


# ------------------------------------------------------------------ translation by era (pure functions)
@pytest.mark.parametrize("name_en,year,zh", [
    ("Jin", 300, "西晋"), ("Jin", 400, "东晋"), ("Jin", 1200, "金"),
    ("Han", -100, "西汉"), ("Han Empire", 200, "东汉"),
    ("Qin", -300, "秦国"), ("Qin", -215, "秦"),
    ("Song Empire", 1100, "北宋"), ("Song Empire", 1200, "南宋"),
    ("Mongol Empire", 1250, "大蒙古国"), ("Mongol Empire", 1300, "元"), ("Mongol Empire", 1500, "北元"),
    ("Manchu Empire", 1630, "后金"), ("Manchu Empire", 1700, "清"),
    ("Manchuria", 1920, "东北（奉系，原数据单列）"), ("Manchuria", 1938, "伪满洲国"),
    ("China", 1930, "中华民国"), ("China", 1960, "中国"),
    ("Uyghurs", 700, "回纥诸部"), ("Khitans", 900, "契丹诸部"),
])
def test_era_translation(name_en, year, zh):
    assert hb_labels.label(name_en, year)[0] == zh


def test_jin_is_never_the_jurchen_jin_before_1115():
    for y in (266, 300, 350, 400, 420):
        assert hb_labels.label("Jin", y)[0] in ("西晋", "东晋")


@pytest.mark.parametrize("year,name_en,zh", [
    (500, "Jin Empire", "南齐"), (700, "Sui Empire", "唐"), (1200, "Liao", "金"),
    (1000, "Xixia", "党项（定难军）"), (1200, "Mongol Empire", "蒙古诸部"),
    (1400, "Great Khanate", "明 / 北元（原数据未分）"), (1914, "Manchu Empire", "中华民国"),
    (700, "Paekche", "新罗（百济故地）"), (700, "Koguryo", "高句丽故地"),
])
def test_corrections_are_visible(year, name_en, zh):
    p = hb_labels.relabel({"name_en": name_en, "polity_name_en": name_en, "data_year": year})
    assert p["name_zh"] == zh
    assert p["label_corrected_from"] == name_en  # never a silent change
    assert p["label_issue"] and name_en in p["label_issue"]


def test_relabel_is_idempotent():
    p = hb_labels.relabel({"name_en": "Sui Empire", "polity_name_en": "Sui Empire", "data_year": 700})
    assert hb_labels.relabel(p) == p


def test_join_notes():
    assert hb_labels.join_notes(["甲。", None, "乙", "甲。"]) == "甲；乙。"
    assert hb_labels.join_notes([None, ""]) is None


def test_khanates_are_not_mongol_empire_subjects_after_1260():
    p = hb_labels.relabel({"name_en": "Ilkhanate", "polity_name_en": "Mongol Empire", "data_year": 1279})
    assert p["polity_name_zh"] == "伊利汗国" and p["parent_polity_zh"] is None


# ------------------------------------------------------------------ the bugs reported (year 784, 金 in 十六国)
def test_no_sui_in_784(store):
    names = _names(store, 784)
    assert "隋" not in names
    tang = [p for p in _props(store, 784) if p["name_zh"] == "唐"]
    assert tang and not tang[0].get("stale") and tang[0]["label_corrected_from"] == "Sui Empire"


def test_no_jurchen_jin_during_sixteen_kingdoms(store):
    for y in (300, 317, 350, 383, 400, 420, 439):
        assert "金" not in _names(store, y), y
    assert "西晋" in _names(store, 300) and "东晋" in _names(store, 400)


def test_search_does_not_find_jin_in_300(store):
    hits = [r for r in svc.search(store, "金") if r["type"] == "polity"]
    assert all(r["year"] >= 1115 for r in hits), hits


# ------------------------------------------------------------------ carried-forward snapshots
@pytest.mark.parametrize("year,name,kind", [
    (650, "隋", "ended"), (950, "唐", "ended"), (1150, "辽", "ended"), (1150, "北宋", "ended"),
    (1250, "西夏", "ended"), (1250, "金", "ended"), (1399, "元", "ended"), (1649, "明", "ended"),
    (1913, "清", "ended"), (350, "西晋", "ended"), (450, "东晋", "ended"), (300, "汉赵（前赵）", "not_yet"),
    (784, "突厥", "ended"),
])
def test_stale_polities_are_flagged(store, year, name, kind):
    ps = [p for p in _props(store, year) if (p.get("polity_name_zh") or p["name_zh"]) == name]
    assert ps, f"{name} missing in {year}"
    assert all(p.get("stale") and p.get("stale_kind") == kind and p.get("stale_note_zh") for p in ps)


def test_stale_also_in_polity_list(store):
    sui = [x for x in svc.polities_at(store, 650, "hb")["polities"] if x["name_zh"] == "隋"]
    assert sui and sui[0]["stale"] and "618" in sui[0]["stale_note_zh"]


def test_not_stale_in_its_own_years(store):
    assert not any(p.get("stale") for p in _props(store, 600) if p["name_zh"] == "隋")
    assert not any(p.get("stale") for p in _props(store, 1100) if p["name_zh"] in ("辽", "北宋"))


def test_foreign_labels_that_misfit_their_snapshot(store):
    sas = _by_en(store, 784, "Sasanian Empire")
    assert sas and all(p["stale"] and p["stale_kind"] == "mislabelled" for p in sas)


def test_roc_becomes_china_after_1949(store):
    names = _names(store, 1952)
    assert "中华民国" not in names and "中国" in names
    tw = _by_en(store, 1952, "Taiwan")
    assert tw and tw[0]["polity_name_zh"] == "中国" and not tw[0].get("stale")
    assert "1949" in tw[0]["label_issue"]


@pytest.mark.parametrize("year,polity", [(1700, "清"), (1938, "日本"), (1946, "中华民国"), (1970, "中国")])
def test_taiwan_polity_by_era(store, year, polity):
    tw = _by_en(store, year, "Taiwan")
    if tw:
        assert tw[0]["polity_name_zh"] == polity


def test_sweep_no_unflagged_anachronism(store):
    """Every hb snapshot, at its first, middle and last year: a label with known dates fits or is flagged."""
    snaps = store.query("SELECT valid_from, valid_to FROM snapshots WHERE source_id='hb' AND layer='territory'")
    checked = 0
    for sn in snaps:
        a, b = max(sn["valid_from"], -770), min(sn["valid_to"], 2027)
        for y in {a, (a + b) // 2, b - 1} - {0}:
            if a >= b:
                continue
            for p in _props(store, y):
                lab = p.get("polity_name_zh") or p["name_zh"]
                ranges = label_ranges(store, lab)
                if ranges and not any(x <= y <= z for x, z in ranges):
                    assert p.get("stale"), (y, lab)
                checked += 1
    assert checked > 1000


def test_interval_sources_flag_unambiguous_names(store):
    xin = [p for p in _props(store, 27, "toolbay") if p["name_zh"] == "新"]
    if not xin:
        pytest.skip("toolbay not built")
    assert xin[0]["stale"] and xin[0]["stale_kind"] == "mislabelled"
    # homonyms are never flagged: the Warring-States state 秦
    assert not any(p.get("stale") for p in _props(store, -300, "jiangshan"))


def test_canonical_key_keeps_homonyms_apart(store):
    assert canonical_key(store, "秦", -240) is None  # the state, not the dynasty
    assert canonical_key(store, "秦", -215) == "qin"
    assert canonical_key(store, "唐", 784) == "tang"


def test_api_payload_carries_flags(client):
    r = client.get("/api/map/650", params={"source": "hb", "layers": "territories"}).json()
    sui = [f["properties"] for f in r["territories"]["features"] if f["properties"]["name_zh"] == "隋"]
    assert sui and sui[0]["stale"] and sui[0]["stale_kind"] == "ended" and sui[0]["stale_since"] == 618
    r = client.get("/api/map/600", params={"source": "hb", "layers": "territories"}).json()
    assert not any(f["properties"].get("stale") for f in r["territories"]["features"] if f["properties"]["name_zh"] == "隋")
