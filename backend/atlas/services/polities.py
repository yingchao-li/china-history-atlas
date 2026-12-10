"""Cross-source polity identity: map source-specific labels to canonical period keys."""
from __future__ import annotations

from .store import AtlasStore

# label → candidate canonical keys (disambiguated by year against periods.json)
ALIASES: dict[str, list[str]] = {
    "秦": ["qin"], "Qin": ["qin"],
    "汉": ["xihan", "donghan"], "汉（刘邦）": ["chuhan"], "Han Empire": ["xihan", "donghan"], "Han": ["xihan", "donghan"],
    "西汉": ["xihan"], "东汉": ["donghan"], "新（王莽）": ["xin"], "新": ["xin"],
    "魏": ["wei"], "曹魏": ["wei"], "蜀汉": ["shu"], "吴": ["wu"], "孙吴": ["wu"],
    "晋": ["xijin"], "西晋": ["xijin"], "东晋": ["dongjin"],
    "隋": ["sui"], "Sui Empire": ["sui"], "唐": ["tang"], "Tang Empire": ["tang"], "武周": ["wuzhou"],
    "吐蕃": ["tubo"], "Tufan Empire": ["tubo"],
    "宋": ["beisong", "nansong"], "Song Empire": ["beisong", "nansong"], "北宋": ["beisong"], "南宋": ["nansong"],
    "辽": ["liao"], "Liao": ["liao"], "契丹": ["liao"], "西夏": ["xixia"], "Xixia": ["xixia"],
    "金": ["jin"], "Jin": ["jin"], "大理": ["dali"], "大蒙古国": ["mongol"], "Mongol Empire": ["mongol"],
    "元": ["yuan"], "Great Khanate": ["yuan", "beiyuan"], "北元": ["beiyuan"],
    "明": ["ming"], "Ming Chinese Empire": ["ming"], "后金": ["houjin"], "南明": ["nanming"],
    "清": ["houjin", "qing"], "Manchu Empire": ["houjin", "qing"], "太平天国": ["taiping"],
    "中华民国": ["roc"], "Chinese warlords": ["roc"], "China": ["roc", "prc"], "中国": ["roc", "prc"],
    "中华人民共和国": ["prc"], "大蒙古国": ["mongol"], "十六国": ["shiliuguo"],
}

# Existence of polities that are not periods of their own in periods.json (inclusive years). Used to tell when a
# label carried forward from an older snapshot no longer exists in the requested year.
EXTRA_RANGES: dict[str, tuple[int, int]] = {
    "北魏": (386, 534), "南齐": (479, 502), "柔然": (402, 555), "北凉": (397, 439), "汉赵（前赵）": (304, 329),
    "突厥": (552, 744), "回鹘": (744, 840), "高句丽": (-37, 668), "百济": (-18, 660), "新罗": (-57, 935),
    "渤海": (698, 926), "南越": (-204, -111), "闽越": (-202, -110), "西辽": (1124, 1218), "南诏": (738, 902),
    "南诏/大理": (738, 1253), "荷属台湾": (1624, 1662), "伪满洲国": (1932, 1945), "秦国": (-905, -222),
    "唐（武周）": (618, 907), "金帐汗国": (1242, 1502), "察合台汗国": (1225, 1680), "伊利汗国": (1256, 1335),
    "高丽": (918, 1392), "契丹（辽）": (916, 1125),
    # neighbours that historical-basemaps leaves in English (approximate, widely used dates)
    "Parthian Empire": (-247, 224), "Sasanian Empire": (224, 651), "Kushan Empire": (30, 375),
    "Gupta Empire": (320, 550), "Timurid Empire": (1370, 1507), "Sultanate of Delhi": (1206, 1526),
    "Mughal Empire": (1526, 1857), "Safavid Empire": (1501, 1736), "Khmer Empire": (802, 1431),
    "Majapahit": (1293, 1527), "Pagan": (849, 1297),
}


def periods(store: AtlasStore) -> dict[str, dict]:
    return {p["key"]: p for p in store.json("periods.json")["periods"]}


PEOPLE_MARKERS = ("诸部", "部落", "故地", "前身", "原数据", "原文")


def label_ranges(store: AtlasStore, label: str | None) -> list[tuple[int, int]]:
    """All existence ranges a label can stand for (e.g. 汉 → 西汉 and 东汉); empty when unknown."""
    if not label:
        return []
    if label in EXTRA_RANGES:
        return [EXTRA_RANGES[label]]
    if label in ALIASES:
        cands = ALIASES[label]
    elif any(w in label for w in PEOPLE_MARKERS):
        return []  # a people, a region or an unresolved area — not a state with dates
    else:
        head = label.split("（")[0].split(" · ")[0].strip()
        if head in EXTRA_RANGES:
            return [EXTRA_RANGES[head]]
        cands = ALIASES.get(head) or []
    per = periods(store)
    return [(per[k]["start"], per[k]["end"]) for k in cands if k in per]


def canonical_key(store: AtlasStore, label: str | None, year: int, tolerance: int = 3) -> str | None:
    """Canonical period key of a label in a year. The small tolerance absorbs off-by-a-few phase boundaries but
    keeps homonyms apart (the Warring-States state 秦 is not the 秦 dynasty; 刘宋 is not 北宋)."""
    if not label:
        return None
    cands = ALIASES.get(label)
    if not cands:
        # labels such as "唐 · 岐" or "南宋（闽广行朝）": use the leading name
        head = label.split("（")[0].split(" · ")[0].strip()
        cands = ALIASES.get(head)
    if not cands:
        return None
    per = periods(store)
    best, best_d = None, None
    for k in cands:
        p = per.get(k)
        if not p:
            continue
        if p["start"] <= year <= p["end"]:
            return k
        d = min(abs(year - p["start"]), abs(year - p["end"]))
        if d <= tolerance and (best_d is None or d < best_d):
            best, best_d = k, d
    return best
