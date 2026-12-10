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
    "中华人民共和国": ["prc"],
}


def periods(store: AtlasStore) -> dict[str, dict]:
    return {p["key"]: p for p in store.json("periods.json")["periods"]}


def canonical_key(store: AtlasStore, label: str | None, year: int, tolerance: int = 30) -> str | None:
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
