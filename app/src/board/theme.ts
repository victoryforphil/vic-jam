export type ResolvedAppearance = "light" | "dark";
export type Appearance = "system" | ResolvedAppearance;

export function resolveAppearance(choice: Appearance, prefersDark: boolean): ResolvedAppearance {
  return choice === "system" ? (prefersDark ? "dark" : "light") : choice;
}

function linear(channel: number) {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

// Choose whichever ink has higher WCAG contrast against the authored sRGB fill.
export function readableInk(fill?: string): string {
  if (!fill || !/^#[0-9a-f]{6}$/i.test(fill)) return "#000";
  const rgb = parseInt(fill.slice(1), 16);
  const luminance = 0.2126 * linear(rgb >> 16) + 0.7152 * linear((rgb >> 8) & 255) + 0.0722 * linear(rgb & 255);
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? "#000" : "#fff";
}

/** Lines drawn on top of a filled symbol body. */
export function detailInk(fill = "#ffffff") {
  return readableInk(fill) === "#fff" ? "#ffffff" : "#414e5b";
}
