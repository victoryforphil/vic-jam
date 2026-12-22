import { previewText, storedImage, website, type LinkPreview } from "./links.ts";
import { boundedRaster } from "./preview-raster.ts";

const WIKIMEDIA = "upload.wikimedia.org";
const YOUTUBE_IMAGES = "i.ytimg.com";
const VIMEO_IMAGES = "i.vimeocdn.com";

type Provider = { endpoint: string } & (
  | { name: "GitHub"; imageHost?: never }
  | { name: "Wikipedia" | "Vimeo"; imageHost: string }
  | { name: "YouTube"; imageHost: string; videoId: string }
);

// Never request the pasted URL. Build a read-only API path from a public identifier.
export function provider(source: string): Provider | undefined {
  const url = website(source);
  if (!url || url.port) return;
  if (url.hostname === "github.com" && /^\/[\w-]+\/[\w.-]+\/?$/.test(url.pathname)) {
    return { name: "GitHub", endpoint: "https://api.github.com/repos" + url.pathname.replace(/\/$/, "") };
  }
  if (url.hostname === "en.wikipedia.org" && /^\/wiki\/[^/]+$/.test(url.pathname)) {
    const article = url.pathname.slice(6);
    if (!/:|%2f|%5c|%3a/i.test(article)) {
      return { name: "Wikipedia", endpoint: "https://en.wikipedia.org/api/rest_v1/page/summary/" + article,
        imageHost: WIKIMEDIA };
    }
  }
  if (url.hostname === "www.youtube.com" || url.hostname === "youtube.com" || url.hostname === "youtu.be") {
    const watchIds = url.searchParams.getAll("v");
    const id = url.hostname === "youtu.be" ? url.pathname.slice(1) :
      url.pathname === "/watch" && watchIds.length === 1 ? watchIds[0] : "";
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
    const video = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
    return { name: "YouTube", endpoint: `https://www.youtube.com/oembed?url=${video}&format=json`,
      imageHost: YOUTUBE_IMAGES, videoId: id };
  }
  if ((url.hostname === "vimeo.com" || url.hostname === "www.vimeo.com") && !url.searchParams.has("h")) {
    const id = /^\/([1-9][0-9]{0,11})\/?$/.exec(url.pathname)?.[1];
    if (!id) return;
    const video = encodeURIComponent(`https://vimeo.com/${id}`);
    return { name: "Vimeo", endpoint: `https://vimeo.com/api/oembed.json?url=${video}&width=480`,
      imageHost: VIMEO_IMAGES };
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

function imageEndpoint(api: Provider, source: unknown) {
  if (!api.imageHost || typeof source !== "string") return;
  const url = website(source);
  if (!url || url.origin !== `https://${api.imageHost}`) return;
  switch (api.name) {
    case "Wikipedia":
      if (!url.pathname.startsWith("/wikipedia/") || url.search) return;
      break;
    case "YouTube":
      if (url.pathname !== `/vi/${api.videoId}/hqdefault.jpg`) return;
      break;
    case "Vimeo":
      if (!/^\/video\/[0-9][a-z0-9_-]{0,149}(?:\.jpg)?$/.test(url.pathname)) return;
      break;
  }
  // Vimeo can include a region query. Only the validated asset path is needed.
  return url.origin + url.pathname;
}

async function thumbnail(endpoint: string, signal: AbortSignal) {
  const blob = await read(endpoint, signal, 256 * 1024, ["image/jpeg", "image/png"]);
  if (!boundedRaster(new DataView(await blob.arrayBuffer()), blob.type) || signal.aborted) return;
  const bitmap = await createImageBitmap(blob);
  try {
    if (signal.aborted) return;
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
  let title: string | undefined;
  let description: string | undefined;
  let image: string | undefined;
  switch (api.name) {
    case "GitHub":
      title = previewText(data?.full_name, 160);
      description = previewText(data?.description, 320);
      break;
    case "Wikipedia":
      title = previewText(data?.title, 160);
      description = previewText(data?.extract, 320);
      image = imageEndpoint(api, data?.thumbnail?.source);
      break;
    default:
      // A truncated private oEmbed response can still contain a thumbnail URL.
      title = previewText(data?.title, 160);
      if (data?.type !== "video" || !title) return;
      const author = previewText(data?.author_name, 150);
      description = author && `By ${author}`;
      image = imageEndpoint(api, data?.thumbnail_url);
  }
  // A blocked, missing or invalid image must not throw away usable metadata.
  const raster = image && await thumbnail(image, signal).catch(() => undefined);
  if (title || description || raster) return { title, description, image: raster };
}
