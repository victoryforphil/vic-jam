import { rasterizePng, sectionPicture } from "./png-export.ts";
import type { Board } from "./model.ts";
import { exportSvg } from "./svg-export.ts";

/** Longest side of a preview, in pixels. Sharp on a card about 320 pixels wide on a high-density screen. */
export const thumbnailSide = 640;
const maxImages = 6;
const maxImageBytes = 1_500_000;

export function isEmptyBoard(board: Board) {
  return !board.nodes.length && !board.edges.length;
}

// Renders the board itself with the same exporters people use for SVG and PNG, onto a fixed paper surface.
// The export's inks are light-theme colors, so previews sit on white in both themes instead of changing the drawing.
// Returns undefined for an empty board. Images are drawn only if they are small and few; the rest are placeholders.
export async function renderThumbnail(board: Board, loadImage: (asset: string) => Promise<Blob>): Promise<Blob | undefined> {
  if (isEmptyBoard(board)) return undefined;
  let loaded = 0;
  const svg = await exportSvg(board, undefined, {
    placeholderImages: true,
    async loadImage(asset) {
      if (++loaded > maxImages) throw new Error("Preview shows a few images only.");
      const blob = await loadImage(asset);
      if (blob.size > maxImageBytes) throw new Error("Image too large for a preview.");
      return blob;
    },
  });
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  const [x, y, width, height] = (root.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) throw new Error("Could not size the preview.");
  const picture = sectionPicture(svg, { x, y, width, height }, 0, false);
  const scale = thumbnailSide / Math.max(picture.width, picture.height);
  const url = URL.createObjectURL(new Blob([picture.svg], { type: "image/svg+xml" }));
  try {
    return await rasterizePng(url, Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale)));
  } finally {
    URL.revokeObjectURL(url);
  }
}
