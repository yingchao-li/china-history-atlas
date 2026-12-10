#!/usr/bin/env python3
"""Download raw source data into data/raw/<source_id>/ (never modified afterwards).

Every source is fetched from its canonical public location. Files are copied
verbatim and a manifest (commit, URL, SHA-256, retrieval time, licence) is written
next to them so later pipeline stages can prove provenance.

Usage:
    python scripts/download/fetch_sources.py                 # all GitHub-hosted sources
    python scripts/download/fetch_sources.py --only ne hb    # a subset
    python scripts/download/fetch_sources.py --include-research-only   # also Toolbay/cnhistory

Sources that are not on GitHub (CHGIS on Harvard Dataverse, HydroSHEDS, SRTM, ...)
cannot be redistributed or were unreachable from the build environment; see
DATA_SOURCES.md and scripts/download/manual_sources.md for how to add them locally.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"


@dataclass
class GitSource:
    source_id: str
    repo: str
    paths: list[str]
    licence: str
    redistributable: bool
    research_only: bool = False
    notes: str = ""
    extra_files: list[str] = field(default_factory=list)


HB_YEARS = [
    "bc1000", "bc700", "bc500", "bc400", "bc323", "bc300", "bc200", "bc100", "bc1",
    "100", "200", "300", "400", "500", "600", "700", "800", "900", "1000", "1100",
    "1200", "1279", "1300", "1400", "1492", "1500", "1530", "1600", "1650", "1700",
    "1715", "1783", "1800", "1815", "1871", "1872", "1873", "1878", "1879", "1880",
    "1900", "1914", "1920", "1930", "1938", "1945", "1960", "1994", "2000", "2010", "2012",
]

NE_FILES = [
    "ne_10m_admin_0_countries.geojson",
    "ne_10m_admin_0_countries_chn.geojson",
    "ne_10m_admin_0_boundary_lines_maritime_indicator_chn.geojson",
    "ne_10m_admin_0_disputed_areas.geojson",
    "ne_10m_admin_0_boundary_lines_disputed_areas.geojson",
    "ne_10m_admin_0_boundary_lines_land.geojson",
    "ne_10m_rivers_lake_centerlines.geojson",
    "ne_10m_lakes.geojson",
    "ne_10m_lakes_historic.geojson",
    "ne_10m_coastline.geojson",
    "ne_50m_coastline.geojson",
    "ne_50m_land.geojson",
    "ne_10m_land.geojson",
    "ne_10m_populated_places_simple.geojson",
    "ne_10m_geography_regions_polys.geojson",
    "ne_10m_playas.geojson",
    "ne_50m_admin_0_countries.geojson",
    # province outlines for the modern census density layer (scripts/preprocessing/build_modern_provinces.py)
    "ne_10m_admin_1_states_provinces.geojson",
]

SOURCES: dict[str, GitSource] = {
    "hb": GitSource(
        source_id="hb",
        repo="https://github.com/aourednik/historical-basemaps.git",
        paths=[f"geojson/world_{y}.geojson" for y in HB_YEARS] + ["geojson/places.geojson", "LICENSE", "README.md"],
        licence="GPL-3.0",
        redistributable=True,
        notes="World historical basemaps by Andre Ourednik; coarse, world-scale.",
    ),
    "jiangshan": GitSource(
        source_id="jiangshan",
        repo="https://github.com/DeanChensj/jiangshan-map.git",
        paths=[
            "js/atlas_snapshots.js", "js/map_data.js", "js/china_geo_data.js", "js/i18n_dict.js",
            "data/sources", "data/atlas/README.md", "LICENSE", "README_ZH.md", "README.md",
        ],
        licence="GPL-3.0 (prefecture layer derived from CHGIS excluded: academic only, no redistribution)",
        redistributable=True,
        notes="Hand-drawn schematic reconstructions; the CHGIS-derived prefecture layer is NOT imported.",
    ),
    "ne": GitSource(
        source_id="ne",
        repo="https://github.com/nvkelso/natural-earth-vector.git",
        paths=[f"geojson/{f}" for f in NE_FILES] + ["LICENSE.md", "VERSION"],
        licence="Public domain",
        redistributable=True,
        notes="Natural Earth vector data; modern reference only.",
    ),
    "toolbay": GitSource(
        source_id="toolbay",
        repo="https://github.com/keosu/cnhistory.git",
        paths=[
            "data/metadata.json", "data/focus/entities.json", "data/focus/rulers.json",
            "data/focus/polity-labels.geojson", "data/focus/territory-timeline.json",
            "data/focus/territory-timeline.curated.json", "data/derived/merged",
            "data/derived/curated", "data/corrections.json", "data/source-issues.json",
            "README.md", "DATA_FORMAT.md",
        ],
        licence="UNKNOWN (no licence in repository; data extracted from toolbay.cc; rights remain with owners)",
        redistributable=False,
        research_only=True,
        notes="Raster-traced approximate territories (0.1 deg pixels); polity_id not provided by source.",
    ),
}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def run(cmd: list[str], cwd: Path | None = None) -> str:
    res = subprocess.run(cmd, cwd=cwd, check=True, capture_output=True, text=True,
                         env={"GIT_TERMINAL_PROMPT": "0", **__import__("os").environ})
    return res.stdout.strip()


def fetch_git(src: GitSource, cache_dir: Path | None) -> dict:
    target = RAW / src.source_id
    with tempfile.TemporaryDirectory() as tmp:
        clone = Path(cache_dir) if cache_dir else Path(tmp) / "repo"
        if not (clone / ".git").exists():
            run(["git", "-c", "gc.auto=0", "clone", "--depth", "1", "--filter=blob:none",
                 "--no-checkout", src.repo, str(clone)])
        run(["git", "-c", "gc.auto=0", "checkout", "HEAD", "--", *src.paths], cwd=clone)
        commit = run(["git", "rev-parse", "HEAD"], cwd=clone)
        commit_date = run(["git", "log", "-1", "--format=%cI"], cwd=clone)
        target.mkdir(parents=True, exist_ok=True)
        files = []
        for rel in src.paths:
            p = clone / rel
            items = [p] if p.is_file() else sorted(x for x in p.rglob("*") if x.is_file())
            for item in items:
                relpath = item.relative_to(clone)
                dest = target / relpath
                dest.parent.mkdir(parents=True, exist_ok=True)
                if dest.exists() and sha256(dest) == sha256(item):
                    pass
                else:
                    shutil.copy2(item, dest)
                files.append({"path": str(relpath), "bytes": dest.stat().st_size, "sha256": sha256(dest)})
    manifest = {
        "source_id": src.source_id,
        "repository": src.repo,
        "commit": commit,
        "commit_date": commit_date,
        "retrieved_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "licence": src.licence,
        "redistributable": src.redistributable,
        "research_only": src.research_only,
        "notes": src.notes,
        "files": files,
    }
    (target / "MANIFEST.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", nargs="*", help="source ids to fetch")
    ap.add_argument("--include-research-only", action="store_true",
                    help="also fetch sources without a redistribution licence (local research use)")
    ap.add_argument("--cache", type=Path, default=None,
                    help="directory holding existing clones named after source ids (offline reuse)")
    args = ap.parse_args(argv)

    wanted = args.only or [s for s, v in SOURCES.items() if args.include_research_only or not v.research_only]
    failures = []
    for sid in wanted:
        src = SOURCES[sid]
        cache = (args.cache / sid) if args.cache else None
        print(f"[fetch] {sid}: {src.repo}")
        try:
            m = fetch_git(src, cache)
            total = sum(f["bytes"] for f in m["files"]) / 1e6
            print(f"   ok  commit={m['commit'][:10]} files={len(m['files'])} size={total:.1f} MB")
        except subprocess.CalledProcessError as exc:  # network blocked, repo moved, ...
            print(f"   FAILED: {exc.stderr.strip()[:300]}", file=sys.stderr)
            failures.append(sid)
    if failures:
        print(f"Failed sources: {failures}. The pipeline will mark their layers as Unavailable.", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
