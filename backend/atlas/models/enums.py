"""Controlled vocabularies shared by the pipeline, the API and the frontend."""
from __future__ import annotations

from enum import Enum


class ControlType(str, Enum):
    DIRECT = "direct_administrative"        # 直接行政管辖
    MILITARY = "military_administration"    # 军事管辖（如都护府）
    INDIRECT = "indirect_administration"    # 间接行政管理
    JIMI = "jimi_administration"            # 羁縻统治
    FEUDAL = "feudal_territory"             # 宗王或封建领地
    VASSAL = "vassal_state"                 # 附属国
    TRIBUTARY = "tributary_relationship"    # 朝贡关系（不等于领土）
    DISPUTED = "disputed_territory"         # 争议疆域
    UNKNOWN = "unknown_control"             # 控制性质不明确

    @property
    def label_zh(self) -> str:
        return CONTROL_LABELS_ZH[self]


CONTROL_LABELS_ZH = {
    ControlType.DIRECT: "直接行政管辖",
    ControlType.MILITARY: "军事管辖",
    ControlType.INDIRECT: "间接行政管理",
    ControlType.JIMI: "羁縻统治",
    ControlType.FEUDAL: "宗王/封建领地",
    ControlType.VASSAL: "附属国",
    ControlType.TRIBUTARY: "朝贡关系",
    ControlType.DISPUTED: "争议疆域",
    ControlType.UNKNOWN: "控制性质不明",
}

# Whether a control type is counted as territory of the parent polity for "direct" area statistics.
COUNTS_AS_DIRECT = {ControlType.DIRECT}
COUNTS_AS_INFLUENCE = {
    ControlType.DIRECT, ControlType.MILITARY, ControlType.INDIRECT, ControlType.JIMI,
    ControlType.FEUDAL, ControlType.VASSAL,
}  # TRIBUTARY deliberately excluded: tribute is not sovereignty


class Confidence(str, Enum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    UNKNOWN = "unknown"


class TemporalPrecision(str, Enum):
    DAY = "day"
    YEAR = "year"
    PHASE = "phase"            # a curated phase covering several years
    SNAPSHOT = "snapshot"      # a single nominal year, carried forward to the next snapshot
    PERIOD = "period"          # a whole dynasty/era
    APPROXIMATE = "approximate"


class LayerKind(str, Enum):
    TERRITORY = "territory"
    ADMIN_REGION = "admin_region"
    RIVER = "river"
    LAKE = "lake"
    PALEO_SEA = "paleo_sea"
    CANAL = "canal"
    WALL = "wall"
    ROUTE = "route"
    CITY = "city"
    EVENT = "event"
    MODERN_CLAIM = "modern_claim"
    MODERN_CONTROL = "modern_control"
    MODERN_DISPUTED = "modern_disputed"
    MARITIME_CLAIM = "maritime_claim"


class Availability(str, Enum):
    AVAILABLE = "available"
    APPROXIMATE = "approximate"
    UNAVAILABLE = "unavailable"
    UNKNOWN = "unknown"
