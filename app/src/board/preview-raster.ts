// Check encoded dimensions before handing the response to a raster decoder.
export function boundedRaster(bytes: DataView, type: string): boolean {
  const fits = (width: number, height: number) =>
    width >= 140 && height >= 60 && width <= 4096 && height <= 4096 && width * height <= 4 * 1024 * 1024;
  if (type === "image/png") {
    return bytes.byteLength >= 33 && bytes.getUint32(0) === 0x89504e47 && bytes.getUint32(4) === 0x0d0a1a0a &&
      bytes.getUint32(8) === 13 && bytes.getUint32(12) === 0x49484452 && fits(bytes.getUint32(16), bytes.getUint32(20));
  }
  if (type !== "image/jpeg" || bytes.byteLength < 4 || bytes.getUint16(0) !== 0xffd8) return false;
  let offset = 2;
  while (offset + 3 < bytes.byteLength && bytes.getUint8(offset++) === 0xff) {
    while (offset < bytes.byteLength && bytes.getUint8(offset) === 0xff) offset++;
    if (offset + 2 >= bytes.byteLength) break;
    const marker = bytes.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9) break;
    const size = bytes.getUint16(offset);
    if (size < 2 || offset + size > bytes.byteLength) break;
    // Baseline, extended sequential and progressive JPEG frame headers.
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return size >= 8 && fits(bytes.getUint16(offset + 5), bytes.getUint16(offset + 3));
    }
    offset += size;
  }
  return false;
}
