"""FastAPI application: China History Atlas API (OpenAPI docs at /docs)."""
from __future__ import annotations

import logging
import os
import time
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from ..config import ROOT, settings
from ..export.exporter import ExportRequest, export
from ..hydrology import yellow_river
from ..services import atlas_service as svc
from ..services import layer_versions
from ..services.store import AtlasStore, get_store
from ..temporal.calendar import InvalidYearError, validate_year

log = logging.getLogger("atlas.api")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

app = FastAPI(
    title="China History Atlas API",
    version="0.1.0",
    description=("Historical spatio-temporal GIS of China, 770 BCE – 2026 CE. Years are historical integers "
                 "(-221 = 221 BCE, no year 0). Every map response reports which data snapshot was used."),
)
app.add_middleware(GZipMiddleware, minimum_size=2048)
app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins) + ["*"], allow_methods=["*"],
                   allow_headers=["*"])


@app.middleware("http")
async def timing(request: Request, call_next):
    t = time.perf_counter()
    resp = await call_next(request)
    ms = (time.perf_counter() - t) * 1000
    resp.headers["X-Response-Time-ms"] = f"{ms:.1f}"
    if request.url.path.startswith("/api/") and request.method == "GET" and resp.status_code == 200:
        resp.headers.setdefault("Cache-Control", "public, max-age=3600")
    elif request.url.path.startswith("/assets/") and request.method == "GET" and resp.status_code == 200:
        # Vite names every built asset after its content hash, so a given URL never changes
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    if ms > 1500:
        log.warning("slow request %s %.0f ms", request.url.path, ms)
    return resp


@app.exception_handler(InvalidYearError)
async def invalid_year(_: Request, exc: InvalidYearError):
    return JSONResponse(status_code=422, content={"detail": str(exc)})


@app.exception_handler(FileNotFoundError)
async def missing_data(_: Request, exc: FileNotFoundError):
    return JSONResponse(status_code=503, content={"detail": str(exc)})


def store_dep() -> AtlasStore:
    return get_store()


def year_dep(year: int) -> int:
    return validate_year(year)


def parse_bbox(bbox: str | None) -> tuple[float, float, float, float] | None:
    if not bbox:
        return None
    try:
        w, s, e, n = (float(x) for x in bbox.split(","))
    except ValueError as exc:
        raise HTTPException(422, "bbox must be 'west,south,east,north'") from exc
    return (w, s, e, n)


SourceQ = Query("auto", description="auto | jiangshan | hb | toolbay")
ZoomQ = Query(None, ge=0, le=22, description="map zoom used for geometry simplification")
BBoxQ = Query(None, description="viewport west,south,east,north")


# ------------------------------------------------------------------------------- meta
TERRAIN_DIR = ROOT / "data" / "raw" / "terrain"


@app.get("/api/health", tags=["meta"])
def health(store: AtlasStore = Depends(store_dep)):
    return {"status": "ok", "sources": store.sources_with("territory"), "terrain": TERRAIN_DIR.is_dir()}


if TERRAIN_DIR.is_dir():  # optional local Terrarium-encoded DEM tiles (see scripts/download/manual_sources.md)
    app.mount("/terrain", StaticFiles(directory=TERRAIN_DIR), name="terrain")


@app.get("/api/years", tags=["meta"])
def years(store: AtlasStore = Depends(store_dep)):
    return svc.years_info(store)


@app.get("/api/sources", tags=["meta"])
def sources(store: AtlasStore = Depends(store_dep)):
    return {"sources": svc.source_catalog(store), "validation": store.json("validation_report.json")["info"]}


@app.get("/api/coverage", tags=["meta"])
def coverage(store: AtlasStore = Depends(store_dep)):
    return svc.coverage(store)


@app.get("/api/search", tags=["meta"])
def search(q: str = Query(..., min_length=1), store: AtlasStore = Depends(store_dep)):
    return {"query": q, "results": svc.search(store, q)}


