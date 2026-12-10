import type { Map as MLMap } from "maplibre-gl";

/** Optional 3D terrain from local Terrarium tiles served by the backend at /terrain. */
export async function terrainAvailable(): Promise<boolean> {
  try {
    const r = await fetch("/api/health");
    return Boolean((await r.json()).terrain);
  } catch {
    return false;
  }
}

export function setTerrain(map: MLMap, on: boolean) {
  if (on) {
    if (!map.getSource("dem")) {
      map.addSource("dem", { type: "raster-dem", tiles: [`${location.origin}/terrain/{z}/{x}/{y}.png`], tileSize: 256, encoding: "terrarium", maxzoom: 7 });
      map.addLayer({ id: "hillshade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#5a6a62" } }, "land-line");
    }
    map.setTerrain({ source: "dem", exaggeration: 1.4 });
    map.easeTo({ pitch: 50, duration: 800 });
  } else {
    map.setTerrain(null);
    if (map.getLayer("hillshade")) map.removeLayer("hillshade");
    map.easeTo({ pitch: 0, duration: 600 });
  }
}
