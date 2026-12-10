#!/usr/bin/env python3
"""raw → processed (standardised GeoJSON per layer and source). See backend/atlas/pipeline/build.py."""
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from atlas.pipeline import build  # noqa: E402

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    print(build.run(include_toolbay="--no-research-only" not in sys.argv))
