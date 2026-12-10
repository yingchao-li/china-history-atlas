import type { Map as MLMap } from "maplibre-gl";

/** Hatch images for control types, drawn once on a canvas and registered with the map. */
const SIZE = 12;

function draw(kind: string, color: string): ImageData {
  const c = document.createElement("canvas");
  c.width = SIZE;
  c.height = SIZE;
  const g = c.getContext("2d");
  if (!g) return new ImageData(SIZE, SIZE);
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 1.2;
  g.globalAlpha = 0.75;
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  };
  switch (kind) {
    case "diag":
      line(0, SIZE, SIZE, 0);
      line(-SIZE / 2, SIZE / 2, SIZE / 2, -SIZE / 2);
      line(SIZE / 2, SIZE * 1.5, SIZE * 1.5, SIZE / 2);
      break;
    case "diag-rev":
      line(0, 0, SIZE, SIZE);
      line(-SIZE / 2, SIZE / 2, SIZE / 2, SIZE * 1.5);
      line(SIZE / 2, -SIZE / 2, SIZE * 1.5, SIZE / 2);
      break;
    case "dots":
      g.beginPath();
      g.arc(SIZE / 4, SIZE / 4, 1.3, 0, Math.PI * 2);
      g.arc((3 * SIZE) / 4, (3 * SIZE) / 4, 1.3, 0, Math.PI * 2);
      g.fill();
      break;
    case "cross":
      line(0, 0, SIZE, SIZE);
      line(0, SIZE, SIZE, 0);
      break;
    case "rings":
      g.beginPath();
      g.arc(SIZE / 2, SIZE / 2, 3, 0, Math.PI * 2);
      g.stroke();
      break;
    case "plus":
      line(SIZE / 2, 2, SIZE / 2, SIZE - 2);
      line(2, SIZE / 2, SIZE - 2, SIZE / 2);
      break;
    default:
      break;
  }
  return g.getImageData(0, 0, SIZE, SIZE);
}

export const PATTERN_KINDS = ["diag", "diag-rev", "dots", "cross", "rings", "plus"] as const;

export function registerPatterns(map: MLMap) {
  for (const k of PATTERN_KINDS) {
    const id = `pat-${k}`;
    if (!map.hasImage(id)) map.addImage(id, draw(k, "#3b4a52"), { pixelRatio: 2 });
  }
  const id = "pat-disputed-red";
  if (!map.hasImage(id)) map.addImage(id, draw("diag", "#ff3b30"), { pixelRatio: 2 });
  // population: divisions without a record (N/A) — grey hatching, never a colour of the density scale
  if (!map.hasImage("pat-na")) map.addImage("pat-na", draw("diag", "#8e8e93"), { pixelRatio: 2 });
}

/** Hatch swatches for the foreign-power layer, one per power colour. Registered when the data arrives
 *  because the colours belong to the dataset, not to the stylesheet. */
export function registerPowerPatterns(map: MLMap, powers: Record<string, { color: string }>) {
  for (const [key, p] of Object.entries(powers)) {
    const id = `pat-fi-${key}`;
    if (!map.hasImage(id)) map.addImage(id, draw(key === "shared" ? "cross" : "diag-rev", p.color), { pixelRatio: 2 });
  }
}
