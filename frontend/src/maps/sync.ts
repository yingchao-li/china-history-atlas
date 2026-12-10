import type { Map as MLMap } from "maplibre-gl";

/** Keep the camera of several maps in lock-step (dual-map comparison). Returns an unsubscribe. */
export function syncMaps(...maps: MLMap[]): () => void {
  let busy = false;
  const handlers = maps.map((m) => {
    const fn = () => {
      if (busy) return;
      busy = true;
      const c = m.getCenter();
      const view = { center: c, zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() };
      for (const o of maps) if (o !== m) o.jumpTo(view);
      busy = false;
    };
    m.on("move", fn);
    return fn;
  });
  return () => maps.forEach((m, i) => m.off("move", handlers[i]));
}
