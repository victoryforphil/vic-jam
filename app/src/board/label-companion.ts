import type { Board, BoardNode, Edit } from "./model.ts";
import { maxTextLength } from "./model.ts";
import { appearanceEdits, appearanceInk, canStyle, type ShapeAppearance } from "./shape-appearance.ts";
import { isIcon, labelArea, shapeAsset } from "./shapes.ts";
import { readableInk } from "./theme.ts";
import { resizeEdits } from "./sections.ts";
import { textInset, textMinHeight } from "./text-box.ts";

/**
 * A movable shape label is an ordinary text node in the shape's group, tagged with `labelFor`. Everything here
 * is geometry and edit construction. Measuring text needs the DOM, so callers pass the measurement in.
 */
export type Rect = { x: number; y: number; width: number; height: number };
/** The height a label needs at its current width, measured as a text box. */
export type Measure = (label: BoardNode) => number;

/** The label of an icon hangs below it and is never wider than this. */
const iconLabelWidth = 182;
const minimumLabelWidth = 24;
const diamondInset = 0.28;

export function canHostLabel(node: BoardNode) {
  if (node.type === "box" || node.type === "diamond" || node.type === "ellipse") return true;
  return node.type === "symbol" && !!shapeAsset(node);
}

export const companionOf = (nodes: readonly BoardNode[], host: string) => nodes.find(node => node.labelFor === host);
export const hostOf = (nodes: readonly BoardNode[], label: BoardNode) =>
  label.labelFor ? nodes.find(node => node.id === label.labelFor) : undefined;

/** A shape's label text, wherever it lives. Search, names and exports read it through here. */
export function visibleLabel(nodes: readonly BoardNode[], node: BoardNode) {
  return node.label || companionOf(nodes, node.id)?.label || "";
}

/** Shapes carry their movable label wherever they go. */
export function withCompanions(nodes: readonly BoardNode[], ids: ReadonlySet<string>) {
  const next = new Set(ids);
  for (const node of nodes) if (node.labelFor && ids.has(node.labelFor)) next.add(node.id);
  return next;
}

/** A group that is exactly one shape and its movable label. It acts as that one shape. */
export function labelPair(nodes: readonly BoardNode[], selection: ReadonlySet<string>) {
  if (selection.size !== 2) return;
  const label = nodes.find(node => node.labelFor && selection.has(node.id) && selection.has(node.labelFor));
  const host = label && hostOf(nodes, label);
  if (!label || !host) return;
  return nodes.filter(node => node.groupId === host.groupId).length === 2 ? { host, label } : undefined;
}

/** The shape of a pure pair. It is pressed, edited and resized like any one shape. */
export function isPairHost(nodes: readonly BoardNode[], node: BoardNode) {
  return !!node.groupId && nodes.some(label => label.labelFor === node.id) &&
    nodes.filter(other => other.groupId === node.groupId).length === 2;
}

/**
 * Appearance choices for a selection. A label whose shape is selected with it takes only the shape's opacity,
 * so filling or framing a shape never paints a box behind its words. A label selected alone takes them all.
 */
export function labelAppearanceEdits(nodes: readonly BoardNode[], selection: ReadonlySet<string>, changes: ShapeAppearance, reveal = false) {
  const chosen = nodes.filter(node => selection.has(node.id));
  const riding = (node: BoardNode) => !!node.labelFor && selection.has(node.labelFor);
  const opacity = changes.opacity === undefined ? {} : { opacity: changes.opacity };
  return [...appearanceEdits(chosen.filter(node => !riding(node)), changes, reveal),
    ...appearanceEdits(chosen.filter(riding), opacity)];
}

/** The nodes whose appearance controls a selection shows. */
export const appearanceTargets = (nodes: readonly BoardNode[], selection: ReadonlySet<string>) =>
  nodes.filter(node => selection.has(node.id) && !(node.labelFor && selection.has(node.labelFor)) && canStyle(node, "opacity"));

