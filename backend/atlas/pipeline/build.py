"""raw → processed: run every source adapter and write standardised GeoJSON layers."""
from __future__ import annotations

import logging
import time
from pathlib import Path

from shapely.geometry import Point

from . import historical_basemaps, jiangshan, natural_earth, toolbay
from .common import CURATED, PROCESSED, RAW, feature, read_json, write_fc, write_json

log = logging.getLogger("atlas.build")

NE_RIVER_ZH = {
    "Huang": "黄河", "Chang Jiang": "长江", "Yangtze": "长江", "Jinsha": "金沙江", "Tongtian": "通天河",
    "Tuotuo": "沱沱河", "Yarlung": "雅鲁藏布江", "Lancang": "澜沧江", "Nu": "怒江", "Han": "汉江", "Gan": "赣江",
    "Yuan": "沅江", "Min": "岷江", "Dadu": "大渡河", "Hongshui": "红水河", "Nanpan": "南盘江", "Xi": "西江",
    "Liao": "辽河", "Xiliao": "西辽河", "Xar Moron": "西拉木伦河", "Songhua": "松花江", "Heilong Jiang": "黑龙江",
    "Amur": "黑龙江", "Tarim": "塔里木河", "Yarkant": "叶尔羌河", "Konqi": "孔雀河", "Ertix": "额尔齐斯河",
    "Huai": "淮河", "Wei": "渭河", "Fen": "汾河", "Hai": "海河", "Luan": "滦河", "Qiantang": "钱塘江",
    "Zhu": "珠江", "Ili": "伊犁河", "Xiang": "湘江", "Jialing": "嘉陵江", "Wu": "乌江", "Nen": "嫩江",
    "Yalu": "鸭绿江", "Tumen": "图们江", "Mekong": "湄公河", "Salween": "萨尔温江", "Brahmaputra": "布拉马普特拉河",
}


def _timed(name, fn, *a, **kw):
    t = time.time()
    out = list(fn(*a, **kw))
    log.info("%-28s %6d features  %5.1fs", name, len(out), time.time() - t)
    return out


def yellow_river_event_features() -> list[dict]:
    data = read_json(CURATED / "yellow_river_events.json")
    from ..temporal.calendar import next_year
    out = []
    for ev in data["events"]:
        out.append(feature(Point(ev["lon"], ev["lat"]), {
            "id": ev["id"], "layer": "event", "source_id": "curated",
            "name_zh": ev["name_zh"], "name_en": ev.get("name_en"),
            "category": "yellow_river", "event_type": ev["type"], "course_change": ev.get("course_change", False),
            "event_year": ev["year"], "date": ev.get("date"), "era_zh": ev.get("era_zh"),
            "site_zh": ev.get("place_zh"), "description_zh": ev.get("description_zh"),
            "description_en": ev.get("description_en"), "dispute": ev.get("dispute"),
            "valid_from": ev["year"], "valid_to": next_year(ev["year"]),
            "temporal_precision": "day" if ev.get("date") and len(ev["date"]) == 10 else "year",
            "spatial_precision": ev.get("location_precision", "county_seat_proxy"),
            "confidence_level": ev.get("confidence", "medium"),
            "reconstruction_method": "curated from cited literature; point = modern settlement proxy",
            "citations": ev.get("citations", []),
            "notes": ev.get("notes"),
        }))
    return out


def run(include_toolbay: bool = True) -> dict:
    stats: dict[str, int] = {}
    P = PROCESSED

    def put(rel: str, feats: list[dict], meta: dict | None = None):
        stats[rel] = write_fc(P / rel, feats, meta)

    # --- Jiangshan (primary political source) ---------------------------------------
    if (RAW / "jiangshan" / "js" / "atlas_snapshots.js").exists():
        b = jiangshan.load()
        put("territories/jiangshan.geojson", _timed("jiangshan territories", jiangshan.territories, b))
        put("admin_regions/jiangshan.geojson", _timed("jiangshan regions", jiangshan.admin_regions, b))
        put("hydro/jiangshan_historical.geojson", _timed("jiangshan hydrology", jiangshan.historical_hydrology, b))
        put("corridors/jiangshan.geojson", _timed("jiangshan corridors", jiangshan.corridors, b))
        put("events/jiangshan.geojson", _timed("jiangshan events", jiangshan.events, b))
        put("cities/jiangshan.geojson", _timed("jiangshan cities", jiangshan.cities, b))
        write_json(P / "meta/jiangshan_phases.json", jiangshan.phase_intervals(b))
        write_json(P / "meta/jiangshan_dynasties.json", jiangshan.dynasty_periods(b))
    else:
        log.warning("jiangshan raw data missing – layers will be Unavailable")

    # --- historical-basemaps -----------------------------------------------------------
    if (RAW / "hb" / "geojson").exists():
        put("territories/hb.geojson", _timed("hb territories", historical_basemaps.territories))
    # --- Toolbay (research only) -------------------------------------------------------
    if include_toolbay and (RAW / "toolbay" / "data").exists():
        put("territories/toolbay.geojson", _timed("toolbay territories", toolbay.territories))
        write_json(P / "meta/toolbay_rulers.json", toolbay.rulers())

    # --- Natural Earth -------------------------------------------------------------------
    if (RAW / "ne" / "geojson").exists():
        put("modern/claim.geojson", _timed("ne modern claim", natural_earth.modern_claim))
        put("modern/control.geojson", _timed("ne modern control", natural_earth.modern_control))
        put("modern/disputed.geojson", _timed("ne disputed", natural_earth.modern_disputed))
        put("modern/maritime.geojson", _timed("ne maritime", natural_earth.maritime_claim))
        rivers = _timed("ne rivers", natural_earth.modern_rivers)
        for f in rivers:
            p = f["properties"]
            p["name_zh"] = NE_RIVER_ZH.get(p.get("river_key"), p.get("name_zh"))
        put("reference/rivers.geojson", rivers)
        put("reference/lakes.geojson", _timed("ne lakes", natural_earth.modern_lakes))
        put("reference/coastline.geojson", _timed("ne coastline", natural_earth.coastline))
        put("reference/land.geojson", _timed("ne land", natural_earth.land))
        put("reference/physical_regions.geojson", _timed("ne physical regions", natural_earth.physical_regions))

    # --- curated ---------------------------------------------------------------------------
    put("events/yellow_river.geojson", _timed("curated yellow river events", yellow_river_event_features))
    write_json(P / "meta/build_stats.json", stats)
    return stats


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    run()
