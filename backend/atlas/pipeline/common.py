"""Shared helpers for the data pipeline (raw → processed → validated)."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any, Iterable

from shapely.geometry import mapping
from shapely.geometry.base import BaseGeometry

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / "data"
RAW = DATA / "raw"
PROCESSED = DATA / "processed"
VALIDATED = DATA / "validated"
CURATED = DATA / "curated"

# Region of interest used when clipping world-scale datasets (west, south, east, north).
ROI = (55.0, -2.0, 152.0, 62.0)

STANDARD_FIELDS = (
    "id", "layer", "source_id", "name_zh", "name_en", "valid_from", "valid_to",
    "temporal_precision", "spatial_precision", "confidence_level", "reconstruction_method", "notes",
)


def slug(text: str) -> str:
    text = text.strip().lower()
    text = re.sub(r"[\s/·・,()（）]+", "-", text)
    text = re.sub(r"[^\w\-]+", "", text)
    return text.strip("-") or hashlib.md5(text.encode()).hexdigest()[:8]


def stable_id(*parts: Any) -> str:
    raw = "|".join(str(p) for p in parts)
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def feature(geom: BaseGeometry | None, props: dict[str, Any]) -> dict:
    missing = [f for f in STANDARD_FIELDS if f not in props]
    if missing:
        raise ValueError(f"feature missing standard fields {missing}: {props.get('id')}")
    return {"type": "Feature", "geometry": mapping(geom) if geom is not None else None, "properties": props}


def write_fc(path: Path, features: Iterable[dict], meta: dict | None = None) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    feats = list(features)
    fc = {"type": "FeatureCollection", "features": feats}
    if meta:
        fc["metadata"] = meta
    path.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return len(feats)


def read_fc(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")


def js_literal(source: str, marker: str) -> Any:
    """Parse the JSON literal that follows ``marker`` in a JavaScript file *as data*.

    The JavaScript is never executed: only the JSON-compatible literal after the
    assignment is decoded, which is how third-party atlas bundles are ingested safely.
    """
    i = source.find(marker)
    if i < 0:
        raise KeyError(f"marker {marker!r} not found")
    i += len(marker)
    while source[i] in " \t\r\n=":
        i += 1
    value, _ = json.JSONDecoder().raw_decode(source[i:])
    return value


_VLQ_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-"
_VLQ_LOOKUP = {c: i for i, c in enumerate(_VLQ_ALPHABET)}


def decode_vlq_ring(encoded: str, scale: float = 100.0) -> list[tuple[float, float]]:
    """Decode a zig-zag VLQ delta-encoded coordinate string (base64-like alphabet).

    Each coordinate is two VLQ numbers (dx, dy); 5 data bits per char, bit 5 = continuation.
    """
    out: list[tuple[float, float]] = []
    i, n, x, y = 0, len(encoded), 0, 0
    lookup = _VLQ_LOOKUP
    while i < n:
        vals = []
        for _ in range(2):
            shift = v = 0
            while True:
                b = lookup[encoded[i]]
                i += 1
                v |= (b & 31) << shift
                shift += 5
                if b < 32:
                    break
            vals.append(~(v >> 1) if (v & 1) else (v >> 1))
        x += vals[0]
        y += vals[1]
        out.append((x / scale, y / scale))
    return out


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def manifest(source_id: str) -> dict:
    p = RAW / source_id / "MANIFEST.json"
    return read_json(p) if p.exists() else {}
