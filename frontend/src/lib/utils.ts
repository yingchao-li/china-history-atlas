import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatArea(km2: number | null | undefined): string {
  if (km2 === null || km2 === undefined) return "N/A";
  if (km2 >= 1e6) return `${(km2 / 1e6).toFixed(2)} 百万 km²`;
  if (km2 >= 1e4) return `${(km2 / 1e4).toFixed(1)} 万 km²`;
  return `${Math.round(km2).toLocaleString("zh-CN")} km²`;
}

export function formatCount(n: number | null | undefined): string {
  if (n === null || n === undefined) return "N/A";
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)} 亿`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(1)} 万`;
  return n.toLocaleString("zh-CN");
}

export function debounce<T extends (...args: never[]) => void>(fn: T, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...args: Parameters<T>) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
