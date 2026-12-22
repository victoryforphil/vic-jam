import type { BoardNode } from "./model.ts";

type Frame = Pick<BoardNode, "x" | "y" | "width" | "height">;

// The standalone SVG includes gutters and outlying labels. Use the authored frame for the preview and file.
export function sectionPicture(svg: string, frame: Frame, padding: number, transparent: boolean) {
  if (!Number.isFinite(padding) || padding < 0) throw new Error("Padding must be non-negative.");
  const x = frame.x - padding, y = frame.y - padding;
  const width = frame.width + 2 * padding, height = frame.height + 2 * padding;
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  if (root.localName !== "svg") throw new Error("Could not render this section. Check its images.");
  root.setAttribute("viewBox", `${x} ${y} ${width} ${height}`);
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  if (!transparent) {
    const background = root.ownerDocument.createElementNS(root.namespaceURI, "rect");
    for (const [key, value] of Object.entries({ x, y, width, height, fill: "white" })) {
      background.setAttribute(key, String(value));
    }
    root.prepend(background);
  }
  return { svg: root.outerHTML, width, height };
}

// Bound the RGBA backing store to 64 MiB before allocating it.
export function fitsPng(width: number, height: number) {
  return width > 0 && height > 0 && width <= 16_384 && height <= 16_384 && width * height <= 16_777_216;
}

export async function rasterizePng(url: string, width: number, height: number): Promise<Blob> {
  if (!fitsPng(width, height)) throw new Error("Section too large for PNG. Choose a smaller scale or save as SVG.");
  // WebKit can apply preview layout rounding to strokes if we draw the displayed element.
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  try {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("PNG rendering is unavailable. Try saving as SVG.");
    ctx.drawImage(image, 0, 0, width, height);
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("Could not encode PNG. Try a smaller section.");
    return png;
  } finally {
    canvas.width = 0;
  }
}

export async function copyPng(png: Promise<Blob>) {
  try {
    // WebKit checks user activation before encoding finishes.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
  } catch {
    await png;
    throw new Error("Could not copy the image. Choose Save as PNG instead.");
  }
}
