"""Chinese labels for historical-basemaps (hb) polygons — year-aware, with explicit corrections.

historical-basemaps names polygons in English, one world snapshot per nominal year. Two problems made the
earlier flat translation table wrong:

* the same English name means different polities in different eras ("Jin" is 晋 in 300/400 but 金 in 1150;
  "Han" is 西汉 or 东汉; "Mongol Empire" is 蒙古诸部, 大蒙古国, 元 or 北元);
* some snapshots carry labels that were already wrong for their own year ("Sui Empire" in 700, "Liao" over
  Jin territory in 1200, "Great Khanate" over Ming China in 1400, "Manchu Empire" in 1914 …).

`label()` returns the display name for a name and the snapshot's data year. Upstream errors are corrected
**visibly**: the feature keeps its English name (`name_en`), gets `label_corrected_from` and a Chinese note,
and the UI shows that the label was corrected. Geometry is never changed.

Applied both by the pipeline adapter and when validated hb snapshots are read (so data built before this
module existed is corrected without a rebuild).
"""
from __future__ import annotations

from dataclasses import dataclass

# era-independent translations (East Asian polities only; other names stay in English)
TRANSLATIONS = {
    "Zhou states": "周诸侯国", "Zhow states": "周诸侯国", "Zhoa": "周（Zhoa，原文拼写）", "Sinic": "华夏文化区",
    "Yue": "越", "Xiongnu": "匈奴", "Southern Xiongnu": "南匈奴", "Min-Yue": "闽越", "Nan-Yue": "南越",
    "Yueban": "悦般", "Koguryo": "高句丽", "Silla": "新罗", "Paekche": "百济", "Gojoseon": "古朝鲜", "Hainan": "海南",
    "Tang Empire": "唐", "Göktürks": "突厥", "Uyghurs": "回鹘", "Karluks": "葛逻禄", "Nan-Zhao": "南诏",
    "Nan Chao": "南诏/大理", "Tufan Empire": "吐蕃", "Jurchen Jin": "金", "Chagatai Khanate": "察合台汗国",
    "Khanate of the Golden Horde": "金帐汗国", "Ming Chinese Empire": "明", "Ming Empire": "明", "Qing Empire": "清",
    "Oirat Confederation": "瓦剌", "Korea": "朝鲜", "Post-Ming Warlords": "明末残余势力", "Chinese warlords": "中华民国（军阀割据）",
    "Chinese Warlords": "中华民国（军阀割据）", "Mongolia": "蒙古", "Empire of Japan": "日本帝国", "Imperial Japan": "日本",
    "Japan": "日本", "Đại Việt": "大越", "Annam": "安南", "Champa": "占城", "Kingdom of Kashmir": "克什米尔",
    "Russian Empire": "俄罗斯帝国", "USSR": "苏联", "Russia": "俄罗斯", "Korea, Republic of": "韩国",
    "Korea, Democratic People's Republic of": "朝鲜", "Vietnam": "越南", "India": "印度", "Bhutan": "不丹",
    "Nepal": "尼泊尔", "Burma": "缅甸", "Laos": "老挝", "Western Gokturk Khaganate": "西突厥", "Khitan": "契丹",
    "Khitans": "契丹", "Tungus": "通古斯诸部", "Sixteen Kingdoms": "十六国", "Han Zhao": "汉赵（前赵）",
    "Northern Liang": "北凉", "Ruanruan": "柔然", "Toba Wei": "北魏", "Parhae": "渤海", "Balhae": "渤海",
    "Kara Khitai Khaganate": "西辽", "Mongols": "蒙古诸部", "Goryeo": "高丽", "Taiwanese Tribes": "台湾原住民诸部",
    "Great Khanate": "元", "Hong Kong": "香港", "Ilkhanate": "伊利汗国", "White Horde": "白帐汗国",
}

