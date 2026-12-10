#!/usr/bin/env python3
"""Command-line map export (same renderer as POST /api/export).

    python scripts/export/export_map.py 1111 --format png --resolution 4k
    python scripts/export/export_map.py -770 --to 2026 --step 25 --format mp4
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from atlas.export.exporter import ExportRequest, export  # noqa: E402
from atlas.services.store import get_store  # noqa: E402

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("year", type=int)
    ap.add_argument("--to", type=int, dest="year_end")
    ap.add_argument("--step", type=int, default=25)
    ap.add_argument("--format", default="png")
    ap.add_argument("--resolution", default="1080p")
    ap.add_argument("--source", default="auto")
    ap.add_argument("--fps", type=int, default=4)
    ap.add_argument("--out", type=Path, default=Path("exports"))
    a = ap.parse_args()
    req = ExportRequest(year=a.year, year_end=a.year_end, step=a.step, format=a.format, resolution=a.resolution,
                        source=a.source, fps=a.fps)
    print(export(get_store(), req, a.out))
