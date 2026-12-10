import { LayerCache } from "@/lib/layerCache";
import { perfLayerLoad } from "@/lib/perf";
import type { MapPayload } from "@/types/atlas";
import { api } from "./api";

/** One cache for the whole app: the Atlas, Compare and Yellow River pages share unchanged layers. */
export const layerCache = new LayerCache();

/**
 * Load `/api/map/{year}`, downloading only the layers this client does not hold yet and returning a payload in
 * which every layer's `features` is the cached array for its version (stable identity across years).
 * If the server skipped a layer the cache has meanwhile evicted, ask once more without `have`.
 */
export async function loadMap(year: number, source: string, modernView: string, signal?: AbortSignal): Promise<MapPayload> {
  const raw = await api.map(year, source, modernView, signal, layerCache.haveParam());
  const stats = layerCache.absorb(raw as unknown as Record<string, unknown>);
  if (stats.missing.length === 0) {
    perfLayerLoad(stats.reused.length, stats.fetched.length, 0);
    return raw;
  }
  const full = await api.map(year, source, modernView, signal);
  const again = layerCache.absorb(full as unknown as Record<string, unknown>);
  perfLayerLoad(again.reused.length, again.fetched.length, stats.missing.length);
  return full;
}