# ------------------------------------------------------------------------------- map
@app.get("/api/map/{year}", tags=["map"])
def map_year(year: int = Depends(year_dep), source: str = SourceQ, bbox: str | None = BBoxQ, zoom: float | None = ZoomQ,
             layers: str = Query("territories,rivers,yellow_river,lakes,paleo_sea,walls,canals,cities,events"),
             modern_view: Literal["official", "control", "research"] = "official",
             have: str | None = Query(None, max_length=2400, description="layer:version pairs the client already holds"),
             store: AtlasStore = Depends(store_dep)):
    """All layers for one year in a single response (used by the React client).

    Every feature layer carries a content ``version``; layers whose version is listed in ``have`` come back
    without ``features`` and with ``unchanged: true`` (see ``services/layer_versions.py``)."""
    bb = parse_bbox(bbox)
    want = set(layers.split(","))
    out: dict = {"year": year}
    modern = year >= settings.modern_from_year and source == "auto"
    if "territories" in want:
        out["territories"] = svc.territories(store, year, source, bb, zoom) if not modern else None
    if modern:
        out["modern"] = svc.modern(store, year, modern_view, bb, zoom)
    if "regions" in want:
        out["regions"] = svc.admin_regions(store, year, "jiangshan", bb, zoom)
    # modern reference layers are static: fetched once from /api/reference, not per year
    if "rivers" in want:
        out["rivers"] = svc.rivers(store, year, bb, zoom, include_modern=False)
    if "yellow_river" in want:
        out["yellow_river"] = yellow_river.course(store, year, include_modern=False)
    if "lakes" in want:
        out["lakes"] = svc.lakes(store, year, bb, zoom, include_modern=False)
    if "paleo_sea" in want:
        out["coastlines"] = svc.coastlines(store, year, bb, zoom, include_modern=False)
    if "walls" in want:
        out["walls"] = svc.corridors(store, year, "wall", bb, zoom)
    if "canals" in want:
        out["canals"] = svc.corridors(store, year, "canal", bb, zoom)
    if "routes" in want:
        out["routes"] = svc.corridors(store, year, "route", bb, zoom)
    if "cities" in want:
        out["cities"] = svc.cities(store, year, bb)
    if "events" in want:
        out["events"] = svc.events(store, year)
    return layer_versions.annotate(out, layer_versions.parse_have(have))


@app.get("/api/basemap", tags=["map"])
def basemap(zoom: float | None = ZoomQ, store: AtlasStore = Depends(store_dep)):
    from ..services.store import to_fc
    return {"land": to_fc(store.small("ref_land"), zoom),
            "physical_regions": to_fc(store.small("ref_physical_regions"), zoom),
            "notice_zh": "底图为现代自然地理（Natural Earth），仅作参考。"}


@app.get("/api/reference", tags=["map"])
def reference(zoom: float | None = ZoomQ, store: AtlasStore = Depends(store_dep)):
    """Static modern reference layers (rivers, lakes, coastline, Yellow River) – never historical."""
    from ..services.store import to_fc
    keep = {"id", "name_zh", "name_en", "river_key", "rank", "is_modern_reference", "featurecla"}
    return {"rivers": to_fc(store.small("ref_rivers"), zoom, keep),
            "lakes": to_fc(store.small("ref_lakes"), zoom, keep),
            "coastline": to_fc(store.small("ref_coastline"), zoom, keep),
            "notice_zh": "现代参考水系与海岸线（Natural Earth，约2010年代），不代表任何历史时期。"}


@app.get("/api/foreign-influence", tags=["map"])
def foreign_influence(year: int | None = Query(None, description="historical year; omit for the whole dataset"),
                      store: AtlasStore = Depends(store_dep)):
    """Foreign spheres of influence, leased territories, cessions and treaty ports (late Qing – 1949).

    Static, year-independent payload (the client filters by year). Spheres are diplomatic claims drawn as province-level
    proxies; they are NOT territory and are excluded from every polity area statistic.
    """
    from ..services import foreign_influence as fi
    payload = fi.get_payload(store)
    body = payload if year is None else fi.for_year(payload, validate_year(year))
    return JSONResponse(body, headers={"Cache-Control": "public, max-age=3600"})


@app.get("/api/territories/{year}", tags=["political"])
def territories(year: int = Depends(year_dep), source: str = SourceQ, bbox: str | None = BBoxQ,
                zoom: float | None = ZoomQ, control_types: str | None = None,
                store: AtlasStore = Depends(store_dep)):
    ct = set(control_types.split(",")) if control_types else None
    return svc.territories(store, year, source, parse_bbox(bbox), zoom, ct)


