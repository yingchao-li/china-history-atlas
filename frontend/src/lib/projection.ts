/**
 * Albers equal-area conic for China (standard parallels 25°N / 47°N, central meridian 105°E) and helpers that
 * fit GeoJSON into an SVG box. Small enough to avoid pulling d3-geo into the bundle; equal-area so that the
 * small-multiple density maps do not exaggerate northern provinces.
 */
const RAD = Math.PI / 180;
const PHI1 = 25 * RAD;
const PHI2 = 47 * RAD;
const LAM0 = 105 * RAD;
const N = (Math.sin(PHI1) + Math.sin(PHI2)) / 2;
const C = Math.cos(PHI1) ** 2 + 2 * N * Math.sin(PHI1);
const RHO0 = Math.sqrt(C - 2 * N * Math.sin(30 * RAD)) / N;

export function albers(lon: number, lat: number): [number, number] {
  const rho = Math.sqrt(C - 2 * N * Math.sin(lat * RAD)) / N;
  const theta = N * (lon * RAD - LAM0);
  return [rho * Math.sin(theta), -(RHO0 - rho * Math.cos(theta))]; // y grows downwards (SVG)
}

type Ring = number[][];
type Geom = GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.Point;

function rings(g: Geom): Ring[] {
  if (g.type === "Polygon") return g.coordinates as Ring[];
  if (g.type === "MultiPolygon") return (g.coordinates as Ring[][]).flat();
  return [[g.coordinates as number[]]];
}

export interface Fit {
  project: (lon: number, lat: number) => [number, number];
  width: number;
  height: number;
}

/**
 * A projection scaled and translated so that every geometry fits in width × height with `pad` pixels to spare.
 * Points south of `minLat` are ignored when fitting (e.g. the scattered South China Sea islets, which would
 * otherwise shrink the mainland to a third of the frame); they are still drawn, possibly outside the box.
 */
export function fitAlbers(geoms: Geom[], width: number, height: number, pad = 6, minLat = -90): Fit {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const g of geoms)
    for (const r of rings(g))
      for (const [lon, lat] of r) {
        if (lat < minLat) continue;
        const [x, y] = albers(lon, lat);
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (!isFinite(x0)) return { project: () => [0, 0], width, height };
  const k = Math.min((width - 2 * pad) / (x1 - x0 || 1), (height - 2 * pad) / (y1 - y0 || 1));
  const dx = (width - k * (x1 - x0)) / 2 - k * x0;
  const dy = (height - k * (y1 - y0)) / 2 - k * y0;
  return {
    project: (lon, lat) => {
      const [x, y] = albers(lon, lat);
      return [k * x + dx, k * y + dy];
    },
    width,
    height,
  };
}

/** SVG path data for a polygonal geometry (rings closed, coordinates rounded to 0.1 px). */
export function pathOf(g: GeoJSON.Polygon | GeoJSON.MultiPolygon, project: Fit["project"]): string {
  let d = "";
  for (const r of rings(g)) {
    r.forEach(([lon, lat], i) => {
      const [x, y] = project(lon, lat);
      d += `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    });
    d += "Z";
  }
  return d;
}
