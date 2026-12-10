#!/usr/bin/env python3
"""Derive province outlines for the modern census density layer from Natural Earth admin-1.

Output: data/curated/geo/china_provinces_ne.geojson (committed; Natural Earth is public domain).

The outlines follow the project's modern-map convention (PRC official display, see README):
* the 31 provincial-level divisions of the mainland come from Natural Earth admin-1 (adm0_a3 = CHN);
* 台湾 = union of all Natural Earth TWN admin-1 units (incl. Kinmen, Matsu, Penghu) plus the Pinnacle
  (钓鱼岛) polygon from the disputed-areas layer;
* 香港 / 澳门 = union of the HKG / MAC admin-1 units;
* 海南 additionally gets the Paracel (西沙) admin-1 polygon and the Spratly (南沙) islets;
* 西藏 additionally gets the area Natural Earth labels "Arunachal Pradesh" (藏南).
Outlines are simplified (0.01°) and rounded to 4 decimals. This is a research schematic, not a standard map.

Usage:
    python scripts/preprocessing/build_modern_provinces.py \
        --admin1 data/raw/ne/geojson/ne_10m_admin_1_states_provinces.geojson \
        --disputed data/raw/ne/geojson/ne_10m_admin_0_disputed_areas.geojson
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from shapely.geometry import mapping, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "curated" / "geo" / "china_provinces_ne.geojson"
NE_COMMIT = "ca96624a56bd078437bca8184e78163e5039ad19"

# ISO 3166-2 code → (short name used by the census tables, full name)
CN = {
    "CN-BJ": ("北京", "北京市"), "CN-TJ": ("天津", "天津市"), "CN-HE": ("河北", "河北省"), "CN-SX": ("山西", "山西省"),
    "CN-NM": ("内蒙古", "内蒙古自治区"), "CN-LN": ("辽宁", "辽宁省"), "CN-JL": ("吉林", "吉林省"),
    "CN-HL": ("黑龙江", "黑龙江省"), "CN-SH": ("上海", "上海市"), "CN-JS": ("江苏", "江苏省"), "CN-ZJ": ("浙江", "浙江省"),
    "CN-AH": ("安徽", "安徽省"), "CN-FJ": ("福建", "福建省"), "CN-JX": ("江西", "江西省"), "CN-SD": ("山东", "山东省"),
    "CN-HA": ("河南", "河南省"), "CN-HB": ("湖北", "湖北省"), "CN-HN": ("湖南", "湖南省"), "CN-GD": ("广东", "广东省"),
    "CN-GX": ("广西", "广西壮族自治区"), "CN-HI": ("海南", "海南省"), "CN-CQ": ("重庆", "重庆市"), "CN-SC": ("四川", "四川省"),
    "CN-GZ": ("贵州", "贵州省"), "CN-YN": ("云南", "云南省"), "CN-XZ": ("西藏", "西藏自治区"), "CN-SN": ("陕西", "陕西省"),
    "CN-GS": ("甘肃", "甘肃省"), "CN-QH": ("青海", "青海省"), "CN-NX": ("宁夏", "宁夏回族自治区"),
    "CN-XJ": ("新疆", "新疆维吾尔自治区"),
}
EXTRA = {"CN-TW": ("台湾", "台湾省"), "CN-HK": ("香港", "香港特别行政区"), "CN-MO": ("澳门", "澳门特别行政区")}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--admin1", type=Path, default=ROOT / "data/raw/ne/geojson/ne_10m_admin_1_states_provinces.geojson")
    ap.add_argument("--disputed", type=Path, default=ROOT / "data/raw/ne/geojson/ne_10m_admin_0_disputed_areas.geojson")
    ap.add_argument("--tolerance", type=float, default=0.01)
    a = ap.parse_args()

    adm = json.loads(a.admin1.read_text(encoding="utf-8"))["features"]
    dis = json.loads(a.disputed.read_text(encoding="utf-8"))["features"]
    parts: dict[str, list] = {k: [] for k in [*CN, *EXTRA]}
    for f in adm:
        p = f["properties"]
        iso, a3 = p.get("iso_3166_2") or "", p.get("adm0_a3")
        g = shape(f["geometry"]).buffer(0)
        if a3 == "CHN" and iso in CN:
            parts[iso].append(g)
        elif a3 == "CHN" and iso == "CN-X01~":       # Paracel Islands → Hainan
            parts["CN-HI"].append(g)
        elif a3 == "TWN":
            parts["CN-TW"].append(g)
        elif a3 == "HKG":
            parts["CN-HK"].append(g)
        elif a3 == "MAC":
            parts["CN-MO"].append(g)
    for f in dis:
        name = f["properties"].get("BRK_NAME")
        g = shape(f["geometry"]).buffer(0)
        if name == "Arunachal Pradesh":
            parts["CN-XZ"].append(g)
        elif name == "Spratly Is.":
            parts["CN-HI"].append(g)
        elif name == "Pinnacle Is.":
            parts["CN-TW"].append(g)
    missing = [k for k, v in parts.items() if not v]
    if missing:
        raise SystemExit(f"no geometry for {missing}")

    feats = []
    for iso, geoms in parts.items():
        short, full = CN.get(iso) or EXTRA[iso]
        g = unary_union(geoms).simplify(a.tolerance, preserve_topology=True)
        g = shape(json.loads(json.dumps(mapping(g)), parse_float=lambda x: round(float(x), 4)))
        feats.append({"type": "Feature", "properties": {"code": iso, "name_zh": short, "full_name_zh": full},
                      "geometry": mapping(g.buffer(0))})
    out = {
        "type": "FeatureCollection",
        "meta": {
            "source_id": "ne", "source_url": "https://github.com/nvkelso/natural-earth-vector",
            "commit": NE_COMMIT, "licence": "Public domain (Natural Earth)",
            "inputs": {a.admin1.name: sha256(a.admin1), a.disputed.name: sha256(a.disputed)},
            "processing": __doc__.split("Usage:")[0].strip(),
            "simplify_tolerance_deg": a.tolerance,
            "notice_zh": "研究示意，非标准地图、无审图号；省界来自 Natural Earth，按本项目现代地图口径合并。",
        },
        "features": feats,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}: {len(feats)} features, {OUT.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
