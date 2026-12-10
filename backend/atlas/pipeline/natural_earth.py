"""Natural Earth (public domain) adapter: modern reference layers and modern map modes.

Two worldviews are kept apart on purpose:

* ``modern_claim``   – Natural Earth *China point-of-view* (``*_chn``) countries: the
  representation of the PRC's official territorial claims (Taiwan, 藏南, Aksai Chin, HK, Macao).
* ``modern_control`` – Natural Earth *default* worldview: de-facto administration.
* ``modern_disputed`` – Natural Earth disputed areas in the region.
* ``maritime_claim`` – Natural Earth "Chinese 9 dash line" maritime indicator (CHN POV).

Natural Earth is NOT the 自然资源部标准地图 (MNR standard map). The dashed line and
borders are Natural Earth's approximation; this is stated on every feature.
"""
from __future__ import annotations

from typing import Iterator

from shapely.geometry import shape

from ..gis.geometry import bbox_polygon, geodesic_area_km2, make_valid_linear, make_valid_polygonal
from ..models.enums import ControlType, LayerKind
from .common import RAW, ROI, feature, read_json

SOURCE_ID = "ne"
BASE = RAW / SOURCE_ID / "geojson"
NOT_OFFICIAL = ("Natural Earth approximation, not the MNR standard map (自然资源部标准地图); "
                "publication in China requires an approved standard map (审图号).")
MODERN_FROM = 1949

# Day-precision administrative changes that a single modern snapshot cannot express.
HANDOVERS = {
    "HKG": {"handover_date": "1997-07-01", "handover_year": 1997, "before_zh": "英国管治", "before_en": "British administration"},
    "MAC": {"handover_date": "1999-12-20", "handover_year": 1999, "before_zh": "葡萄牙管治", "before_en": "Portuguese administration"},
}


def _clip(geom, roi=ROI):
    c = bbox_polygon(roi)
    if not geom.intersects(c):
        return None
    return geom.intersection(c)


def _poly(f, roi=ROI):
    g = make_valid_polygonal(shape(f["geometry"])) if f.get("geometry") else None
    if g is None:
        return None
    g = _clip(g, roi)
    return make_valid_polygonal(g) if g is not None else None


def _line(f, roi=ROI):
    g = make_valid_linear(shape(f["geometry"])) if f.get("geometry") else None
    if g is None:
        return None
    g = _clip(g, roi)
    return make_valid_linear(g) if g is not None else None


def _base(props: dict, **kw) -> dict:
    out = {
        "source_id": SOURCE_ID, "temporal_precision": "snapshot", "confidence_level": "medium",
        "spatial_precision": "1:10m (Natural Earth)", "reconstruction_method": "Natural Earth 5.x",
        "notes": None,
    }
    out.update(kw)
    return out


def modern_claim() -> Iterator[dict]:
    fc = read_json(BASE / "ne_10m_admin_0_countries_chn.geojson")
    for f in fc["features"]:
        p = f["properties"]
        g = _poly(f)
        if g is None:
            continue
        a3 = p.get("ADM0_A3")
        is_china = p.get("SOVEREIGNT") == "China"
        ho = HANDOVERS.get(a3, {})
        yield feature(g, _base(
            p, id=f"ne-claim-{a3}", layer=LayerKind.MODERN_CLAIM.value,
            source_id="ne_chn",
            name_zh=p.get("NAME_ZH") or p.get("NAME"), name_en=p.get("NAME_EN") or p.get("NAME"),
            adm0_a3=a3, sovereign_en=p.get("SOVEREIGNT"), is_prc_official=is_china,
            valid_from=MODERN_FROM, valid_to=None,
            handover=ho or None,
            area_km2=round(geodesic_area_km2(g), 1),
            reconstruction_method="Natural Earth 5.x, China point-of-view (FCLASS_CN / *_chn)",
            notes=NOT_OFFICIAL,
        ))


def modern_control() -> Iterator[dict]:
    fc = read_json(BASE / "ne_10m_admin_0_countries.geojson")
    for f in fc["features"]:
        p = f["properties"]
        g = _poly(f)
        if g is None:
            continue
        a3 = p.get("ADM0_A3")
        ho = HANDOVERS.get(a3)
        base = dict(layer=LayerKind.MODERN_CONTROL.value,
                    name_zh=p.get("NAME_ZH") or p.get("NAME"), name_en=p.get("NAME_EN") or p.get("NAME"),
                    adm0_a3=a3, sovereign_en=p.get("SOVEREIGNT"),
                    area_km2=round(geodesic_area_km2(g), 1),
                    reconstruction_method="Natural Earth 5.x default worldview (de-facto administration)")
        if ho:
            # before handover: foreign administration; from handover year: PRC SAR administration
            yield feature(g, _base(p, id=f"ne-ctrl-{a3}-pre", valid_from=MODERN_FROM, valid_to=ho["handover_year"],
                                   administered_by_zh=ho["before_zh"], administered_by_en=ho["before_en"],
                                   temporal_precision="day", handover=ho,
                                   **{**base, "name_zh": f"{base['name_zh']}（{ho['before_zh']}）"}))
            yield feature(g, _base(p, id=f"ne-ctrl-{a3}", valid_from=ho["handover_year"], valid_to=None,
                                   administered_by_zh="中华人民共和国特别行政区", administered_by_en="PRC SAR",
                                   temporal_precision="day", handover=ho, **base))
        else:
            yield feature(g, _base(p, id=f"ne-ctrl-{a3}", valid_from=MODERN_FROM, valid_to=None,
                                   administered_by_en=p.get("SOVEREIGNT"), **base))


