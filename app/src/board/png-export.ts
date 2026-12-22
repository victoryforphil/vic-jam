// Use the standalone SVG's intrinsic dimensions, never the viewport or device pixel ratio.
export async function rasterizePng(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  const canvas = document.createElement("canvas");
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("Could not render this section. Check its images.");
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    // Bound the RGBA backing store to 64 MiB before allocating it.
    if (!width || !height || width > 16_384 || height > 16_384 || width * height > 16_777_216) {
      throw new Error("Section too large for PNG. Choose a smaller section or save as SVG.");
    }
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("PNG rendering is unavailable. Try saving as SVG.");
    // Keep dark SVG strokes legible when pasted into a dark document.
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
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
