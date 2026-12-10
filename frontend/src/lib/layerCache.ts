/**
 * Content-addressed per-layer cache for `/api/map/{year}` (server side: backend/atlas/services/layer_versions.py).
 *
 * Every feature layer comes with a `version` (hash of its content). The client keeps the heavy part of each
 * layer (`features`, plus `mouths` for the Yellow River) in a small LRU per layer, keyed by version, and tells
 * the server which versions it already holds (`have=layer:version,…`). Layers the server marks `unchanged` are
 * filled back in from the cache, so:
 *   - a year step that changes only the polity layer downloads only the polity layer;
 *   - the same version always resolves to the *same* array object, which lets the map skip `setData` and the
 *     label/marker code skip a rebuild with a plain identity check.
 * Snapshot ids / versions are never shared between layers: each layer has its own cache and its own LRU.
 */

export class Lru<V> {
  private m = new Map<string, V>();
  constructor(readonly capacity: number) {}
  get size() {
    return this.m.size;
  }
  /** Read and mark as most recently used. */
  get(k: string): V | undefined {
    const v = this.m.get(k);
    if (v === undefined) return undefined;
    this.m.delete(k);
    this.m.set(k, v);
    return v;
  }
  has(k: string) {
    return this.m.has(k);
  }
  set(k: string, v: V) {
    this.m.delete(k);
    this.m.set(k, v);
    while (this.m.size > this.capacity) this.m.delete(this.m.keys().next().value as string);
  }
  /** Keys, most recently used first. */
  keys(): string[] {
    return [...this.m.keys()].reverse();
  }
  clear() {
    this.m.clear();
  }
}

type Heavy = Record<string, unknown>;
export type Layer = Record<string, unknown> & { version?: string; unchanged?: boolean };

/** How many parsed versions of each layer are kept, and how many of them are advertised to the server. */
const POLICY: Record<string, { keep: number; advertise: number }> = {
  territories: { keep: 10, advertise: 6 },
  regions: { keep: 10, advertise: 6 },
  cities: { keep: 14, advertise: 6 },
  yellow_river: { keep: 16, advertise: 8 },
  events: { keep: 16, advertise: 4 },
};
const DEFAULT_POLICY = { keep: 6, advertise: 3 };
/** The server accepts at most 96 entries / 2400 characters. */
const MAX_ADVERTISED = 80;

export const FEATURE_LAYERS = ["territories", "regions", "rivers", "lakes", "coastlines", "walls", "canals", "routes", "cities", "events"] as const;
export const MODERN_LAYERS = ["claim", "control", "disputed", "maritime_claim"] as const;

/** Heavy keys that are withheld for an unchanged layer. */
function heavyKeys(name: string): string[] {
  return name === "yellow_river" ? ["features", "mouths"] : ["features"];
}

/** All (name, layer) slots of a `/api/map` response that carry a version. */
export function layerSlots(raw: Record<string, unknown>): { name: string; layer: Layer }[] {
  const out: { name: string; layer: Layer }[] = [];
  const isLayer = (v: unknown): v is Layer => !!v && typeof v === "object" && typeof (v as Layer).version === "string";
  for (const n of FEATURE_LAYERS) if (isLayer(raw[n])) out.push({ name: n, layer: raw[n] as Layer });
  if (isLayer(raw.yellow_river)) out.push({ name: "yellow_river", layer: raw.yellow_river as Layer });
  const modern = raw.modern as Record<string, unknown> | undefined;
  if (modern) for (const n of MODERN_LAYERS) if (isLayer(modern[n])) out.push({ name: `modern.${n}`, layer: modern[n] as Layer });
  return out;
}

export interface AbsorbStats {
  /** layers that arrived without geometry and were restored from the cache */
  reused: string[];
  /** layers that arrived with geometry (new to this client) */
  fetched: string[];
  /** layers the server believed we had but the cache no longer holds (evicted in the meantime) */
  missing: string[];
}

export class LayerCache {
  private layers = new Map<string, Lru<Heavy>>();

  private lru(name: string): Lru<Heavy> {
    let l = this.layers.get(name);
    if (!l) {
      const p = POLICY[name.split(".")[0]] ?? DEFAULT_POLICY;
      l = new Lru<Heavy>(p.keep);
      this.layers.set(name, l);
    }
    return l;
  }

  /** `layer:version,…` for the versions worth advertising (most recently used first); empty when nothing is cached. */
  haveParam(): string {
    const parts: string[] = [];
    for (const [name, l] of this.layers) {
      const adv = (POLICY[name.split(".")[0]] ?? DEFAULT_POLICY).advertise;
      for (const v of l.keys().slice(0, adv)) parts.push(`${name}:${v}`);
    }
    return parts.slice(0, MAX_ADVERTISED).join(",");
  }

  /** Cached versions per layer (diagnostics / tests). */
  sizes(): Record<string, number> {
    return Object.fromEntries([...this.layers].map(([k, v]) => [k, v.size]));
  }

  has(name: string, version: string) {
    return this.layers.get(name)?.has(version) ?? false;
  }

  clear() {
    this.layers.clear();
  }

  /**
   * Normalise a freshly parsed response *in place*: unchanged layers get their geometry back from the cache,
   * new layers are stored, and a layer whose version we already hold is re-pointed at the cached geometry so the
   * same version is always the same object. Afterwards the payload looks exactly like a full response.
   */
  absorb(raw: Record<string, unknown>): AbsorbStats {
    const stats: AbsorbStats = { reused: [], fetched: [], missing: [] };
    for (const { name, layer } of layerSlots(raw)) {
      const ver = layer.version as string;
      const keys = heavyKeys(name);
      const lru = this.lru(name);
      if (layer.unchanged) {
        const heavy = lru.get(ver);
        if (!heavy) {
          stats.missing.push(name);
          continue;
        }
        Object.assign(layer, heavy);
        delete layer.unchanged;
        stats.reused.push(name);
      } else {
        const cached = lru.get(ver);
        if (cached) Object.assign(layer, cached);
        else lru.set(ver, Object.fromEntries(keys.map((k) => [k, layer[k]])));
        stats.fetched.push(name);
      }
    }
    return stats;
  }
}