# (english name, first data year, last data year, chinese name) — inclusive ranges of the snapshot's data year
ERA_NAMES: list[tuple[str, int, int, str]] = [
    ("Qin", -1000, -222, "秦国"), ("Qin", -221, -207, "秦"),
    ("Han Empire", -206, 8, "西汉"), ("Han", -206, 8, "西汉"), ("Han Empire", 25, 220, "东汉"), ("Han", 25, 220, "东汉"),
    ("Jin", 266, 316, "西晋"), ("Jin", 317, 420, "东晋"), ("Jin", 1115, 1234, "金"),
    ("Sui Empire", 581, 618, "隋"),
    ("Song Empire", 960, 1126, "北宋"), ("Song Empire", 1127, 1279, "南宋"),
    ("Liao", 916, 1125, "辽"), ("Xixia", 1038, 1227, "西夏"),
    ("Tibetan Empire", 618, 842, "吐蕃"),
    ("Tibet", -1000, 842, "吐蕃"), ("Tibet", 843, 1270, "吐蕃诸部"), ("Tibet", 1271, 9999, "西藏"),
    ("Mongol Empire", 1206, 1270, "大蒙古国"), ("Mongol Empire", 1271, 1367, "元"), ("Mongol Empire", 1368, 1635, "北元"),
    ("Manchu Empire", 1616, 1635, "后金"), ("Manchu Empire", 1636, 1911, "清"),
    ("Dutch Formosa", 1624, 1662, "荷属台湾"),
    ("Manchuria", 1912, 1931, "东北（奉系，原数据单列）"), ("Manchuria", 1932, 1944, "伪满洲国"),
    ("Manchuria", 1945, 9999, "东北（原数据单列）"),
    ("Xinjiang", 1912, 9999, "新疆（原数据单列）"),
    ("China", 1912, 1948, "中华民国"), ("China", 1949, 9999, "中国"),
    ("Taiwan", -1000, 1682, "台湾"), ("Taiwan", 1683, 1894, "台湾（清）"), ("Taiwan", 1895, 1944, "台湾（日据）"),
    ("Taiwan", 1945, 9999, "台湾"),
    # peoples whose state had not been founded yet (or had broken up) in the snapshot year
    ("Uyghurs", -1000, 743, "回纥诸部"), ("Uyghurs", 744, 840, "回鹘"), ("Uyghurs", 841, 9999, "回鹘诸部"),
    ("Khitans", -1000, 915, "契丹诸部"), ("Khitans", 916, 1125, "契丹（辽）"),
    ("Nan-Zhao", -1000, 737, "六诏（南诏前身）"), ("Ruanruan", -1000, 401, "柔然（部落联盟）"),
]

# polity (sovereignty) assigned to a separately drawn region, by data-year range; see the module notes
ERA_POLITY: list[tuple[str, int, int, str, str]] = [
    ("Tibet", 1271, 1367, "元", "元朝宣政院辖地。"),
    ("Taiwan", 1683, 1894, "清", "原数据单列；1683—1895年台湾属清。"),
    ("Taiwan", 1895, 1944, "日本", "1895—1945年日本殖民统治。"),
    ("Taiwan", 1945, 1948, "中华民国", "原数据单列；1945年台湾光复，归中华民国。"),
    ("Taiwan", 1949, 9999, "中国", "原数据单列；本项目按一个中国原则与中国疆域主张归入中国。"),
    ("Xinjiang", 1912, 1948, "中华民国", "原数据单列；新疆为中华民国行省。"),
    ("Xinjiang", 1949, 9999, "中国", "原数据单列；本项目按中国疆域主张归入中国。"),
    ("Tibet", 1912, 1948, "中华民国", "原数据单列；本项目按中华民国疆域主张归入。"),
    ("Tibet", 1949, 9999, "中国", "原数据单列；1951年起由中华人民共和国管辖，本项目按中国疆域主张归入中国。"),
    ("Manchuria", 1912, 1931, "中华民国", "原数据单列；东北时属中华民国（奉系控制）。"),
    ("Hong Kong", 1842, 1996, "英国", "1842—1997年英国殖民管治。"),
    ("Hong Kong", 1997, 9999, "中国", "1997年起为中华人民共和国香港特别行政区。"),
    ("Manchuria", 1945, 1948, "中华民国", "原数据单列；东北1945年归还中国（中华民国）。"),
    ("Manchuria", 1949, 9999, "中国", "原数据单列；本项目按中国疆域主张归入中国。"),
]


@dataclass(frozen=True)
class Correction:
    name_zh: str
    note_zh: str
    polity_zh: str | None = None


