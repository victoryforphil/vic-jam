import { useLayoutEffect, useRef, type RefObject } from "react";

// Measure in screen pixels: labels zoom with the board, the palette doesn't.
export function useFillPosition(canvas: RefObject<HTMLDivElement | null>) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const palette = ref.current;
    const board = canvas.current;
    if (!palette || !board) return;
    const shape = board.querySelector(".shape.selected")!;
    // Always clear the space a frame needs, so the toggle stays under the pointer.
    const frame = shape.querySelector(".image-frame");
    const gap = frame ? 18 : 36;
    const labels = board.querySelectorAll(".edge-label, .section-title");
    const undo = palette.parentElement!.querySelector(".undo")!;
    const place = () => {
      const node = (frame ?? shape).getBoundingClientRect();
      const { width, height } = palette.getBoundingClientRect();
      const edge = width / 2 + 6, across = board.clientWidth;
      const center = Math.max(edge, Math.min(across - edge, node.left + node.width / 2));
      const min = 112, max = undo.getBoundingClientRect().top - height - 8;
      const candidates = [
        { x: center, y: node.top - height - gap },
        { x: center, y: node.bottom + gap },
        { x: across / 2, y: min },
        { x: across / 2, y: max },
      ];
      const boxes = Array.from(labels, label => label.getBoundingClientRect());
      let best = candidates[2], least = Infinity;
      for (const spot of candidates) {
        if (spot.y < min || spot.y > max) continue;
        let overlap = 0;
        for (const box of boxes) {
          if (box.right < spot.x - edge || box.left > spot.x + edge) continue;
          overlap += Math.max(0, Math.min(spot.y + height, box.bottom + 8) - Math.max(spot.y, box.top - 8));
        }
        if (overlap < least) {
          best = spot;
          least = overlap;
          if (!overlap) break;
        }
      }
      if (least > 0) {
        const x = across / 2;
        const blockers = boxes.filter(box => box.width && box.right >= x - edge && box.left <= x + edge)
          .sort((a, b) => a.top - b.top);
        let y = min;
        for (const box of blockers) {
          if (y + height <= box.top - 8) break;
          y = Math.max(y, box.bottom + 8);
        }
        if (y <= max) best = { x, y };
      }
      palette.style.left = `${best.x}px`;
      palette.style.top = `${best.y}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(board);
    observer.observe(palette);
    labels.forEach(label => observer.observe(label));
    return () => observer.disconnect();
  });
  return ref;
}
