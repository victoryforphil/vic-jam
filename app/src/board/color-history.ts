export const colorHistoryKey = "vic-jam:recent-colors";
const limit = 4;

function uniqueColors(colors: readonly unknown[]) {
  return [...new Set(colors.flatMap(color => typeof color === "string" && /^#[\da-f]{6}$/i.test(color)
    ? [color.toLowerCase()] : []))];
}

export function readRecentColors() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(colorHistoryKey) ?? "[]");
    if (Array.isArray(saved)) return uniqueColors(saved).slice(0, limit);
  } catch {
    // History is optional if storage is unavailable or malformed.
  }
  return [];
}

export function promoteColor(recent: readonly string[], color: string) {
  return uniqueColors([color, ...recent]).slice(0, limit);
}

export function orderedSwatches(recent: readonly string[], base: readonly string[]) {
  return uniqueColors([...recent, ...base]);
}