# (data year, english name) → upstream label that is wrong for its own snapshot year
CORRECTIONS: dict[tuple[int, str], Correction] = {
    (500, "Jin Empire"): Correction("南齐", "原数据标为“Jin Empire”；东晋已于420年终结，500年南方政权为南齐（479—502）。"),
    (700, "Sui Empire"): Correction("唐", "原数据标为“Sui Empire”；隋已于618年终结，此为唐（700年时正值武周，690—705年武则天改国号为周）。"),
    (900, "Tibetan Empire"): Correction("吐蕃诸部", "原数据标为“Tibetan Empire”；吐蕃王朝842年后瓦解，900年处于分裂时期。"),
    (1000, "Xixia"): Correction("党项（定难军）", "原数据标为“Xixia”；西夏1038年才建国，1000年为党项李氏的定难军。"),
    (1200, "Liao"): Correction("金", "原数据标为“Liao”；辽已于1125年灭亡，1200年该区域属金。"),
    (1200, "Mongol Empire"): Correction("蒙古诸部", "原数据标为“Mongol Empire”；大蒙古国1206年才建立。"),
    (1400, "Great Khanate"): Correction("明 / 北元（原数据未分）",
                                       "原数据仍标为元朝“Great Khanate”；1368年后中原为明，漠北为北元，原数据未区分二者，面积不可作为任何一方的疆域。"),
    (1400, "Mongol Empire"): Correction("北元", "原数据标为“Mongol Empire”；1400年为北元（蒙古）。"),
    (1400, "Tibet"): Correction("西藏（乌思藏）", "原数据把西藏画作蒙古（北元）属地；明朝在当地设乌思藏、朵甘都指挥使司并册封各教派首领，不属北元。",
                                polity_zh="西藏（乌思藏）"),
    (700, "Paekche"): Correction("新罗（百济故地）", "原数据仍标为“Paekche”；百济660年已亡，676年后其故地归新罗。",
                                 polity_zh="新罗"),
    (700, "Koguryo"): Correction("高句丽故地", "原数据仍标为“Koguryo”；高句丽668年已亡，其故地此时分属唐安东都护府、"
                                 "新罗与698年建立的震国（渤海）等，原数据未区分。"),
    (1914, "Manchu Empire"): Correction("中华民国", "原数据标为“Manchu Empire”；清已于1912年终结。"),
    (1700, "Dutch Formosa"): Correction("台湾（清）", "原数据仍标为荷兰据台；荷兰1662年撤离，1683年起台湾属清。", polity_zh="清"),
}


# "subject of" relations in the source that do not hold for the snapshot year
SUBJECT_IGNORE: dict[tuple[int, str], str] = {
    (1650, "Middag Kingdom"): "原数据把台湾中部大肚王国列为清属地；清1683年才取得台湾。",
}


def _subject_ignored(subj_en: str, name_en: str | None, year: int) -> str | None:
    if subj_en == "Mongol Empire" and year >= 1260:
        return "原数据把各汗国列为蒙古帝国属部；1260年后各汗国各自为政，元（大汗兀鲁思）只是其中之一。"
    return SUBJECT_IGNORE.get((year, name_en or ""))


def _era(name: str, year: int) -> str | None:
    for n, a, b, zh in ERA_NAMES:
        if n == name and a <= year <= b:
            return zh
    return None


def label(name_en: str | None, data_year: int) -> tuple[str, str | None]:
    """(chinese display name, correction note or None) for an hb name in a snapshot's data year."""
    if not name_en:
        return "（未命名区域）", None
    c = CORRECTIONS.get((data_year, name_en))
    if c:
        return c.name_zh, c.note_zh
    zh = _era(name_en, data_year) or TRANSLATIONS.get(name_en)
    return (zh or name_en), None


def polity_assignment(name_en: str | None, data_year: int) -> tuple[str | None, str | None]:
    c = CORRECTIONS.get((data_year, name_en or ""))
    if c and c.polity_zh:
        return c.polity_zh, c.note_zh
    for n, a, b, polity, note in ERA_POLITY:
        if n == name_en and a <= data_year <= b:
            return polity, note
    return None, None


def join_notes(notes: list[str | None]) -> str | None:
    """Join sentences once each: "a。" + "b。" → "a；b。"."""
    parts = list(dict.fromkeys(n.strip().rstrip("。；") for n in notes if n and n.strip()))
    return "；".join(parts) + "。" if parts else None


def relabel(props: dict) -> dict:
    """Corrected copy of the properties of one hb territory feature (idempotent)."""
    p = dict(props)
    dy = p.get("data_year") if p.get("data_year") is not None else p.get("valid_from")
    name_en = p.get("name_en") if p.get("name_en") not in (None, "(unnamed area)") else None
    subj_en = p.get("polity_name_en") if p.get("polity_name_en") and p.get("polity_name_en") != name_en else None
    name_zh, own_note = label(name_en, dy)
    p["name_zh"] = name_zh
    notes = [own_note] if own_note else []
    polity_zh, polity_note = polity_assignment(name_en, dy)
    p["parent_polity_zh"] = None
    if subj_en:
        ignored = _subject_ignored(subj_en, name_en, dy)
        if ignored:
            notes.append(ignored)
        else:
            parent, parent_note = label(subj_en, dy)
            p["parent_polity_zh"] = parent
            polity_zh = polity_zh or parent
            if parent_note:
                notes.append(parent_note)
    if polity_note:
        notes.append(polity_note)
    p["polity_name_zh"] = polity_zh or (name_zh if name_en else None)
    p["label_corrected_from"] = name_en if own_note else None
    p["label_issue"] = join_notes(notes)
    p["notes"] = p["label_issue"]
    return p
