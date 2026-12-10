#!/usr/bin/env python3
"""Backend API benchmark: latency (cold / warm), payload size (raw / gzip) per endpoint.

Run against a *running* server:  python scripts/bench/api_bench.py --base http://127.0.0.1:8000 --out perf/results/api_before.json

Years are sampled evenly over the whole range, so the numbers cover sparse and dense eras alike.
Cold = first request after server start (server-side caches empty); warm = repeat of the same URL.
The browser also has its own HTTP cache; ``Accept-Encoding: gzip`` is sent like a browser would.
"""
from __future__ import annotations

import argparse
import json
import statistics
import time
import urllib.request
import zlib
from pathlib import Path

MAP_LAYERS = "territories,regions,rivers,yellow_river,lakes,paleo_sea,walls,canals,routes,cities,events"


def fetch(url: str) -> tuple[float, int, int]:
    req = urllib.request.Request(url, headers={"Accept-Encoding": "gzip"})
    t = time.perf_counter()
    with urllib.request.urlopen(req, timeout=60) as r:
        body = r.read()
        enc = r.headers.get("Content-Encoding")
    ms = (time.perf_counter() - t) * 1000
    raw = len(zlib.decompress(body, 16 + zlib.MAX_WBITS)) if enc == "gzip" else len(body)
    return ms, len(body), raw


def pct(xs: list[float], p: float) -> float:
    xs = sorted(xs)
    if not xs:
        return float("nan")
    k = (len(xs) - 1) * p / 100
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def summarise(xs: list[float]) -> dict:
    return {"n": len(xs), "p50": round(pct(xs, 50), 1), "p95": round(pct(xs, 95), 1),
            "max": round(max(xs), 1) if xs else None, "mean": round(statistics.fmean(xs), 1) if xs else None}


def sample_years(n: int) -> list[int]:
    lo, hi = -770, 2026
    ys = []
    for i in range(n):
        a = lo + round(i * (hi - lo) / (n - 1))
        # no year 0 in the historical calendar
        ys.append(1 if a == 0 else a)
    return sorted(set(ys))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8000")
    ap.add_argument("--years", type=int, default=60)
    ap.add_argument("--out", default="perf/results/api_before.json")
    ns = ap.parse_args()
    base = ns.base.rstrip("/")

    result: dict = {"base": base, "when": time.strftime("%Y-%m-%d %H:%M:%S"), "endpoints": {}}
    ys = sample_years(ns.years)

    # ---- the per-year map payload (what the client fetches on every year change)
    rows = []
    for y in ys:
        url = f"{base}/api/map/{y}?source=auto&zoom=5&modern_view=official&layers={MAP_LAYERS}"
        cold, gz, raw = fetch(url)
        warm = [fetch(url)[0] for _ in range(3)]
        rows.append({"year": y, "cold_ms": cold, "warm_ms": statistics.median(warm), "gzip": gz, "raw": raw})
    result["map_per_year"] = rows
    result["endpoints"]["/api/map/{year} cold"] = summarise([r["cold_ms"] for r in rows])
    result["endpoints"]["/api/map/{year} warm"] = summarise([r["warm_ms"] for r in rows])
    result["map_payload"] = {
        "gzip_bytes": summarise([r["gzip"] for r in rows]),
        "raw_bytes": summarise([r["raw"] for r in rows]),
    }

    # ---- other endpoints used on boot / by panels
    single = {
        "/api/years": "/api/years",
        "/api/coverage": "/api/coverage",
        "/api/event-timeline": "/api/event-timeline",
        "/api/basemap?zoom=4": "/api/basemap?zoom=4",
        "/api/reference?zoom=5": "/api/reference?zoom=5",
        "/api/yellow-river/events": "/api/yellow-river/events",
        "/api/yellow-river/courses": "/api/yellow-river/courses",
        "/api/population": "/api/population",
        "/api/statistics/series": "/api/statistics/series?source=jiangshan",
        "/api/sources": "/api/sources",
    }
    boot = {}
    for label, path in single.items():
        cold, gz, raw = fetch(base + path)
        warm = [fetch(base + path)[0] for _ in range(3)]
        boot[label] = {"cold_ms": round(cold, 1), "warm_ms": round(statistics.median(warm), 1), "gzip": gz, "raw": raw}
    result["boot_endpoints"] = boot

    # ---- per-year auxiliary endpoint used by the side panels
    pol = []
    for y in ys:
        c, _, _ = fetch(f"{base}/api/polities/{y}?source=auto")
        w = fetch(f"{base}/api/polities/{y}?source=auto")[0]
        pol.append((c, w))
    result["endpoints"]["/api/polities/{year} cold"] = summarise([c for c, _ in pol])
    result["endpoints"]["/api/polities/{year} warm"] = summarise([w for _, w in pol])

    out = Path(ns.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=1))

    print(f"years sampled: {len(ys)}")
    for k, v in result["endpoints"].items():
        print(f"{k:34s} p50={v['p50']:8.1f} ms  p95={v['p95']:8.1f} ms  max={v['max']:8.1f}")
    for k in ("gzip_bytes", "raw_bytes"):
        v = result["map_payload"][k]
        print(f"map payload {k:10s} p50={v['p50']/1024:8.0f} KB  p95={v['p95']/1024:8.0f} KB  max={v['max']/1024:8.0f} KB")
    for k, v in boot.items():
        print(f"{k:34s} cold={v['cold_ms']:7.1f} ms  warm={v['warm_ms']:7.1f} ms  gzip={v['gzip']/1024:7.0f} KB  raw={v['raw']/1024:7.0f} KB")


if __name__ == "__main__":
    main()