def modern_disputed() -> Iterator[dict]:
    fc = read_json(BASE / "ne_10m_admin_0_disputed_areas.geojson")
    for i, f in enumerate(fc["features"]):
        p = f["properties"]
        g = _poly(f)
        if g is None:
            continue
        involves_china = any(k in str(p.get(x, "")) for x in ("SOVEREIGNT", "ADMIN", "NOTE_BRK", "BRK_NAME", "NAME", "NOTE_ADM0")
                             for k in ("China", "Chin", "Taiwan", "India", "Arunachal", "Aksai", "Scarbor", "Spratly",
                                       "Paracel", "Senkaku", "Bhutan", "Kashmir"))
        if not involves_china:
            continue
        yield feature(g, _base(
            p, id=f"ne-disp-{i}", layer=LayerKind.MODERN_DISPUTED.value,
            name_zh=p.get("NAME_ZH") or p.get("BRK_NAME") or p.get("NAME"),
            name_en=p.get("BRK_NAME") or p.get("NAME"),
            control_type=ControlType.DISPUTED.value,
            administered_by_en=p.get("SOVEREIGNT") or p.get("ADMIN"),
            note_brk=p.get("NOTE_BRK"),
            fclass_cn=p.get("FCLASS_CN"),
            valid_from=MODERN_FROM, valid_to=None,
            area_km2=round(geodesic_area_km2(g), 1),
            reconstruction_method="Natural Earth 5.x disputed areas",
        ))


def maritime_claim() -> Iterator[dict]:
    fc = read_json(BASE / "ne_10m_admin_0_boundary_lines_maritime_indicator_chn.geojson")
    for i, f in enumerate(fc["features"]):
        p = f["properties"]
        g = make_valid_linear(shape(f["geometry"]))
        if g is None:
            continue
        yield feature(g, _base(
            p, id=f"ne-mar-{i}", layer=LayerKind.MARITIME_CLAIM.value, source_id="ne_chn",
            name_zh="南海断续线（Natural Earth 示意）", name_en="South China Sea dashed line (Natural Earth depiction)",
            ne_note=p.get("NOTE"), ne_comment=p.get("COMMENT"),
            valid_from=MODERN_FROM, valid_to=None,
            counts_as_land=False,
            reconstruction_method="Natural Earth 5.x maritime indicator (China POV)",
            notes=NOT_OFFICIAL + " Segment count/position must follow the official standard map of the relevant year.",
        ))


def modern_rivers() -> Iterator[dict]:
    fc = read_json(BASE / "ne_10m_rivers_lake_centerlines.geojson")
    for i, f in enumerate(fc["features"]):
        p = f["properties"]
        g = _line(f)
        if g is None:
            continue
        yield feature(g, _base(
            p, id=f"ne-river-{i}", layer=LayerKind.RIVER.value,
            name_zh=p.get("name_zh") or p.get("name_zht") or p.get("name"), name_en=p.get("name_en") or p.get("name"),
            river_key=p.get("name"), rank=p.get("scalerank"), featurecla=p.get("featurecla"),
            channel_type="modern_reference", is_modern_reference=True,
            valid_from=None, valid_to=None, temporal_precision="snapshot",
            notes="Modern course (c. 2010s). Shown as reference only; NOT a historical reconstruction.",
        ))


def modern_lakes() -> Iterator[dict]:
    fc = read_json(BASE / "ne_10m_lakes.geojson")
    for i, f in enumerate(fc["features"]):
        p = f["properties"]
        g = _poly(f)
        if g is None:
            continue
        yield feature(g, _base(
            p, id=f"ne-lake-{i}", layer=LayerKind.LAKE.value,
            name_zh=p.get("name_zh") or p.get("name"), name_en=p.get("name_en") or p.get("name"),
            rank=p.get("scalerank"), is_modern_reference=True,
            valid_from=None, valid_to=None,
            area_km2=round(geodesic_area_km2(g), 1),
            notes="Modern lake extent; reference only.",
        ))


def coastline() -> Iterator[dict]:
    fc = read_json(BASE / "ne_10m_coastline.geojson")
    for i, f in enumerate(fc["features"]):
        g = _line(f)
        if g is None:
            continue
        yield feature(g, _base(
            f["properties"], id=f"ne-coast-{i}", layer="coastline",
            name_zh="现代海岸线", name_en="Modern coastline", is_modern_reference=True,
            valid_from=None, valid_to=None,
            notes="Modern coastline used as reference where no historical coastline is available.",
        ))


def land() -> Iterator[dict]:
    fc = read_json(BASE / "ne_10m_land.geojson")
    for i, f in enumerate(fc["features"]):
        g = _poly(f, roi=(40.0, -15.0, 170.0, 70.0))
        if g is None:
            continue
        yield feature(g, _base(f["properties"], id=f"ne-land-{i}", layer="land", name_zh="陆地", name_en="Land",
                               valid_from=None, valid_to=None, is_modern_reference=True))


def physical_regions() -> Iterator[dict]:
    fc = read_json(BASE / "ne_10m_geography_regions_polys.geojson")
    keep = {"Desert", "Range/mtn", "Plateau", "Basin", "Plain", "Lowland", "Delta", "Wetlands", "Foothills", "Valley"}
    for i, f in enumerate(fc["features"]):
        p = f["properties"]
        if p.get("FEATURECLA") not in keep:
            continue
        g = _poly(f)
        if g is None:
            continue
        yield feature(g, _base(
            p, id=f"ne-region-{i}", layer="physical_region",
            name_zh=p.get("NAME_ZH") or p.get("NAME"), name_en=p.get("NAME_EN") or p.get("NAME"),
            featurecla=p.get("FEATURECLA"), valid_from=None, valid_to=None, is_modern_reference=True,
            notes="Generalised modern physiographic region (Natural Earth).",
        ))
