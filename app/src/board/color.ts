export interface HSV { hue: number; saturation: number; value: number }

export function fromHex(hex: string): HSV {
  const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
  const value = Math.max(r, g, b);
  const delta = value - Math.min(r, g, b);
  if (!delta) return { hue: 0, saturation: 0, value };
  const sector = value === r ? (g - b) / delta
    : value === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { hue: (sector * 60 + 360) % 360, saturation: delta / value, value };
}

export function toHex({ hue, saturation, value }: HSV) {
  const channels = [5, 3, 1].map(offset => {
    const k = (offset + hue / 60) % 6;
    const channel = value * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1)));
    return Math.round(255 * channel).toString(16).padStart(2, "0");
  });
  return "#" + channels.join("");
}
