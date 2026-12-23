import type { BoardEdge } from "./model.ts";

/** Saved style fields for straight and bent connectors. Yarn keeps its own look and only takes a color. */
export const lineStyleFields = ["lineWidth", "lineStyle", "startMarker", "endMarker"] as const;
export const lineStyles = ["solid", "dashed", "dotted"] as const;
export const lineMarkers = ["none", "arrow"] as const;
export type LineStyleName = typeof lineStyles[number];
export type LineMarker = typeof lineMarkers[number];

export const defaultLineWidth = 2;
export const minLineWidth = 1;
export const maxLineWidth = 16;
export const lineWidths = [1, 2, 3, 4, 6, 8, 12];
/** A line's own swatches. Absent means the theme's wire color, which reads in both appearances. */
export const lineColors = ["#a82f36", "#b9853f", "#4f7d5b", "#3d6896", "#715a8e", "#3c3e42", "#d9d1bf"];
export const lineColorNames = ["Red", "Gold", "Green", "Blue", "Purple", "Charcoal", "Paper"];

type Styled = Pick<BoardEdge, "route" | "color" | "lineWidth" | "lineStyle" | "startMarker" | "endMarker">;

/** Every field with its default filled in. */
export function resolveLine(edge: Styled) {
  return {
    color: edge.color,
    width: edge.lineWidth ?? defaultLineWidth,
    dash: edge.lineStyle ?? "solid" as LineStyleName,
    start: edge.startMarker ?? "none" as LineMarker,
    end: edge.endMarker ?? "arrow" as LineMarker,
  };
}

/** An ordinary connector with anything saved. Unstyled lines draw and export exactly as before. */
export function isStyled(edge: Styled) {
  return edge.route !== "yarn" && (edge.color !== undefined || lineStyleFields.some(key => edge[key] !== undefined));
}

/** Saved fields drop their defaults, so absence always means the original look. */
export function normalizeLine<T extends Partial<Pick<BoardEdge, typeof lineStyleFields[number]>>>(fields: T): T {
  const next = { ...fields };
  if (next.lineWidth === defaultLineWidth) next.lineWidth = undefined;
  if (next.lineStyle === "solid") next.lineStyle = undefined;
  if (next.startMarker === "none") next.startMarker = undefined;
  if (next.endMarker === "arrow") next.endMarker = undefined;
  return next;
}

/** Dashes and dots scale with the stroke so a thick line stays legible. Dots need round caps. */
export function dashArray(dash: LineStyleName, width: number): string | undefined {
  if (dash === "dashed") return `${round(width * 3 + 3)} ${round(width * 2 + 2)}`;
  if (dash === "dotted") return `0 ${round(width * 2 + 1)}`;
  return undefined;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Arrowheads grow with the line, but stay between a hair smaller and 3.5 times the 2-unit default. */
const headScale = (width: number) => Math.min(3.5, Math.max(0.8, width / 2));

export const arrowTip = 8;

/**
 * One marker drawn at either end. `auto-start-reverse` points a start marker outward, so a single
 * definition serves both. The selection ring pulls the head back from the end handle.
 */
export function arrowMarker(color: string, width: number, ring = 0) {
  const scale = headScale(width);
  return {
    color,
    id: `arrow-${color.replace(/[^a-z0-9]/gi, "")}-${String(width).replace(".", "_")}${ring ? "-ring" : ""}`,
    refX: round(arrowTip * scale + ring),
    refY: round(5 * scale),
    size: round(10 * scale),
    transform: `scale(${round(scale)})`,
    d: "M1 1 L8 5 L1 9",
    strokeWidth: round(width / scale),
  };
}

export type ArrowMarker = ReturnType<typeof arrowMarker>;

/** The same marker as SVG text, for the file exports. `color` is always a checked hex or the fixed wire color. */
export function arrowMarkerSvg(color: string, width: number) {
  const marker = arrowMarker(color, width);
  return `<marker id="${marker.id}" refX="${marker.refX}" refY="${marker.refY}" markerWidth="${marker.size}" markerHeight="${marker.size}" ` +
    `orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="${marker.d}" transform="${marker.transform}" ` +
    `stroke="${color}" fill="none" stroke-width="${marker.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/></marker>`;
}

/** Presentation attributes for an exported line. Unstyled lines keep the original attributes. */
export function lineAttributes(edge: Styled, wire: string) {
  const { color, width, dash, start, end } = resolveLine(edge);
  const stroke = color ?? wire;
  const array = dashArray(dash, width);
  const markers = [start, end].map(marker => marker === "arrow");
  const id = (arrowMarker(stroke, width)).id;
  return {
    attributes: ` stroke="${stroke}" stroke-width="${width}"` +
      (array ? ` stroke-dasharray="${array}"` : "") + (dash === "dotted" ? ' stroke-linecap="round"' : "") +
      (markers[0] ? ` marker-start="url(#${id})"` : "") + (markers[1] ? ` marker-end="url(#${id})"` : ""),
    marker: markers.some(Boolean) ? arrowMarkerSvg(stroke, width) : undefined,
    id,
  };
}
