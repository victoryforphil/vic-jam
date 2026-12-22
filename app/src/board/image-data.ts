export const maxImageBytes = 8 * 1024 * 1024;

export function dimensions(width: number, height: number) {
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16_777_216) {
    throw new Error("Image exceeds 8192 pixels per side or 16 megapixels.");
  }
  return { width, height };
}

// Validate the container before handing clipboard bytes to a decoder or storing a remote upload.
export function pngSize(bytes: ArrayBuffer) {
  if (bytes.byteLength > maxImageBytes) throw new Error("Image exceeds 8 MiB.");
  const view = new DataView(bytes);
  const invalid = new Error("Invalid PNG image.");
  if (bytes.byteLength < 57 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) throw invalid;
  const size = dimensions(view.getUint32(16), view.getUint32(20));
  let data = false;
  for (let offset = 33; offset + 12 <= bytes.byteLength;) {
    const length = view.getUint32(offset);
    const kind = view.getUint32(offset + 4);
    offset += length + 12;
    if (kind === 0x49484452 || kind === 0x6163544c) throw invalid; // Second header or animation
    if (kind === 0x49444154 && length) data = true; // IDAT
    if (kind === 0x49454e44) {
      if (length || !data || offset !== bytes.byteLength) throw invalid;
      return size;
    }
  }
  throw invalid;
}

export async function imageId(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}
