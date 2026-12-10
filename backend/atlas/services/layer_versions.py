"""Per-layer content versions for ``/api/map/{year}``.

Most year steps change only a few layers: across all 2796 years the polity layer has 270 distinct versions,
administrative regions 204, cities 213, Yellow River 393, and rivers/lakes/coastlines/walls/canals/routes
fewer than ten each (see ``PERFORMANCE_REPORT.md``). Re-sending an identical 150 KB territory layer for the
next year is wasted bandwidth, JSON parsing and — on the client — a full ``setData`` re-tessellation.

Protocol
--------
* Every feature layer in the response carries ``version``: a short hash of its ``features`` (and, for the
  Yellow River, ``mouths``). Equal version ⇔ byte-identical geometry and properties.
* The client may send ``?have=layer:version,layer:version,...`` (``modern.claim`` for the nested modern
  layers). A layer whose version is in that list is returned *without* its ``features`` and with
  ``unchanged: true``; small per-year metadata (``year``, ``resolution``, notes, events…) is kept.
* ``versions`` at the top level repeats the map ``layer -> version`` for convenience and diagnostics.

The hash covers content only, so it is independent of source, year, bbox and zoom: two requests that produce
the same geometry get the same version, and a client cache keyed by version can never serve stale data.
"""
from __future__ import annotations

import hashlib
import re
from typing import Any

try:  # orjson is already a dependency of FastAPI's fast path; fall back to json if it is missing
    import orjson

    def _dumps(obj: Any) -> bytes:
        return orjson.dumps(obj, option=orjson.OPT_NON_STR_KEYS)
except ImportError:  # pragma: no cover
    import json

    def _dumps(obj: Any) -> bytes:
        return json.dumps(obj, separators=(",", ":"), default=str).encode()

FEATURE_LAYERS = ("territories", "regions", "rivers", "lakes", "coastlines", "walls", "canals", "routes", "cities", "events")
MODERN_LAYERS = ("claim", "control", "disputed", "maritime_claim")
MAX_HAVE = 96
_VERSION_RE = re.compile(r"^[0-9a-f]{6,20}$")
_LAYER_RE = re.compile(r"^[a-z_]+(\.[a-z_]+)?$")


def version_of(payload: Any) -> str:
    """12-hex-digit content hash of a JSON-serialisable value."""
    return hashlib.blake2b(_dumps(payload), digest_size=6).hexdigest()


def parse_have(raw: str | None) -> dict[str, set[str]]:
    """``"territories:ab12,territories:cd34,regions:ef56"`` -> ``{"territories": {...}, "regions": {...}}``.

    Malformed entries are ignored (never an error: ``have`` is only an optimisation)."""
    out: dict[str, set[str]] = {}
    if not raw:
        return out
    for item in raw.split(",")[:MAX_HAVE]:
        layer, _, ver = item.strip().partition(":")
        if _LAYER_RE.match(layer) and _VERSION_RE.match(ver):
            out.setdefault(layer, set()).add(ver)
    return out


def _stamp(layer_name: str, layer: dict, have: dict[str, set[str]], versions: dict[str, str],
           payload_keys: tuple[str, ...] = ("features",)) -> None:
    """Add ``version`` to ``layer`` in place; strip the heavy keys when the client already has that version."""
    ver = version_of({k: layer.get(k) for k in payload_keys})
    layer["version"] = ver
    versions[layer_name] = ver
    if ver in have.get(layer_name, ()):
        for k in payload_keys:
            layer.pop(k, None)
        layer["unchanged"] = True


def annotate(out: dict, have: dict[str, set[str]] | None = None) -> dict:
    """Stamp every layer of a ``/api/map`` response with its content version (see module docstring)."""
    have = have or {}
    versions: dict[str, str] = {}
    for name in FEATURE_LAYERS:
        layer = out.get(name)
        if isinstance(layer, dict) and isinstance(layer.get("features"), list):
            _stamp(name, layer, have, versions)
    yr = out.get("yellow_river")
    if isinstance(yr, dict) and isinstance(yr.get("features"), dict | list):
        _stamp("yellow_river", yr, have, versions, payload_keys=("features", "mouths"))
    modern = out.get("modern")
    if isinstance(modern, dict):
        for name in MODERN_LAYERS:
            layer = modern.get(name)
            if isinstance(layer, dict) and isinstance(layer.get("features"), list):
                _stamp(f"modern.{name}", layer, have, versions)
    out["versions"] = versions
    return out