/** Where the label of an untouched shape sits and how wide it is. Its text lands where a fixed label's would. */
export function labelFrame(host: Rect & Pick<BoardNode, "type" | "symbol">, height: number, width?: number): Rect {
  const asset = shapeAsset(host), area = labelArea(host);
  const pad = 2 * textInset.x;
  let across = host.width, centerX = host.x + host.width / 2;
  let top: number | undefined;
  if (isIcon(asset)) {
    across = iconLabelWidth;
    top = host.y + host.height - 2;
  } else if (area) {
    across = area.width * host.width + pad;
    centerX = host.x + (area.x + area.width / 2) * host.width;
    top = area.top ? host.y + area.y * host.height - textInset.y : undefined;
  } else if (host.type === "diamond") across = host.width * (1 - diamondInset) + pad;
  across = Math.max(minimumLabelWidth, width ?? across);
  const centerY = area && !area.top ? host.y + (area.y + area.height / 2) * host.height : host.y + host.height / 2;
  return { x: centerX - across / 2, y: top ?? centerY - height / 2, width: across, height };
}

const center = (box: Rect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** Whether the middle of a label still lies over its shape. */
export function onShape(label: Rect, host: Rect & Pick<BoardNode, "type">) {
  const at = center(label), middle = center(host);
  const x = Math.abs(at.x - middle.x) / (host.width / 2), y = Math.abs(at.y - middle.y) / (host.height / 2);
  return host.type === "diamond" ? x + y <= 1 : host.type === "ellipse" ? x * x + y * y <= 1 : x <= 1 && y <= 1;
}

/**
 * The label's own text color. It reads as the shape's ink, not as a text box on the paper.
 * A label dragged off its shape reads against the paper, so it never turns invisible there.
 */
export function labelInk(label: Rect, host: BoardNode, paper: string) {
  const asset = shapeAsset(host), area = labelArea(host);
  if (isIcon(asset) || area?.canvas || !onShape(label, host)) return "var(--ink)";
  const fill = /^#[0-9a-f]{6}$/i.test(host.fill ?? "") ? host.fill : undefined;
  return host.appearance ? appearanceInk(host, paper) : readableInk(fill);
}

/** Where the label belongs after its shape changed. Keeps its place relative to the shape and re-wraps its width. */
export function relayout(label: BoardNode, before: Rect & Pick<BoardNode, "type" | "symbol">, after: Rect, measure: Measure): Rect {
  const was = labelFrame(before, label.height);
  const offset = { x: (label.x + label.width / 2 - center(was).x) / Math.max(1, before.width),
    y: (label.y + label.height / 2 - center(was).y) / Math.max(1, before.height) };
  const target = { ...before, ...after };
  const width = Math.max(minimumLabelWidth, labelFrame(target, label.height).width * label.width / Math.max(minimumLabelWidth, was.width));
  const height = measure({ ...label, width });
  const now = center(labelFrame(target, height, width));
  const x = now.x + offset.x * after.width - width / 2, y = now.y + offset.y * after.height - height / 2;
  return { x, y, width, height };
}

/** The edits that keep a label with its shape after the shape's box changed. Empty when there is no label. */
export function followEdits(nodes: readonly BoardNode[], host: BoardNode, after: Rect & { parentId?: string }, measure: Measure): Edit[] {
  const label = companionOf(nodes, host.id);
  if (!label) return [];
  return [{ type: "updateNode", id: label.id,
    patch: { ...relayout(label, host, after, measure), parentId: "parentId" in after ? after.parentId : host.parentId } }];
}

/** `resizeEdits` for a shape, plus the label that follows it. The label never changes section on its own. */
export function resizeWithLabelEdits(board: Board, node: BoardNode, size: Pick<Rect, "width" | "height"> & Partial<Rect>, measure: Measure): Edit[] {
  const edits = resizeEdits(board, node, size);
  const own = edits[0];
  const parentId = own.type === "updateNode" && "parentId" in own.patch ? own.patch.parentId : node.parentId;
  return [...edits, ...followEdits(board.nodes, node, { ...node, ...size, parentId }, measure)];
}

const sameBox = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/** Dragged away, or resized, so Re-center has something to do. */
export function labelIsOff(host: BoardNode, label: BoardNode, measure: Measure) {
  const width = labelFrame(host, label.height).width;
  const height = measure({ ...label, width });
  return !sameBox(label, labelFrame(host, height, width));
}

export function recenterEdits(host: BoardNode, label: BoardNode, measure: Measure): Edit[] {
  const width = labelFrame(host, label.height).width;
  const height = measure({ ...label, width });
  const box = labelFrame(host, height, width);
  return sameBox(label, box) ? [] : [{ type: "updateNode", id: label.id, patch: box }];
}

const style = ({ marks, typeface, fontSize, runs }: Pick<BoardNode, "marks" | "typeface" | "fontSize" | "runs">) => ({ marks, typeface, fontSize, runs });

/** Storable as text: nonblank, within the limit, and no characters a text box refuses. */
export function textFits(label: string) {
  return !!label.trim() && label.length <= maxTextLength && !/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]/u.test(label);
}

