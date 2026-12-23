import type { BoardNode, Side } from "./model.ts";
import { assets, categories } from "./shape-assets.ts";

type Box = [x: number, y: number, width: number, height: number];

export interface ShapeAsset {
  /** Permanent. Boards save this. */
  id: string;
  name: string;
  category: string;
  aliases: string[];
  /** AWS service names, for search only. */
  aws?: string[];
  frame: Box;
  resize: "stretch" | "proportional";
  label: { placement: "below" } | { placement: "inside"; box: Box; align: "center" | "top"; ink: "body" | "canvas" };
  anchors: Record<Side, [number, number]>;
  /** Checked markup from this repository. Never board content. */
  art: string;
}

const box: ShapeAsset = {
  ...assets.find(asset => asset.id === "rectangle")!, id: "box", name: "Box", aliases: ["square"],
  art: '<rect x="4" y="4" width="168" height="96" rx="8" vector-effect="non-scaling-stroke"/>',
};
const libraryAssets = [box, ...assets];
const byId = new Map(libraryAssets.map(asset => [asset.id, asset]));
export const libraryAsset = (id: string) => byId.get(id);

/** Undefined for symbols from a newer library. Draw those as labeled placeholders. */
export function shapeAsset(node: Pick<BoardNode, "type" | "symbol">) {
  return node.type === "symbol" ? byId.get(node.symbol!) : undefined;
}

/** The node fields for a library ID, or for a native tool name. */
export function shapeKind(id: string): Pick<BoardNode, "type" | "symbol"> {
  return id === "box" || id === "ellipse" || id === "diamond"
    ? { type: id, symbol: undefined } : { type: "symbol", symbol: id };
}

export function shapeId(node: Pick<BoardNode, "type" | "symbol">) {
  return node.type === "symbol" ? node.symbol : node.type === "box" || node.type === "ellipse" || node.type === "diamond" ? node.type : undefined;
}

export const isIcon = (asset?: ShapeAsset) => asset?.label.placement === "below";

export function shapeSize(id: string, like?: BoardNode) {
  const asset = byId.get(id);
  if (isIcon(asset)) return { width: 64, height: 64 };
  if (asset?.resize === "proportional") return { width: 96, height: 96 };
  // Keep the size of another stretchable shape.
  if (like && shapeAsset(like)?.resize !== "proportional" && !["link", "image", "section", "code", "table", "note"].includes(like.type)) {
    return { width: like.width, height: like.height };
  }
  return { width: 168, height: 96 };
}

/** One change of artwork. Text, fill, position, connected sides and pins stay. */
export function replacement(node: BoardNode, id: string) {
  const size = shapeAsset({ type: "symbol", symbol: id })?.resize === "proportional" &&
    shapeAsset(node)?.resize === "proportional" && isIcon(byId.get(id)) === isIcon(shapeAsset(node))
    ? { width: node.width, height: node.height } : shapeSize(id, node);
  return {
    kind: shapeKind(id),
    box: { ...size, x: node.x + (node.width - size.width) / 2, y: node.y + (node.height - size.height) / 2 },
  };
}

/** Fractions of the node's box, from its top left. */
export function anchorSpot(node: BoardNode, side: Side) {
  const asset = shapeAsset(node);
  if (!asset) return;
  const [x, y, width, height] = asset.frame, [px, py] = asset.anchors[side];
  return { x: (px - x) / width, y: (py - y) / height };
}

// Artwork that fills its frame with a rectangle has straight sides. Corners up to this radius barely round them.
const straightSided = new Set(libraryAssets.filter(({ art, frame: [x, y, width, height] }) => {
  const rect = art.match(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"(?: rx="([\d.]+)")?/);
  return rect && [x, y, width, height].every((value, i) => Number(rect[i + 1]) === value) && Number(rect[5] ?? 0) <= 16;
}).map(asset => asset.id));

/** Whether a connector can sit anywhere along a side. Other artwork meets connectors only at its own four points. */
export function hasSides(node: Pick<BoardNode, "type" | "symbol">) {
  const asset = shapeAsset(node);
  return !asset || isIcon(asset) || straightSided.has(asset.id);
}

export function labelArea(node: Pick<BoardNode, "type" | "symbol">) {
  const asset = shapeAsset(node);
  if (!asset || asset.label.placement === "below") return;
  const [x, y, width, height] = asset.frame, [bx, by, w, h] = asset.label.box;
  return { x: (bx - x) / width, y: (by - y) / height, width: w / width, height: h / height,
    top: asset.label.align === "top", canvas: asset.label.ink === "canvas" };
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function score(asset: ShapeAsset, word: string) {
  const names = [asset.name, ...asset.aliases, ...asset.aws ?? []].map(plain);
  if (names[0] === word) return 5;
  if (names[0].startsWith(word)) return 4;
  if (names.some(name => name === word)) return 3;
  if (names.some(name => name.split(" ").some(part => part.startsWith(word)))) return 2;
  if (word === "aws" && asset.aws) return 1;
  return plain(asset.category).startsWith(word) || names.some(name => word.length > 2 && name.includes(word)) ? 1 : 0;
}

/** Every word must match a name, synonym or category. Without a query, the library in groups. */
export function searchShapes(query: string): { id: string; name: string; assets: ShapeAsset[] }[] {
  const words = plain(query).split(" ").filter(Boolean);
  if (!words.length) return categories.map(group => ({ ...group, assets: libraryAssets.filter(asset => asset.category === group.id) }));
  const found = libraryAssets.map(asset => {
    const scores = words.map((word): number => score(asset, word));
    const whole = [asset.name, ...asset.aliases, ...asset.aws ?? []].some(name => plain(name) === words.join(" ")) ? 10 : 0;
    return { asset, rank: scores.every(Boolean) ? whole + scores.reduce((a, b) => a + b, 0) : 0 };
  }).filter(({ rank }) => rank).sort((a, b) => b.rank - a.rank);
  return found.length ? [{ id: "results", name: "Results", assets: found.map(({ asset }) => asset) }] : [];
}
