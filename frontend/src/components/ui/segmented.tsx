import { useLayoutEffect, useRef, useState } from "react";

/**
 * The white "thumb" of a segmented control. Render it as the first child of a `.seg` container; it measures the
 * active item (`[data-seg-active="true"]` or Radix's `[data-state="active"]`) and slides to it. It re-measures when
 * the container resizes or the active item changes, so it works for router links and for Radix tabs alike.
 */
export function SegThumb() {
  const ref = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const thumb = ref.current;
    const root = thumb?.parentElement;
    if (!thumb || !root) return;
    const measure = () => {
      const el = root.querySelector<HTMLElement>('[data-seg-active="true"], [data-state="active"]');
      const next = el ? { x: el.offsetLeft, w: el.offsetWidth } : null;
      setBox((prev) => (prev && next && prev.x === next.x && prev.w === next.w ? prev : next));
    };
    measure();
    const raf = requestAnimationFrame(() => setReady(true)); // no slide on the very first paint
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    const mo = new MutationObserver(measure);
    mo.observe(root, { attributes: true, attributeFilter: ["data-state", "data-seg-active"], subtree: true, childList: true, characterData: true });
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      mo.disconnect();
    };
  }, []);

  return (
    <span
      ref={ref}
      aria-hidden
      data-ready={ready}
      className="seg-thumb"
      style={{ width: box?.w ?? 0, transform: `translateX(${box?.x ?? 0}px)`, opacity: box ? 1 : 0 }}
    />
  );
}
