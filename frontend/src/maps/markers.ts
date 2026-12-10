import maplibregl, { type Map as MLMap } from "maplibre-gl";

export interface MarkerItem {
  id: string;
  lngLat: [number, number];
  className: string;
  text?: string;
  title?: string;
  /** 0 = always visible, higher ranks need more zoom (label density). */
  rank: number;
  /** Text colour override (foreign-power labels). */
  color?: string;
  /** Pixel offset from the point, e.g. to put a label beside its dot instead of on top of it. */
  offset?: [number, number];
  onClick?: () => void;
  popup?: () => HTMLElement;
}

/** Keeps a set of DOM markers in sync with a list of items (diffed by id). */
export class MarkerSet {
  private map: MLMap;
  private markers = new Map<string, { m: maplibregl.Marker; item: MarkerItem }>();
  private density: number;

  constructor(map: MLMap, density = 2) {
    this.map = map;
    this.density = density;
    map.on("zoom", this.updateVisibility);
  }

  setDensity(d: number) {
    this.density = d;
    this.updateVisibility();
  }

  update(items: MarkerItem[]) {
    const keep = new Set(items.map((i) => i.id));
    for (const [id, { m }] of this.markers) {
      if (!keep.has(id)) {
        m.remove();
        this.markers.delete(id);
      }
    }
    for (const item of items) {
      const existing = this.markers.get(item.id);
      if (existing) {
        // touch the DOM only for what actually changed: most markers are identical from one year to the next
        const prev = existing.item;
        const el = existing.m.getElement();
        if (prev.lngLat[0] !== item.lngLat[0] || prev.lngLat[1] !== item.lngLat[1]) existing.m.setLngLat(item.lngLat);
        if (item.offset && (prev.offset?.[0] !== item.offset[0] || prev.offset?.[1] !== item.offset[1])) existing.m.setOffset(item.offset);
        if (prev.className !== item.className) el.className = item.className;
        if ((prev.color ?? "") !== (item.color ?? "")) el.style.color = item.color ?? "";
        if (item.text !== undefined && prev.text !== item.text) this.setText(el, item);
        if (item.title !== prev.title) el.title = item.title ?? "";
        existing.item = item;
        continue;
      }
      const el = document.createElement("div");
      el.className = item.className;
      if (item.color) el.style.color = item.color;
      this.setText(el, item);
      if (item.title) el.title = item.title;
      const m = new maplibregl.Marker({ element: el, anchor: "center", offset: item.offset }).setLngLat(item.lngLat).addTo(this.map);
      if (item.onClick || item.popup) {
        el.style.pointerEvents = "auto";
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const cur = this.markers.get(item.id)?.item ?? item;
          cur.onClick?.();
          if (cur.popup) {
            new maplibregl.Popup({ offset: 12, maxWidth: "320px", closeButton: true })
              .setLngLat(cur.lngLat)
              .setDOMContent(cur.popup())
              .addTo(this.map);
          }
        });
      }
      this.markers.set(item.id, { m, item });
    }
    this.updateVisibility();
  }

  private setText(el: HTMLElement, item: MarkerItem) {
    if (item.className.startsWith("atlas-city")) {
      el.replaceChildren(document.createElement("i"), document.createTextNode(item.text ?? ""));
    } else {
      el.textContent = item.text ?? "";
    }
  }

  private updateVisibility = () => {
    const z = this.map.getZoom();
    // density 0 = off, 1 = low, 2 = normal, 3 = high
    const maxRank = this.density === 0 ? -1 : z < 3.2 ? this.density - 1 : z < 4.6 ? this.density : this.density + 1;
    for (const { m, item } of this.markers.values()) {
      m.getElement().style.display = item.rank <= maxRank ? "" : "none";
    }
  };

  clear() {
    for (const { m } of this.markers.values()) m.remove();
    this.markers.clear();
  }

  destroy() {
    this.clear();
    this.map.off("zoom", this.updateVisibility);
  }
}

export function popupContent(parts: { title: string; subtitle?: string; body?: string; cites?: string[]; note?: string }) {
  const root = document.createElement("div");
  root.style.fontFamily = "var(--font-sans)";
  root.style.fontSize = "12px";
  root.style.lineHeight = "1.55";
  const h = document.createElement("div");
  h.style.fontFamily = "var(--font-serif)";
  h.style.fontWeight = "700";
  h.style.fontSize = "14px";
  h.textContent = parts.title;
  root.appendChild(h);
  if (parts.subtitle) {
    const s = document.createElement("div");
    s.style.color = "#4a5a61";
    s.textContent = parts.subtitle;
    root.appendChild(s);
  }
  if (parts.body) {
    const b = document.createElement("p");
    b.style.margin = "6px 0";
    b.textContent = parts.body;
    root.appendChild(b);
  }
  if (parts.cites?.length) {
    const ul = document.createElement("ul");
    ul.style.margin = "4px 0 0";
    ul.style.paddingLeft = "16px";
    ul.style.color = "#4a5a61";
    for (const c of parts.cites) {
      const li = document.createElement("li");
      li.textContent = c;
      ul.appendChild(li);
    }
    root.appendChild(ul);
  }
  if (parts.note) {
    const n = document.createElement("div");
    n.style.marginTop = "6px";
    n.style.color = "#7a3b2e";
    n.textContent = parts.note;
    root.appendChild(n);
  }
  return root;
}
