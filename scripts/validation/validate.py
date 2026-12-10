#!/usr/bin/env python3
"""processed → validated, with integrity checks and docs/VALIDATION_REPORT.md. See backend/atlas/pipeline/validate.py."""
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from atlas.pipeline import validate  # noqa: E402

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    rep = validate.run()
    print(f"{len(rep.errors)} errors, {len(rep.warnings)} warnings")
    sys.exit(1 if rep.errors else 0)
