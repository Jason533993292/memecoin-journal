import { useLayoutEffect, useRef } from "react";

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
const shift = (node: HTMLElement, x: number, y: number) => {
  node.style.transform = "translate3d(" + Math.round(x) + "px," + Math.round(y) + "px,0)";
};

// The practice surface moves as a single layer. Measure within that layer so an
// interrupted transition cannot feed its in-flight offset into the next step.
export function useSpotlight(target: string) {
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    node.showModal();
    return () => {
      node.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  useLayoutEffect(() => {
    const viewport = dialog.current!;
    const stage = surface.current!;
    const card = panel.current!;
    const ring = spot.current!;
    const item = stage.querySelector<HTMLElement>('[data-cj-guide="' + target + '"]');
    const text = card.querySelector<HTMLElement>(".cj-guide-body")!;
    text.scrollTop = 0;
    // Answer buttons disappear on the next step. Keep subsequent arrow keys
    // inside the tour, including when Back becomes disabled on the first step.
    if (!viewport.contains(document.activeElement) || document.activeElement?.matches(":disabled")) {
      text.focus({ preventScroll: true });
    }
    if (!item) {
      // If a future page no longer has this feature, never point at the previous one.
      ring.hidden = true;
      card.style.maxHeight = "";
      card.style.transform = "none";
      card.dataset.side = "center";
      return;
    }
    ring.hidden = false;
    const place = () => {
      const w = viewport.clientWidth;
      const h = viewport.clientHeight;
      const margin = w < 520 || h < 450 ? 10 : 20;
      const gap = h < 450 ? 12 : 20;
      const pad = 6;
      const origin = stage.getBoundingClientRect();
      const box = item.getBoundingClientRect();
      const left = Math.max(5, box.left - origin.left - pad);
      const right = Math.min(w - 5, box.right - origin.left + pad);
      const top = box.top - origin.top - pad;
      const height = box.height + 2 * pad;
      const width = card.offsetWidth;
      const room = width + margin + gap;
      const beside = left >= room || w - right >= room;
      const available = h - margin * 2 - (beside ? 0 : height + gap);
      card.style.maxHeight = Math.floor(Math.max(0, available)) + "px";
      const ch = card.offsetHeight;
      const above = !beside && top + height + gap + ch > h - margin && top >= margin + gap + ch;
      const reserve = beside ? 0 : gap + ch;
      const y = clamp(top, margin + (above ? reserve : 0), h - margin - height - (above ? 0 : reserve));
      const side = beside ? (left >= room ? "left" : "right") : above ? "above" : "below";
      const x = beside
        ? side === "left"
          ? left - gap - width
          : right + gap
        : clamp((left + right - width) / 2, margin, w - width - margin);
      const cardY = beside
        ? clamp(y + (height - ch) / 2, margin, h - margin - ch)
        : above
          ? y - gap - ch
          : y + height + gap;

      shift(stage, 0, y - top);
      ring.style.width = right - left + "px";
      ring.style.height = height + "px";
      shift(ring, left, y);
      card.dataset.side = side;
      shift(card, x, cardY);
    };
    place();
    // Establish the opening position before enabling transitions, including
    // when a new page replaces the practice surface mid-tour.
    viewport.getBoundingClientRect();
    for (const layer of [stage, ring, card]) layer.dataset.placed = "";
    const observer = new ResizeObserver(place);
    for (const element of [item, stage, viewport, card]) observer.observe(element);
    return () => observer.disconnect();
  }, [target]);

  return { dialog, surface, spot, panel };
}
