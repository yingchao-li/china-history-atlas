# Architecture

## Data layers

```
data/raw/<source>/          verbatim downloads + MANIFEST.json (commit, sha256, licence)   – never modified
        │  backend/atlas/pipeline/{jiangshan,historical_basemaps,toolbay,natural_earth}.py
        ▼
data/processed/<layer>/<source>.geojson   standardised features (fields below)          – reproducible
        │  backend/atlas/pipeline/validate.py  (checks, make_valid, 1e-4° precision, label points)
        ▼
data/validated/
   territories/<source>/<snapshot>.geojson    presentation layer, one file per snapshot
   admin_regions/<source>/<snapshot>.geojson
   layers/*.geojson                           hydrology, corridors, events, cities, modern, reference
   catalog.sqlite                             snapshots(valid_from, valid_to, data_year, path, …) + features index
   validation_report.json                     errors / warnings / coverage (also docs/VALIDATION_REPORT.md)
   *.json                                     curated tables copied for the API
```

### Standard feature fields
`id, layer, source_id, name_zh, name_en, valid_from, valid_to, temporal_precision, spatial_precision,
confidence_level, reconstruction_method, notes` – plus per layer: `snapshot_id, polity_name_zh/en,
parent_polity_zh, role_raw, control_type, control_basis, is_main, data_year, area_km2 / length_km, citations,
label, bbox, redistributable, …`.

Entities of the specification map to layers as follows: Polity/TerritorySnapshot → `territory`;
AdministrativeDivision → `admin_region`; HistoricalCity/Capital → `city` (`capital_periods`);
HistoricalEvent → `event`; RiverCourse/RiverBranch → `river` (`channel_type`, `rank`); RiverMouth → derived in
`hydrology/yellow_river.py`; RiverBreach → curated `yellow_river_events.json`; HistoricalLake → `lake`;
HistoricalCoastline → `paleo_sea` (+ modern `coastline` reference); HistoricalCanal/Wall → `canal`/`wall`;
PopulationEstimate → `population.json`; DataSource → `sources.json`; TerritorialClaim → `modern_claim`,
`maritime_claim`; UncertaintyRegion → `modern_disputed` + per-feature `confidence_level`.

## Temporal engine
* `atlas/temporal/calendar.py`: historical years, no year 0, astronomical arithmetic, half-open intervals.
* `AtlasStore.resolve(source, year)` looks up the snapshot whose interval contains the year:
  `interval` (phase data), `exact_snapshot` / `carried_forward` (single-year snapshots, with `gap_years`),
  `gap_fill` (a missing year inside a source, ≤ 5 years), or `unavailable`. Never interpolates geometry.
* `source=auto` tries `jiangshan → toolbay → hb` (configurable with `ATLAS_AUTO_SOURCES`); a short internal gap of
  the preferred source is bridged instead of switching sources for one year.
* Years ≥ 1949 with `source=auto` use the modern layers (official / control / research views).

## Backend services
| module | responsibility |
|---|---|
| `services/store.py` | SQLite catalog, LRU snapshot cache, small-layer cache, temporal resolution, zoom-dependent simplification |
| `services/atlas_service.py` | map assembly, polity summaries (areas by control type, geodesic unions, population, capitals, rulers), series, modern map, comparison, search |
| `hydrology/yellow_river.py` | course for a year: curated period + available geometry + conflict detection; mouths; line-comparison metrics |
| `gis/compare.py` | intersection/union/symmetric difference, IoU, geodesic area difference, Hausdorff, mean boundary distance |
| `export/exporter.py` | matplotlib renderer (Albers equal-area), batch ZIP, GIF, MP4 (ffmpeg), GeoJSON/TopoJSON/CSV |

API: see http://localhost:8000/docs. Main endpoints: `/api/years`, `/api/map/{year}`, `/api/territories/{year}`,
`/api/polities/{year}`, `/api/polities/{name}/history`, `/api/regions/{year}`, `/api/cities/{year}`,
`/api/rivers/{year}`, `/api/yellow-river/{year}`, `/api/yellow-river/events`, `/api/yellow-river/courses`,
`/api/yellow-river/compare`, `/api/lakes/{year}`, `/api/coastlines/{year}`, `/api/canals/{year}`,
`/api/walls/{year}`, `/api/events/{year}`, `/api/statistics/{year}`, `/api/statistics/series`, `/api/population`,
`/api/modern/{year}`, `/api/sources`, `/api/coverage`, `/api/search`, `/api/basemap`, `/api/reference`,
`/api/foreign-influence` (late-Qing spheres of influence, leased territories and treaty ports; one static payload for all years, filtered client-side, or `?year=`),
`POST /api/compare`, `POST /api/export`. Map endpoints accept `bbox`, `zoom`, `source`.

## Frontend
* **State**: Zustand (`stores/atlasStore.ts`, persisted): year, playback, source, map mode, modern view, layer settings and order, selection.
* **Data**: TanStack Query; per-year payload keeps the previous map on screen while loading and prefetches neighbouring years in the playback direction. Playback is frame-locked (advances only when the year's data has arrived).
* **Map**: MapLibre with an offline style (no tile server, no glyph server). Polygons/lines are GeoJSON sources; control types use opacity, dash and canvas-generated hatch patterns; labels, cities and events are DOM markers with zoom-dependent density. Optional 3D terrain from local Terrarium tiles.
* **Pages**: Atlas, Yellow River Explorer, Comparison (side-by-side/swipe/overlay with camera sync), Statistics (ECharts), Data sources.

## Foreign spheres of influence (separate layer)

`data/curated/foreign_influence.json` → `backend/atlas/services/foreign_influence.py` → `GET /api/foreign-influence` → `frontend/src/lib/foreign.ts`
(`foreignForYear`) → `AtlasMap` sources `foreign-spheres` / `foreign-points`.

- It is **not** part of the polity pipeline: its features are `is_territory:false`, `counts_in_polity_area:false`, `control_type:null`, and
  `/api/statistics`, `/api/polities` never read it (tests enforce this).
- Sphere polygons are unions of the province outlines of the Jiangshan `s_qing_g` snapshot (1898—1912) named in the treaties; leased and ceded
  territories and treaty ports are points. Nothing is interpolated or invented.
- The payload is static (~36 KB gzip), cached for an hour, requested only when one of the three foreign layers is visible and the year is in range,
  and held by TanStack Query for the session. `useForeignYear` keeps the filtered object's identity while the set of features is unchanged, so
  stepping through years re-uploads nothing to the map.
