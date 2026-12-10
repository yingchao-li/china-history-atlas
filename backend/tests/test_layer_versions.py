"""Per-layer content versions and the ``have`` protocol of /api/map/{year}."""
from __future__ import annotations

import json

import pytest

from atlas.services import layer_versions as lv

LAYERS = "territories,regions,rivers,yellow_river,lakes,paleo_sea,walls,canals,routes,cities,events"
Q = f"?source=auto&zoom=5&modern_view=official&layers={LAYERS}"
# a spread over every era incl. year-1/year-1 boundaries, the Yellow River shift years and the modern map
YEARS = [-770, -221, -220, -1, 1, 220, 618, 619, 960, 1127, 1279, 1280, 1368, 1644, 1840, 1900, 1912, 1937, 1938, 1939, 1949, 1985, 2026]


def _get(client, year, have=""):
    r = client.get(f"/api/map/{year}{Q}" + (f"&have={have}" if have else ""))
    assert r.status_code == 200, r.text
    return r.json()


def _content(layer):
    return json.dumps({k: layer.get(k) for k in ("features", "mouths")}, sort_keys=True)


def _layers(payload):
    out = {n: payload[n] for n in lv.FEATURE_LAYERS if isinstance(payload.get(n), dict)}
    if isinstance(payload.get("yellow_river"), dict):
        out["yellow_river"] = payload["yellow_river"]
    for n in lv.MODERN_LAYERS:
        if isinstance((payload.get("modern") or {}).get(n), dict):
            out[f"modern.{n}"] = payload["modern"][n]
    return out


def test_every_layer_has_a_version_and_versions_map_matches(client):
    p = _get(client, 618)
    layers = _layers(p)
    assert {"territories", "regions", "rivers", "yellow_river", "cities", "events"} <= set(layers)
    for name, layer in layers.items():
        assert layer["version"] == p["versions"][name]
        assert len(layer["version"]) == 12
        assert "unchanged" not in layer
        assert "features" in layer


def test_modern_layers_are_versioned_separately(client):
    p = _get(client, 1985)
    assert p["territories"] is None
    assert "modern.claim" in p["versions"] and "modern.maritime_claim" in p["versions"]
    assert p["modern"]["claim"]["version"] == p["versions"]["modern.claim"]


def test_version_equality_is_content_equality_across_years(client):
    """Same version ⇔ identical features, for every layer, across a spread of years."""
    seen: dict[tuple[str, str], str] = {}
    by_content: dict[tuple[str, str], str] = {}
    for y in YEARS:
        for name, layer in _layers(_get(client, y)).items():
            content = _content(layer)
            prev = seen.setdefault((name, layer["version"]), content)
            assert prev == content, f"{name} version {layer['version']} maps to two different contents (year {y})"
            other = by_content.setdefault((name, content), layer["version"])
            assert other == layer["version"], f"{name}: identical content got two versions (year {y})"


def test_static_layers_do_not_change_between_neighbouring_years(client):
    a, b = _get(client, 1300), _get(client, 1301)
    for name in ("rivers", "lakes", "coastlines", "walls", "canals", "routes"):
        assert a["versions"][name] == b["versions"][name], name
    # ...while the dynamic layers do change somewhere across eras (otherwise the protocol would prove nothing)
    ver = {y: _get(client, y)["versions"] for y in (-221, 618, 1127, 1644)}
    assert len({v["territories"] for v in ver.values()}) == 4
    assert len({v["regions"] for v in ver.values()}) > 1


def test_have_strips_features_but_keeps_per_year_metadata(client):
    full = _get(client, 1300)
    have = ",".join(f"{k}:{v}" for k, v in full["versions"].items())
    slim = _get(client, 1300, have)
    assert slim["versions"] == full["versions"]
    for name, layer in _layers(slim).items():
        assert layer["unchanged"] is True, name
        assert "features" not in layer
        assert layer["version"] == full["versions"][name]
    # metadata the client needs for each year survives
    assert slim["territories"]["resolution"] == full["territories"]["resolution"]
    assert slim["yellow_river"]["period"] == full["yellow_river"]["period"]
    assert slim["yellow_river"]["legend"] == full["yellow_river"]["legend"]
    assert "mouths" not in slim["yellow_river"]
    assert slim["year"] == 1300
    assert len(json.dumps(slim)) < 0.2 * len(json.dumps(full))


def test_have_only_strips_matching_versions(client):
    full = _get(client, 1300)
    wrong = "territories:" + "0" * 12
    p = _get(client, 1300, f"{wrong},regions:{full['versions']['regions']}")
    assert "features" in p["territories"] and "unchanged" not in p["territories"]
    assert p["regions"].get("unchanged") is True and "features" not in p["regions"]
    assert "features" in p["rivers"]


def test_have_accepts_several_versions_per_layer(client):
    a, b = _get(client, 1279), _get(client, 1300)
    have = f"territories:{a['versions']['territories']},territories:{b['versions']['territories']}"
    assert _get(client, 1279, have)["territories"].get("unchanged") is True
    assert _get(client, 1300, have)["territories"].get("unchanged") is True


@pytest.mark.parametrize("bad", ["garbage", "territories", "territories:zz", ":abc123", "a" * 200, "territories:abc,,,;", "../x:abcdef", "territories:" + "f" * 40])
def test_malformed_have_is_ignored_not_an_error(client, bad):
    p = _get(client, 618, bad)
    assert "features" in p["territories"] and "unchanged" not in p["territories"]


def test_parse_have_limits_and_shapes():
    assert lv.parse_have(None) == {} and lv.parse_have("") == {}
    got = lv.parse_have("territories:abcdef012345,modern.claim:abcdef012345,x:y")
    assert got == {"territories": {"abcdef012345"}, "modern.claim": {"abcdef012345"}}
    many = ",".join(f"cities:{i:012x}" for i in range(500))
    assert len(lv.parse_have(many)["cities"]) == lv.MAX_HAVE


def test_annotate_is_idempotent_on_content(client):
    p = _get(client, 960)
    before = dict(p["versions"])
    lv.annotate(p)
    assert p["versions"] == before
