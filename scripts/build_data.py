#!/usr/bin/env python3
"""One-shot data build: (optionally download) → processed → validated.

    python scripts/build_data.py              # build from data/raw
    python scripts/build_data.py --download   # fetch sources first (needs GitHub access)
    python scripts/build_data.py --no-research-only   # skip the unlicensed Toolbay source
"""
from __future__ import annotations

import argparse
import logging
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--no-research-only", action="store_true")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if args.download:
        cmd = [sys.executable, str(ROOT / "scripts/download/fetch_sources.py")]
        if not args.no_research_only:
            cmd.append("--include-research-only")
        rc = subprocess.call(cmd)
        if rc:
            logging.warning("some downloads failed – continuing with what is available")
    from atlas.pipeline import build, validate
    build.run(include_toolbay=not args.no_research_only)
    rep = validate.run()
    print(f"validation: {len(rep.errors)} errors, {len(rep.warnings)} warnings → docs/VALIDATION_REPORT.md")
    return 1 if rep.errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
