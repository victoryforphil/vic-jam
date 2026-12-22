import type { BoardNode } from "./model.ts";

type Frame = Pick<BoardNode, "x" | "y" | "width" | "height">;

type PngOptions = { padding?: number; transparent?: boolean };

export async function rasterizePng(svg: string, frame: Frame, { padding = 0, transparent = false }: PngOptions = {}): Promise<Blob> {
  if (!Number.isFinite(padding) || padding < 0) throw new Error("PNG padding must be non-negative.");
  const logicalWidth = frame.width + 2 * padding;
  const logicalHeight = frame.height + 2 * padding;
  const width = Math.ceil(logicalWidth);
  const height = Math.ceil(logicalHeight);
  // Bound the RGBA backing store to 64 MiB before allocating it.
  if (!(width > 0 && height > 0) || width > 16_384 || height > 16_384 || width * height > 16_777_216) {
    throw new Error("Section too large for PNG. Choose a smaller section or save as SVG.");
  }

  // The standalone SVG includes gutters and outlying labels. Clip to the authored frame instead.
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  root.setAttribute("viewBox", `${frame.x - padding} ${frame.y - padding} ${logicalWidth} ${logicalHeight}`);
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  root.setAttribute("preserveAspectRatio", "none");
  const url = URL.createObjectURL(new Blob([root.outerHTML], { type: "image/svg+xml" }));
  const canvas = document.createElement("canvas");
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("Could not render this section. Check its images.");
    });
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("PNG rendering is unavailable. Try saving as SVG.");
    // Keep dark SVG strokes legible when pasted into a dark document.
    if (!transparent) {
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(image, 0, 0, width, height);
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("Could not encode PNG. Try a smaller section.");
    return png;
  } finally {
    canvas.width = 0;
    URL.revokeObjectURL(url);
  }
}

export const copyFallback = "Could not copy the image. Choose Save as PNG from the section menu instead.";

export async function copyPng(png: Promise<Blob>) {
  try {
    // Start the write inside the menu click. WebKit checks user activation before rendering finishes.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
  } catch {
    // Keep a missing-asset or rendering error instead of reporting a permission issue.
    await png;
    throw new Error(copyFallback);
  }
}
