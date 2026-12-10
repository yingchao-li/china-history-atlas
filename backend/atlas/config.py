"""Runtime configuration (environment variables prefixed ATLAS_)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("ATLAS_DATA_DIR", ROOT / "data" / "validated")))
    export_dir: Path = field(default_factory=lambda: Path(os.environ.get("ATLAS_EXPORT_DIR", ROOT / "exports")))
    # Sources tried, in order, when the client asks for source="auto".
    auto_sources: tuple[str, ...] = tuple(os.environ.get("ATLAS_AUTO_SOURCES", "jiangshan,toolbay,hb").split(","))
    # Research-only sources (no redistribution licence) are hidden unless enabled.
    enable_research_only: bool = os.environ.get("ATLAS_ENABLE_RESEARCH_ONLY", "1") == "1"
    modern_from_year: int = 1949
    # A missing year inside a source may borrow the previous snapshot for at most this many years.
    max_gap_fill_years: int = int(os.environ.get("ATLAS_MAX_GAP_FILL", "5"))
    cors_origins: tuple[str, ...] = tuple(os.environ.get("ATLAS_CORS", "http://localhost:5173,http://127.0.0.1:5173").split(","))


RESEARCH_ONLY_SOURCES = {"toolbay"}

settings = Settings()
