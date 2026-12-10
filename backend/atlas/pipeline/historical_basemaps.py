"""Adapter for aourednik/historical-basemaps (GPL-3.0).

Each world snapshot ``world_<year>.geojson`` is a single nominal year. It is
*carried forward* until the next snapshot (temporal_precision = "snapshot"),
and the API always reports the gap between the requested year and the data year.

Known label problems are audited here and reported – never silently rewritten.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Iterator

from shapely.geometry import shape

from ..gis.geometry import bbox_polygon, geodesic_area_km2, make_valid_polygonal
from ..models.enums import ControlType, LayerKind
from .common import RAW, ROI, feature, read_json

SOURCE_ID = "hb"
BASE = RAW / SOURCE_ID / "geojson"
LAST_VALID_TO = 2027  # last snapshot (2012) carried to the end of the supported range

PRECISION_TEXT = {1: "approximate (BORDERPRECISION=1)", 2: "moderately precise (BORDERPRECISION=2)",
                  3: "determined by international law (BORDERPRECISION=3)"}

# Chinese display names for polities that matter for this atlas. Unlisted names keep English.
NAME_ZH = {
    "Zhou states": "周诸侯国", "Zhow states": "周诸侯国", "Zhoa": "周（Zhoa，原文拼写）", "Sinic": "华夏文化区",
    "Qin": "秦", "Yue": "越", "Han Empire": "汉", "Han": "汉", "Xiongnu": "匈奴", "Southern Xiongnu": "南匈奴",
    "Min-Yue": "闽越", "Nan-Yue": "南越", "Yueban": "悦般", "Koguryo": "高句丽", "Silla": "新罗", "Paekche": "百济",
    "Gojoseon": "古朝鲜", "Hainan": "海南", "Sui Empire": "隋", "Tang Empire": "唐", "Göktürks": "突厥",
    "Uyghurs": "回鹘", "Karluks": "葛逻禄", "Nan-Zhao": "南诏", "Nan Chao": "南诏/大理", "Tufan Empire": "吐蕃",
    "Tibet": "西藏/吐蕃", "Song Empire": "宋", "Liao": "辽", "Xixia": "西夏", "Jin": "金", "Jurchen Jin": "金",
    "Mongol Empire": "蒙古帝国", "Great Khanate": "大汗兀鲁思（元）", "Yuan Empire": "元", "Chagatai Khanate": "察合台汗国",
    "Khanate of the Golden Horde": "金帐汗国", "Ming Chinese Empire": "明", "Manchu Empire": "清",
    "Oirat Confederation": "瓦剌", "Korea": "朝鲜", "Taiwan": "台湾", "Dutch Formosa": "荷属福尔摩沙",
    "Post-Ming Warlords": "明末残余势力", "China": "中国", "Chinese warlords": "中国（军阀割据）",
    "Xinjiang": "新疆", "Manchuria": "满洲（伪满洲国）", "Mongolia": "蒙古", "Empire of Japan": "日本帝国",
    "Imperial Japan": "日本", "Japan": "日本", "Đại Việt": "大越", "Annam": "安南", "Champa": "占城",
    "Kingdom of Kashmir": "克什米尔", "Russian Empire": "俄罗斯帝国", "USSR": "苏联", "Russia": "俄罗斯",
    "Korea, Republic of": "韩国", "Korea, Democratic People's Republic of": "朝鲜",
    "Vietnam": "越南", "India": "印度", "Bhutan": "不丹", "Nepal": "尼泊尔", "Burma": "缅甸", "Laos": "老挝",
    "Western Gokturk Khaganate": "西突厥", "Khitan": "契丹", "Tungus": "通古斯诸部",
}

# Year snapshots where a label is known to be anachronistic for the China region.
KNOWN_LABEL_ISSUES = {
    (700, "Sui Empire"): "Sui ended in 618; in 700 the polity was Tang (Wu Zhou 690–705). Label preserved as in source.",
    (1960, "Tibet"): "Tibet was under PRC administration from 1951; source still draws it as a separate polity.",
}


def parse_year(path: Path) -> int:
    m = re.match(r"world_(bc)?(\d+)\.geojson$", path.name)
    if not m:
        raise ValueError(path.name)
    y = int(m.group(2))
    return -y if m.group(1) else y


def snapshot_files(base: Path = BASE) -> list[tuple[int, Path]]:
    items = sorted((parse_year(p), p) for p in base.glob("world_*.geojson"))
    return items


def intervals(items: list[tuple[int, Path]]) -> list[tuple[int, int, Path]]:
    out = []
    for i, (y, p) in enumerate(items):
        nxt = items[i + 1][0] if i + 1 < len(items) else LAST_VALID_TO
        out.append((y, nxt, p))
    return out


def territories(base: Path = BASE, roi=ROI, min_year: int = -1000) -> Iterator[dict]:
    clip = bbox_polygon(roi)
    for y0, y1, path in intervals(snapshot_files(base)):
        if y1 <= min_year:
            continue
        fc = read_json(path)
        for i, f in enumerate(fc["features"]):
            if not f.get("geometry"):
                continue
            g = make_valid_polygonal(shape(f["geometry"]))
            if g is None or not g.intersects(clip):
                continue
            g = make_valid_polygonal(g.intersection(clip))
            if g is None or g.area < 1e-4:
                continue
            p = f["properties"] or {}
            name = p.get("NAME")
            subj = p.get("SUBJECTO")
            prec = p.get("BORDERPRECISION")
            # SUBJECTO differing from NAME means "authority exercised by" another power. The
            # nature of that authority (colony, protectorate, vassal...) is not encoded → unknown.
            subject_of = subj if subj and name and subj != name and subj not in ("1",) else None
            issue = KNOWN_LABEL_ISSUES.get((y0, name))
            yield feature(g, {
                "id": f"hb-{y0}-{i}", "layer": LayerKind.TERRITORY.value, "source_id": SOURCE_ID,
                "snapshot_id": path.stem,
                "name_zh": NAME_ZH.get(name, name) if name else "（未命名区域）",
                "name_en": name or "(unnamed area)",
                "polity_name_zh": NAME_ZH.get(subject_of or name, subject_of or name) if name else None,
                "polity_name_en": subject_of or name,
                "parent_polity_zh": NAME_ZH.get(subject_of, subject_of) if subject_of else None,
                "role_raw": "subject" if subject_of else ("unnamed" if not name else "polity"),
                "control_type": ControlType.UNKNOWN.value,
                "control_basis": (f"source SUBJECTO='{subject_of}' (nature of authority not stated)"
                                  if subject_of else "not stated by source"),
                "is_main": False,
                "color": None, "anchor": None,
                "valid_from": y0, "valid_to": y1, "data_year": y0,
                "temporal_precision": "snapshot",
                "spatial_precision": PRECISION_TEXT.get(prec, "unknown"),
                "border_precision": prec,
                "confidence_level": "low" if prec in (1, None) else ("medium" if prec == 2 else "high"),
                "reconstruction_method": "historical-basemaps: world-scale compiled basemap, carried forward to next snapshot",
                "part_of": p.get("PARTOF"),
                "area_km2": round(geodesic_area_km2(g), 1),
                "label_issue": issue,
                "notes": issue,
            })
