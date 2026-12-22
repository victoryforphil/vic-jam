import { dimensions, imageId, maxImageBytes, pngSize } from "./image-data.ts";
import { isIcon, shapeAsset } from "./shapes.ts";
import type { BoardNode } from "./model.ts";
import { bounds, type Point } from "./geometry.ts";

// History, recovered drafts and same-profile JSON copies share immutable image bytes.
export function localImage(id: string, blob?: Blob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("vic-jam:images", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("images");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("images", blob ? "readwrite" : "readonly");
      const store = tx.objectStore("images");
      const request = blob ? store.put(blob, id) : store.get(id);
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        const value = blob ?? request.result;
        if (value instanceof Blob) resolve(value);
        else reject(new Error("Image unavailable in this profile."));
      };
      db.close();
    };
  });
}

function checkJpeg(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  const invalid = new Error("Invalid JPEG image.");
  if (bytes.byteLength < 12 || view.getUint16(0) !== 0xffd8) throw invalid;
  for (let i = 2; i + 9 < bytes.byteLength;) {
    if (view.getUint8(i++) !== 0xff) throw invalid;
    const marker = view.getUint8(i++);
    if (marker >= 0xc0 && marker <= 0xc2) return dimensions(view.getUint16(i + 5), view.getUint16(i + 3));
    const length = view.getUint16(i);
    if (length < 2 || marker === 0xda) throw invalid;
    i += length;
  }
  throw invalid;
}

export async function pasteImage(file: File, center: Point, zoom: number): Promise<BoardNode> {
  if (file.size > maxImageBytes) throw new Error("Image exceeds 8 MiB.");
  if (file.type === "image/png") pngSize(await file.arrayBuffer());
  else if (file.type === "image/jpeg") checkJpeg(await file.arrayBuffer());
  else throw new Error("Paste a PNG or JPEG image.");

  const bitmap = await createImageBitmap(file);
  const { width, height } = dimensions(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }
  // Normalize orientation and strip clipboard metadata before storing or sharing.
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob || blob.size > maxImageBytes) throw new Error("Converted PNG exceeds 8 MiB.");
  const assetId = await imageId(await blob.arrayBuffer());
  await localImage(assetId, blob);
  const scale = Math.min(1, innerWidth * 0.6 / (width * zoom), innerHeight * 0.6 / (height * zoom));
  return {
    type: "image", assetId, id: crypto.randomUUID(), label: "Pasted image",
    x: center.x - width * scale / 2, y: center.y - height * scale / 2,
    width: width * scale, height: height * scale,
  };
}

export const corners = ["nw", "ne", "sw", "se"] as const;
export type Corner = typeof corners[number];

export function resized(node: BoardNode, delta: Point, corner: Corner = "se") {
  if (shapeAsset(node)?.resize === "proportional") {
    const size = Math.max(isIcon(shapeAsset(node)) ? 24 : 44, node.width + Math.max(delta.x, delta.y));
    return { width: size, height: size };
  }
  if (node.type === "path") return { width: Math.max(1, node.width + delta.x), height: Math.max(1, node.height + delta.y) };
  if (!node.assetId && node.type !== "drawing") return { width: Math.max(64, node.width + delta.x), height: Math.max(44, node.height + delta.y) };
  const { width, height } = node;
  const box = bounds(node), mat = node.x - box.x;
  const west = corner.endsWith("w"), north = corner.startsWith("n");
  const distance = (west ? -delta.x : delta.x) * box.width + (north ? -delta.y : delta.y) * box.height;
  const minScale = node.type === "drawing" ? 8 / Math.max(width, height) : 48 / Math.min(width, height);
  const scale = Math.max(minScale, 1 + distance / (box.width ** 2 + box.height ** 2));
  return {
    width: width * scale, height: height * scale,
    x: box.x + mat * scale + (west ? box.width * (1 - scale) : 0),
    y: box.y + mat * scale + (north ? box.height * (1 - scale) : 0),
  };
}
