export const maxBytes = 1024 * 1024;
export const safeBoardId = /^[A-Za-z0-9_-]{1,128}$/;

export async function payload(request: Request | Response, limit: number) {
  if (!request.body || Number(request.headers.get("Content-Length")) > limit) return null;
  const reader = request.body.getReader();
  let bytes = 0;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Blob(chunks).arrayBuffer();
}