@app.get("/api/regions/{year}", tags=["political"])
def regions(year: int = Depends(year_dep), bbox: str | None = BBoxQ, zoom: float | None = ZoomQ,
            store: AtlasStore = Depends(store_dep)):
    return svc.admin_regions(store, year, "jiangshan", parse_bbox(bbox), zoom)


@app.get("/api/polities/{year}", tags=["political"])
def polities(year: int = Depends(year_dep), source: str = SourceQ, store: AtlasStore = Depends(store_dep)):
    return svc.polities_at(store, year, source)


@app.get("/api/polity-history", tags=["political"])
def polity_history_q(name: str, source: str = "jiangshan", store: AtlasStore = Depends(store_dep)):
    return svc.polity_history(store, name, source)


@app.get("/api/polities/{polity_id}/history", tags=["political"])
def polity_history(polity_id: str, source: str = "jiangshan", store: AtlasStore = Depends(store_dep)):
    return svc.polity_history(store, polity_id, source)


@app.get("/api/cities/{year}", tags=["human"])
def cities(year: int = Depends(year_dep), capitals_only: bool = False, bbox: str | None = BBoxQ,
           store: AtlasStore = Depends(store_dep)):
    return svc.cities(store, year, parse_bbox(bbox), capitals_only)


@app.get("/api/events/{year}", tags=["human"])
def events(year: int = Depends(year_dep), window: int = Query(0, ge=0, le=200), category: str | None = None,
           store: AtlasStore = Depends(store_dep)):
    return svc.events(store, year, window, category)


@app.get("/api/event-timeline", tags=["human"])
def event_timeline(store: AtlasStore = Depends(store_dep)):
    return {"events": svc.event_timeline(store)}


@app.get("/api/walls/{year}", tags=["human"])
def walls(year: int = Depends(year_dep), store: AtlasStore = Depends(store_dep)):
    return svc.corridors(store, year, "wall")


@app.get("/api/canals/{year}", tags=["human"])
def canals(year: int = Depends(year_dep), store: AtlasStore = Depends(store_dep)):
    return svc.corridors(store, year, "canal")


# ------------------------------------------------------------------------------- physical
@app.get("/api/rivers/{year}", tags=["physical"])
def rivers(year: int = Depends(year_dep), include_modern: bool = True, bbox: str | None = BBoxQ,
           zoom: float | None = ZoomQ, store: AtlasStore = Depends(store_dep)):
    return svc.rivers(store, year, parse_bbox(bbox), zoom, include_modern)


@app.get("/api/lakes/{year}", tags=["physical"])
def lakes(year: int = Depends(year_dep), store: AtlasStore = Depends(store_dep)):
    return svc.lakes(store, year)


@app.get("/api/coastlines/{year}", tags=["physical"])
def coastlines(year: int = Depends(year_dep), zoom: float | None = ZoomQ, store: AtlasStore = Depends(store_dep)):
    return svc.coastlines(store, year, None, zoom)


@app.get("/api/yellow-river/events", tags=["yellow river"])
def yr_events(store: AtlasStore = Depends(store_dep)):
    return store.json("yellow_river_events.json")


@app.get("/api/yellow-river/courses", tags=["yellow river"])
def yr_courses(store: AtlasStore = Depends(store_dep)):
    return yellow_river.all_courses(store)


@app.get("/api/yellow-river/compare", tags=["yellow river"])
def yr_compare(year_a: int, year_b: int, store: AtlasStore = Depends(store_dep)):
    return yellow_river.compare(store, validate_year(year_a), validate_year(year_b))


@app.get("/api/yellow-river/{year}", tags=["yellow river"])
def yr_year(year: int = Depends(year_dep), include_modern: bool = True, store: AtlasStore = Depends(store_dep)):
    return yellow_river.course(store, year, include_modern=include_modern)


# ------------------------------------------------------------------------------- modern
@app.get("/api/modern/{year}", tags=["modern"])
def modern(year: int = Depends(year_dep), view: Literal["official", "control", "research"] = "official",
           zoom: float | None = ZoomQ, store: AtlasStore = Depends(store_dep)):
    out = svc.modern(store, year, view, None, zoom)
    if out.get("available"):
        out["area"] = svc.modern_china_area(store, year)
    return out


