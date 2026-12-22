import type { BoardNode } from "./model.ts";
import { pathData, pathPoints } from "./paths.ts";
import { isIcon, labelArea, shapeAsset } from "./shapes.ts";
import { detailInk, readableInk } from "./theme.ts";

export const drawingTypes = ["path", "box", "ellipse", "diamond", "symbol"] as const;
export const maxDrawingParts = 64;
export const maxDrawingPoints = 12000;
export const maxDrawingName = 80;
export const drawingKey = (id: string) => `drawing:${id}`;

export type DrawingPart = Pick<BoardNode, "x" | "y" | "width" | "height" | "label" | "path" | "stroke" | "fill" | "symbol"> & {
  type: typeof drawingTypes[number];
};
export interface CustomDrawing {
  id: string;
  name: string;
  width: number;
  height: number;
  parts: DrawingPart[];
  svg: string;
}

type DrawingGeometry = Pick<CustomDrawing, "width" | "height" | "parts">;

export function drawableType(type: BoardNode["type"]): type is DrawingPart["type"] {
  return drawingTypes.some(kind => kind === type);
}

export function drawingSources(nodes: BoardNode[], selection: ReadonlySet<string>) {
  const members = nodes.filter(node => selection.has(node.id));
  if (members.length !== selection.size || !members.length) return [];
  if (members.length === 1) return members[0].type === "path" ? members : [];
  const { groupId } = members[0];
  return groupId && members.every(node => node.groupId === groupId && drawableType(node.type) &&
    (node.type !== "symbol" || shapeAsset(node))) ? members : [];
}

const hex = (color?: string) => /^#[0-9a-f]{6}$/i.test(color ?? "") ? color : undefined;

export function captureDrawing(sources: BoardNode[], name: string): CustomDrawing {
  if (!sources.length || sources.length > maxDrawingParts ||
      sources.reduce((total, node) => total + (node.path?.points.length ?? 0), 0) > maxDrawingPoints) {
    throw new Error("This drawing has too many parts or Pen points to save as one shape.");
  }
  const padding = 4;
  const x = Math.min(...sources.map(node => node.x)) - padding;
  const y = Math.min(...sources.map(node => node.y)) - padding;
  const width = Math.max(...sources.map(node => node.x + node.width)) - x + padding;
  const height = Math.max(...sources.map(node => node.y + node.height + (isIcon(shapeAsset(node)) && node.label ? 22 : 0))) - y + padding;
  const parts = sources.map(({ type, x: left, y: top, width, height, label, path, stroke, fill, symbol }): DrawingPart => {
    if (!drawableType(type)) throw new Error("Only Pen paths and vector shapes can be saved as drawings.");
    return { type, x: left - x, y: top - y, width, height, label, path, stroke, fill: hex(fill), symbol };
  });
  const geometry = { width, height, parts };
  return { id: crypto.randomUUID(), name, ...geometry, svg: drawingSvg(geometry) };
}

function xmlText(value: string) {
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, "�")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// Only numeric geometry, hex colors, escaped text and the app's bundled artwork enter this renderer.
// The stored SVG is compared with its output at the board boundary, never treated as source markup.
export function drawingMarkup({ parts }: DrawingGeometry, redact: (text: string) => string = text => text) {
  return parts.map(part => {
    const { x, y, width: w, height: h } = part;
    const fill = hex(part.fill) ?? "#ffffff", wire = "#64748b";
    const paint = `fill="${fill}" stroke="${wire}" stroke-width="2"`;
    const asset = shapeAsset(part);
    let art: string;
    if (part.path) art = `<path d="${pathData(pathPoints(part), part.path.closed)}" fill="${part.path.closed && hex(part.fill) || "none"}" stroke="${hex(part.stroke) ?? wire}" stroke-width="2.5"/>`;
    else if (asset) art = `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${asset.frame.join(" ")}" preserveAspectRatio="none" overflow="visible" ${paint} color="${detailInk(fill)}">${asset.art}</svg>`;
    else if (part.type === "ellipse") art = `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" ${paint}/>`;
    else if (part.type === "diamond") art = `<path d="M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z" ${paint}/>`;
    else art = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" ${paint}/>`;
    if (!part.label || part.type === "path") return art;
    const area = labelArea(part), icon = isIcon(asset);
    const cx = x + (area ? area.x + area.width / 2 : 0.5) * w;
    const cy = y + (icon ? h + 11 : area ? (area.y + area.height / 2) * h : h / 2);
    const ink = readableInk(icon || area?.canvas ? undefined : fill);
    return `${art}<text x="${cx}" y="${cy}" fill="${ink}" font-family="sans-serif" font-size="16" text-anchor="middle" dominant-baseline="central">${xmlText(redact(part.label))}</text>`;
  }).join("");
}

export function drawingSvg(drawing: DrawingGeometry) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${drawing.width} ${drawing.height}" stroke-linecap="round" stroke-linejoin="round">${drawingMarkup(drawing)}</svg>`;
}