/** A text node ready for its first characters, so it never exists on the board empty. */
export function draftLabel(host: BoardNode, measure?: Measure): BoardNode {
  const box = labelFrame(host, textMinHeight);
  const { marks, typeface, fontSize } = host;
  const draft: BoardNode = { marks, typeface, fontSize, id: crypto.randomUUID(), type: "text", labelFor: host.id, parentId: host.parentId,
    label: "", ...box };
  const opacity = host.appearance?.opacity;
  if (opacity !== undefined) draft.appearance = { opacity };
  return measure ? { ...draft, ...labelFrame(host, measure(draft)) } : draft;
}

/** A new label paints right above its shape, so anything that covered the shape still covers the words. */
function aboveHost(board: Board, host: string, label: string): Edit[] {
  const ids = board.nodes.map(node => node.id);
  const at = ids.indexOf(host) + 1;
  return at === ids.length ? [] : [{ type: "reorderNodes", ids: [...ids.slice(0, at), label, ...ids.slice(at)] }];
}

/** A label's top once its height changes. It grows around its center, but a label hung from the top keeps its top. */
export function grownY(host: BoardNode, label: Pick<BoardNode, "y" | "height">, height: number) {
  const hung = isIcon(shapeAsset(host)) || labelArea(host)?.top;
  return hung ? label.y : label.y + (label.height - height) / 2;
}

/** The shape is a movable label's host once this lands. Copies all formatting and leaves the shape's own label empty. */
export function movableEdits(board: Board, host: BoardNode, measure: Measure): Edit[] {
  if (!canHostLabel(host) || companionOf(board.nodes, host.id) || !textFits(host.label)) return [];
  const groupId = host.groupId ?? crypto.randomUUID();
  const draft = { ...draftLabel(host), ...style(host), label: host.label, groupId };
  const label: BoardNode = { ...draft, ...labelFrame(host, measure(draft)) };
  return [
    { type: "updateNode", id: host.id, patch: { label: "", runs: undefined, marks: undefined, typeface: undefined, fontSize: undefined, groupId } },
    { type: "create", node: label },
    ...aboveHost(board, host.id, label.id),
  ];
}

/** Why the label cannot go back into its shape, or undefined when it can with nothing lost. */
export function fixBlocker(label: BoardNode) {
  const { opacity, ...own } = label.appearance ?? {};
  if (Object.keys(own).length) return "Remove the label’s fill and outline first";
  if (label.blocks) return "Remove the label’s headings, lists and quotes first";
  return undefined;
}

export function fixEdits(board: Board, label: BoardNode): Edit[] {
  const host = hostOf(board.nodes, label);
  if (!host || fixBlocker(label)) return [];
  return [
    // Deleting a label that was alone with its shape also frees the shape from the group.
    { type: "delete", id: label.id },
    { type: "updateNode", id: host.id, patch: { label: label.label, ...style(label) } },
  ];
}

/**
 * Text a person finished typing into a label. A blank label goes away and the shape goes back to plain.
 * A new label joins its shape's group in the same batch, and keeps the shape's section whatever its own position.
 */
export function labelTextEdits(board: Board, draft: BoardNode,
  text: Pick<BoardNode, "label" | "marks" | "typeface" | "fontSize" | "runs" | "blocks"> | undefined, height: number): Edit[] {
  if (!text) return [];
  const previous = board.nodes.find(node => node.id === draft.id);
  const host = board.nodes.find(node => node.id === draft.labelFor);
  if (!host) return [];
  if (!text.label.trim()) return previous ? [{ type: "delete", id: previous.id }] : [];
  const patch = { ...style(text), blocks: text.blocks, label: text.label, height };
  if (previous) {
    return [{ type: "updateNode", id: previous.id, patch: { ...patch, y: grownY(host, previous, height) } }];
  }
  const groupId = host.groupId ?? crypto.randomUUID();
  const { x, y } = labelFrame(host, height, draft.width);
  return [
    ...(host.groupId ? [] : [{ type: "updateNode" as const, id: host.id, patch: { groupId } }]),
    { type: "create", node: { ...draft, ...patch, x, y, groupId, parentId: host.parentId } },
    ...aboveHost(board, host.id, draft.id),
  ];
}
