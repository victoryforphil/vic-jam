export interface LinkPreview {
  title?: string;
  description?: string;
  image?: string;
}

export function linkCardHeight(preview?: LinkPreview) {
  return 68 + (preview?.image ? 120 : 0) + (preview?.title ? 18 : 0) + (preview?.description ? 36 : 0);
}

export function website(text: string): URL | undefined {
  const source = text.trim();
  if (!/^https?:\/\/[^/\\?#]/i.test(source) || /[\s\\\p{Cc}\p{Cf}]/u.test(source)) return;
  if (!URL.canParse(source)) return;
  const url = new URL(source);
  if (!url.username && !url.password) return url;
}

/** Text for outputs that never carry destinations, such as pictures. */
export const hideUrls = (text: string) => text.replace(/(?:[a-z][\w+.-]*:\/\/|www\.)[^\s<>]+/gi, "[link]");

export function previewText(value: unknown, limit: number) {
  if (typeof value !== "string") return;
  const clean = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  return clean.slice(0, limit) || undefined;
}

// Only the local rasterizer's JPEG format can enter the document, never a remote src.
export function storedImage(value: unknown): value is string {
  return typeof value === "string" && value.length <= 65536 &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value);
}
