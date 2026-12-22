import { previewText, storedImage, website, type LinkPreview } from "./links.ts";

// Never request the pasted URL. Build a read-only API path from a public identifier.
export function provider(source: string) {
  const url = website(source);
  if (!url || url.port) return;
  if (url.hostname === "github.com" && /^\/[\w-]+\/[\w.-]+\/?$/.test(url.pathname)) {
    return { name: "GitHub", endpoint: "https://api.github.com/repos" + url.pathname.replace(/\/$/, "") };
  }
  if (url.hostname === "en.wikipedia.org" && /^\/wiki\/[^/]+$/.test(url.pathname)) {
    const article = url.pathname.slice(6);
    if (!/:|%2f|%5c|%3a/i.test(article)) {
      return { name: "Wikipedia", endpoint: "https://en.wikipedia.org/api/rest_v1/page/summary/" + article };
    }
  }
}

async function read(url: string, signal: AbortSignal, limit: number, types: string[]) {
  const response = await fetch(url, {
    signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
  });
  const type = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
  if (!response.ok || !response.body || !types.includes(type) || Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw new Error("Preview unavailable");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks, { type });
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error("Preview too large");
    }
    chunks.push(value);
  }
}

async function thumbnail(source: unknown, signal: AbortSignal) {
  if (typeof source !== "string") return;
  const url = website(source);
  if (url?.origin !== "https://upload.wikimedia.org" || !url.pathname.startsWith("/wikipedia/") || url.search) return;
  const blob = await read(url.href, signal, 256 * 1024, ["image/jpeg", "image/png"]);
  const bytes = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  if (!(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) &&
      !(bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71)) return;
  const bitmap = await createImageBitmap(blob);
  try {
    if (bitmap.width < 140 || bitmap.height < 60) return;
    const canvas = document.createElement("canvas");
    canvas.width = 420;
    canvas.height = 180;
    const scale = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height);
    const width = bitmap.width * scale, height = bitmap.height * scale;
    canvas.getContext("2d")!.drawImage(bitmap, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    const image = canvas.toDataURL("image/jpeg", 0.8);
    if (storedImage(image)) return image;
  } finally {
    bitmap.close();
  }
}

export async function loadPreview(source: string, signal: AbortSignal): Promise<LinkPreview | undefined> {
  const api = provider(source);
  if (!api) return;
  const body = await read(api.endpoint, signal, 64 * 1024, ["application/json"]);
  const data = JSON.parse(await body.text());
  const title = previewText(data?.title ?? data?.full_name, 160);
  const description = previewText(data?.extract ?? data?.description, 320);
  const image = api.name === "Wikipedia"
    ? await thumbnail(data?.thumbnail?.source, signal).catch(() => undefined) : undefined;
  if (title || description || image) return { title, description, image };
}