# ------------------------------------------------------------------------------- statistics
@app.get("/api/statistics/series", tags=["statistics"])
def stats_series(source: str = "jiangshan", store: AtlasStore = Depends(store_dep)):
    return svc.main_area_series(store, source)


@app.get("/api/statistics/{year}", tags=["statistics"])
def stats_year(year: int = Depends(year_dep), source: str = SourceQ, store: AtlasStore = Depends(store_dep)):
    return svc.statistics(store, year, source)


@app.get("/api/population", tags=["statistics"])
def population(store: AtlasStore = Depends(store_dep)):
    """National register and census totals, each with source, data label and confidence."""
    return svc.population_table(store)


@app.get("/api/population/regional", tags=["statistics"])
def population_regional(tolerance: float = Query(0.03, ge=0.005, le=0.2, description="outline simplification (degrees)"),
                        store: AtlasStore = Depends(store_dep)):
    """Recorded population by first-level division with density, centre of population and comparable changes."""
    from ..services import population as pop
    return pop.get_payload(store, tolerance)


@app.get("/api/population/regional/at/{year}", tags=["statistics"])
def population_regional_at(year: int = Depends(year_dep), store: AtlasStore = Depends(store_dep)):
    """Which regional record (if any) the map shows for a year (±10 years, nearest wins, no interpolation)."""
    from ..services import population as pop
    return pop.at_year(store, year)


# ------------------------------------------------------------------------------- compare / export
class CompareSide(BaseModel):
    year: int
    source: str = "auto"
    polity: str | None = Field(None, description="polity label or canonical key (e.g. 'tang', '元')")
    control_types: list[str] | None = None


class CompareBody(BaseModel):
    a: CompareSide
    b: CompareSide


@app.post("/api/compare", tags=["research"])
def compare(body: CompareBody, store: AtlasStore = Depends(store_dep)):
    validate_year(body.a.year)
    validate_year(body.b.year)
    return svc.compare(store, body.a.model_dump(), body.b.model_dump())


class ExportBody(BaseModel):
    year: int
    format: Literal["png", "svg", "pdf", "geojson", "topojson", "csv", "gif", "mp4"] = "png"
    source: str = "auto"
    layers: list[str] = ["territories", "rivers", "yellow_river", "lakes", "paleo_sea", "walls", "canals", "cities"]
    resolution: Literal["1080p", "1440p", "4k"] = "1080p"
    title: str | None = None
    map_mode: str = "political"
    years: list[int] | None = None
    year_end: int | None = None
    step: int | None = Field(None, ge=1, le=500)
    fps: int = Field(4, ge=1, le=30)
    view: list[float] | None = None
    allow_research_only: bool = False


@app.post("/api/export", tags=["export"])
def do_export(body: ExportBody, store: AtlasStore = Depends(store_dep)):
    data = body.model_dump()
    if data.get("view"):
        data["view"] = tuple(data["view"])
    else:
        data.pop("view")
    frames = None
    if body.year_end is not None:
        from ..export.exporter import frame_years
        frames = len(frame_years(ExportRequest(**data)))
        if frames > 400:
            raise HTTPException(422, f"{frames} frames requested; increase 'step' (max 400 frames per request)")
    try:
        path = export(store, ExportRequest(**data))
    except PermissionError as exc:
        raise HTTPException(403, str(exc)) from exc
    media = {"png": "image/png", "svg": "image/svg+xml", "pdf": "application/pdf", "geojson": "application/geo+json",
             "topojson": "application/json", "csv": "text/csv", "gif": "image/gif", "mp4": "video/mp4"}
    mt = "application/zip" if path.suffix == ".zip" else media[body.format]
    return FileResponse(path, media_type=mt, filename=path.name)


# ------------------------------------------------------------------------------- static frontend
DIST = Path(os.environ.get("ATLAS_FRONTEND_DIST") or ROOT / "frontend" / "dist")
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = DIST / path
        if path and f.is_file():
            return FileResponse(f)
        # the entry page points at the current hashed assets, so it must be revalidated on every visit
        return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
