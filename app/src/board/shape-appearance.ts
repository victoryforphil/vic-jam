import type { BoardNode, Edit } from "./model.ts";
import { labelArea } from "./shapes.ts";
import { readableInk } from "./theme.ts";

export const backgrounds = ["none", "solid", "hatch"] as const;
export const frames = ["none", "solid", "dashed", "dotted"] as const;
export const maxFrameWidth = 16;
export const hexColor = /^#[0-9a-f]{6}$/i;

export interface ShapeAppearance {
  opacity?: number;
  background?: typeof backgrounds[number];
  backgroundColor?: string;
  backgroundAlpha?: number;
  frame?: typeof frames[number];
  frameColor?: string;
  frameWidth?: number;
}

type Shape = Pick<BoardNode, "type" | "symbol" | "path" | "fill" | "stroke" | "appearance">;
export type AppearanceKey = keyof ShapeAppearance;

export function canStyle(node: Shape, key: AppearanceKey): boolean {
  switch (node.type) {
    case "text": case "box": case "ellipse": case "diamond": return true;
    case "path": return node.path?.closed === true || !key.startsWith("background");
    case "symbol": return key === "opacity" || labelArea(node)?.canvas === false;
    case "drawing": return key === "opacity";
    default: return false;
  }
}

export function appearanceFor(node: Shape, wire?: string) {
  const a = node.appearance;
  const fill = hexColor.test(node.fill ?? "") ? node.fill : undefined;
  return {
    opacity: a?.opacity ?? 100,
    background: a?.background ?? (node.type === "text" || node.type === "path" && !fill ? "none" : "solid"),
    backgroundColor: a?.backgroundColor ?? fill ?? "#ffffff",
    backgroundAlpha: a?.backgroundAlpha ?? 100,
    frame: a?.frame ?? (node.type === "text" ? "none" : "solid"),
    frameColor: a?.frameColor ?? node.stroke ?? wire,
    frameWidth: a?.frameWidth ?? (node.type === "path" ? 2.5 : 2),
  } as const;
}

// Rebase field-by-field on the committed nodes. Never apply an effective value back to the board
// just because it was displayed (especially the theme-dependent default outline color).
//
// With `reveal`, choosing a color for a hidden background or outline turns it on for that node
// only, so the pick is visible. Nodes that already show paint keep their style untouched.
export function appearanceEdits(nodes: readonly BoardNode[], changes: ShapeAppearance, reveal = false): Edit[] {
  const edits: Edit[] = [];
  for (const node of nodes) {
    const before = appearanceFor(node);
    const wanted: ShapeAppearance = { ...changes };
    if (reveal) {
      if (changes.backgroundColor && changes.background === undefined && before.background === "none") wanted.background = "solid";
      if (changes.frameColor && changes.frame === undefined && before.frame === "none") wanted.frame = "solid";
    }
    const updates = (Object.keys(wanted) as AppearanceKey[]).filter(key => {
      const value = wanted[key];
      const current = before[key];
      return value !== undefined && canStyle(node, key) &&
        (typeof value === "string" && typeof current === "string" ? value.toLowerCase() !== current.toLowerCase() : value !== current);
    });
    if (updates.length) edits.push({ type: "updateNode", id: node.id,
      patch: { appearance: { ...node.appearance, ...Object.fromEntries(updates.map(key => [key, wanted[key]])) } } });
  }
  return edits;
}

// A quiet slate tint reads on both papers: the same authored color and alpha, never rewritten by the theme.
export const subtleShade = { backgroundColor: "#8a96a8", backgroundAlpha: 18 } as const;

/** Shade a box, or take the shade off. Taking it off keeps the color and alpha for the next time. */
export function shadeChanges(node: Shape): ShapeAppearance {
  if (appearanceFor(node).background !== "none") return { background: "none" };
  return { background: "solid", ...(node.appearance?.backgroundColor === undefined && subtleShade) };
}

export function previewAppearance(node: BoardNode, changes: ShapeAppearance, reveal = false) {
  const [edit] = appearanceEdits([node], changes, reveal);
  return edit?.type === "updateNode" ? { ...node, ...edit.patch } : node;
}

export function shapePaint(node: Shape, patternId: string, wire: string) {
  const a = appearanceFor(node, wire);
  const hasFill = !(node.type === "path" && !node.path?.closed) && a.background !== "none";
  const hatch = hasFill && a.background === "hatch";
  const weight = a.frameWidth;
  return {
    fill: !hasFill ? "none" : hatch ? `url(#${patternId})` : a.backgroundColor,
    fillOpacity: hasFill && a.backgroundAlpha !== 100 ? a.backgroundAlpha / 100 : undefined,
    stroke: a.frame === "none" ? "none" : a.frameColor!,
    strokeWidth: weight,
    strokeDasharray: a.frame === "dashed" ? `${3 * weight} ${2 * weight}` : a.frame === "dotted" ? `0 ${2.5 * weight}` : undefined,
    color: a.backgroundColor,
    hatch,
  };
}

export const hatchPath = "M-2 2L2 -2 M0 8L8 0 M6 10L10 6";

export function paintMarkup(paint: ReturnType<typeof shapePaint>, patternId: string) {
  const { fill, fillOpacity, stroke, strokeWidth, strokeDasharray, color, hatch } = paint;
  return {
    attrs: `fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"` +
      (fillOpacity === undefined ? "" : ` fill-opacity="${fillOpacity}"`) +
      (strokeDasharray ? ` stroke-dasharray="${strokeDasharray}"` : ""),
    defs: hatch ? `<defs><pattern id="${patternId}" patternUnits="userSpaceOnUse" width="8" height="8"><path d="${hatchPath}" fill="none" stroke="${color}" stroke-width="2"/></pattern></defs>` : "",
  };
}

// Judge ink against the visible paint, not the stored swatch under a transparent background.
export function appearanceInk(node: Shape, paper: string) {
  const a = appearanceFor(node);
  if (a.background !== "solid" || !a.backgroundAlpha) return readableInk(paper);
  const fraction = a.backgroundAlpha / 100;
  const fill = "#" + [1, 3, 5].map(offset => {
    const channel = (hex: string) => parseInt(hex.slice(offset, offset + 2), 16);
    return Math.round(channel(a.backgroundColor) * fraction + channel(paper) * (1 - fraction)).toString(16).padStart(2, "0");
  }).join("");
  return readableInk(fill);
}

export function frameOutset(node: Shape) {
  if (!canStyle(node, "frame") || !node.appearance) return 0;
  const a = appearanceFor(node);
  return a.frame === "none" || a.opacity === 0 ? 0 : a.frameWidth / 2;
}
