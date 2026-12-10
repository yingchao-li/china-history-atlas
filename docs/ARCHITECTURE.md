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
`POST /api/compare`, `POST /api/export`. Map endpoints accept `bbox`, `zoom`, `source`; `/api/map/{year}` also `have` (layer versions the client already holds).

## Frontend
* **State**: Zustand (`stores/atlasStore.ts`, persisted): year, playback, source, map mode, modern view, layer settings and order, selection.
* **Data**: TanStack Query. The per-year payload keeps the previous map on screen while loading; geometry is cached **per layer and by content version** (below), so a year step downloads only the layers that changed. Playback is frame-locked (advances only when the year's data has arrived).
* **Map**: MapLibre with an offline style (no tile server, no glyph server). Polygons/lines are GeoJSON sources; control types use opacity, dash and canvas-generated hatch patterns; labels, cities and events are DOM markers with zoom-dependent density. Optional 3D terrain from local Terrarium tiles. The Atlas map is created once and kept alive for the whole session (see *Map lifecycle*).

## Map data flow (Phase II-B)

```
 store.year ──(throttle + backpressure)──► loadYear ──► loadMap(year, have=…) ──► /api/map/{year}
 store.scrubYear (timeline drag preview: text + cursor only, no request)            │  every layer: version = hash(content)
                                                                                    │  layers listed in `have` come back without geometry
 LayerCache  (one LRU per layer, keyed by version)  ◄── absorb(): restore unchanged layers, re-point identical
        │                                                  versions at the cached array (stable identity)
        ▼
 payload.<layer>.features  — the *same array object* for as long as that layer's version is unchanged
        ▼
 AtlasMap.setData(id, fc): skipped when the array identity equals what the source already shows;
 label / city / event marker effects are keyed on the same identities, so they rebuild only on real changes.
```

* **Versions** (`backend/atlas/services/layer_versions.py`): a 12-hex content hash per feature layer (and `modern.claim|control|disputed|maritime_claim`; the Yellow River hashes `features` + `mouths`). Equal version ⇔ identical geometry and properties; it does not depend on year, source, bbox or zoom. The client sends `?have=layer:version,…` (≤ 96 entries); matching layers are returned with `unchanged: true` and without `features`. Per-year metadata (`year`, `resolution` — which carries the layer's `snapshot_id` —, notes, Yellow River period/events) is always sent. Malformed `have` is ignored. This is *not* a year→snapshot index: each year still costs one small request.
* **Why content versions rather than snapshot ids**: the data comes from several sources with different cut points, and a layer can be identical across two snapshots (or differ inside one when the Yellow River period changes). Content hashes need no knowledge of source boundaries and cannot go stale; the snapshot id stays in `resolution` for display and citation. `selectedYear` = `store.year` (what the user chose), `scrubYear` = the preview under the pointer while dragging, `displayedYear` = `payload.year`; `window.__atlasPerf.displayed` (with `?perf=1`) shows the year and per-layer versions currently on the map.
* **Cache sizes** (`frontend/src/lib/layerCache.ts`): territories/regions 10 versions (6 advertised), cities 14, Yellow River 16, others 6; `useMapData` keeps the 48 most recent parsed year payloads (they share geometry with the cache) for 2 minutes, so memory is bounded by recently viewed *distinct* versions, not by years visited.
* **Request scheduling** (`frontend/src/lib/prefetcher.ts`, `hooks/useAtlasData.ts`): foreground requests are latest-wins and throttled — at most one request per `clamp(0.8 × recent load time, 50, 250 ms)` and never a second one while the first is in flight (a held arrow key sends the newest year when the previous load returns; after 2.5 s a hung request stops blocking). Timeline dragging only moves the preview; the year is committed after the pointer rests ≥ 140 ms or is released (`lib/scrub.ts`). Prefetch is idle-time only (80 ms after the map is ready, never while scrubbing), 1–2 years in the direction of travel, ≤ 2 concurrent, and every prefetch is aborted as soon as a foreground request starts (unless the foreground just joined it). Geometry is never interpolated between years.

## Map lifecycle

`App` renders `AtlasPage` permanently and only hides it (`display:none`) while another page is shown, so the MapLibre instance, its sources, layers and camera survive route changes; on return `map.resize()` runs once. While hidden the page loads nothing, runs no playback and exposes no canvas to the export dialog (`active` prop). The Yellow River and Comparison pages create their own map instances (their cameras and layer sets differ) and destroy them when left. ECharts is loaded on first use (`charts/EChart.tsx` → `EChartImpl.tsx`). Hashed `/assets/*` are served `immutable`, `index.html` as `no-cache`.
* **Pages**: Atlas, Yellow River Explorer, Comparison (side-by-side/swipe/overlay with camera sync), Population, Statistics (ECharts), Data sources.

## Population (Phase II-D/E)

`data/curated/population.json` (national totals) and `data/curated/population_regional.json` (records by first-level division) →
`backend/atlas/services/population.py` → `GET /api/population`, `GET /api/population/regional`, `GET /api/population/regional/at/{year}`.
Both curated files are read directly (no data rebuild after an edit) and validated on load; the pipeline's validation step runs the same checks.

- Outlines: Jiangshan admin snapshots by id (`AtlasStore.snapshot_by_id`) for the Ming records, `data/curated/geo/china_provinces_ne.geojson` for the
  censuses. Density = recorded persons ÷ geodesic area of the outline. A division in an outline set without a record is `status: no_record` (N/A).
- Every record carries a `display_window` (±10 years, clipped to the outline snapshot's validity). The map picks the nearest record whose window
  contains the year (ties → later); the same rule is implemented in `frontend/src/lib/population.ts` (`pickRegional`) and tested on both sides.
- Changes are only computed for the curated comparisons (same divisions: 1393→1578, 2010→2020). The centre of population is a weighted spherical
  mean of the divisions' representative points.
- Frontend: population map mode adds the `pop-regions` source (layers `pop-fill`, `pop-na`, `pop-na-hatch`, `pop-line`) right above the polity fills
  and hides the polity fill while a regional record is shown; `/population` draws the small multiples as SVG with a shared Albers equal-area
  projection (`lib/projection.ts`), so no extra map instances are created.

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
