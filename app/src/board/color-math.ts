// Pure color helpers for the inline picker. Accepts what people type: 3 or 6 hex digits, with or without "#".

export interface Hsv { hue: number; saturation: number; brightness: number }

export function parseHex(text: string): string | undefined {
  const digits = text.trim().replace(/^#/, "");
  if (/^[a-f0-9]{3}$/i.test(digits)) return "#" + [...digits].map(digit => digit + digit).join("").toLowerCase();
  return /^[a-f0-9]{6}$/i.test(digits) ? "#" + digits.toLowerCase() : undefined;
}

export function hexToHsv(hex: string): Hsv {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  const r = channel(1), g = channel(3), b = channel(5);
  const brightness = Math.max(r, g, b);
  const delta = brightness - Math.min(r, g, b);
  if (!delta) return { hue: 0, saturation: 0, brightness };
  const sector = brightness === r ? (g - b) / delta : brightness === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { hue: (sector * 60 + 360) % 360, saturation: delta / brightness, brightness };
}

export function hsvToHex({ hue, saturation, brightness }: Hsv): string {
  return "#" + [5, 3, 1].map(offset => {
    const k = (offset + hue / 60) % 6;
    const channel = brightness * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1)));
    return Math.round(255 * channel).toString(16).padStart(2, "0");
  }).join("");
}
