import { bounds as painted, edgeEnds, edgePath, frameWidth } from "./geometry.ts";
import { pathMarkup } from "./paths.ts";
import { drawingMarkup } from "./custom-drawings.ts";
import { yarnSvg } from "./yarn.ts";
import { isIcon, labelArea, shapeAsset } from "./shapes.ts";
import { imageId, pngSize } from "./image-data.ts";
import { localImage } from "./images.ts";
import type { Board, BoardEdge, BoardNode, LabelRun } from "./model.ts";
import { labelRuns } from "./runs.ts";
import { sectionBounds, sectionDepths, sectionHasEndpoint, subtree } from "./sections.ts";
import { detailInk, readableInk } from "./theme.ts";

const wire = "#414e5b";
const fonts = {
  Simple: "IBM Plex Sans, sans-serif", Bookish: "IBM Plex Serif, serif",
  Technical: "IBM Plex Mono, monospace", Scribbled: "Caveat, cursive",
};

// Only labels become XML text. Never copy markup, links, styles or DOM attributes.
export function svgLabel(text: string) {
  return text.replace(/(?:[a-z][\w+.-]*:\/\/|www\.)[^\s<>]+/gi, "[link]")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, "�");
}

function escapeText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function stableId(id: string) {
  return id.replace(/[^a-z0-9-]/gi, c => `_${c.charCodeAt(0).toString(16)}_`);
}

async function embeddedPng(asset: string) {
  const bytes = await (await localImage(asset)).arrayBuffer();
  pngSize(bytes);
  if (await imageId(bytes) !== asset) throw new Error("Image does not match the board asset.");
  // SVG may still load successfully when the browser silently drops an undecodable image.
  if (typeof createImageBitmap === "function") {
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" })).catch(() => {
      throw new Error("Could not decode an image in this section.");
    });
    image.close();
  }
  const data = new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < data.length; i += 32768) binary += String.fromCharCode(...data.subarray(i, i + 32768));
  return `data:image/png;base64,${btoa(binary)}`;
}

function caption(item: BoardNode | BoardEdge, context: CanvasRenderingContext2D | null,
  x: number, y: number, fill?: string) {
  const node = "type" in item ? item : undefined;
  const section = node?.type === "section";
  const area = node && labelArea(node), below = !!node && isIcon(shapeAsset(node));
  const limit = !node ? 206 : below ? 160 : area ? area.width * node.width : node.type === "diamond" ? node.width * 0.72 : node.width - 22;
  const defaultSize = node ? 16 : 14;
  // Redact across run boundaries so splitting a URL with formatting cannot expose it.
  const text = node?.type === "link" ? (node.notion ? "[Notion page]" : "[link]") : svgLabel(item.label || (section ? "Section" : ""));
  const runs: LabelRun[] = text === item.label ? labelRuns(item) : [{ ...item, text }];
  const lines: { width: number; size: number; spans: string[] }[] = [];
  let line = { width: 0, size: 0, spans: [] as string[] };
  function newline() {
    lines.push(line);
    line = { width: 0, size: 0, spans: [] };
  }

  for (const run of runs) {
    const marks = run.marks ?? [];
    const size = run.fontSize ?? defaultSize;
    const family = fonts[run.code ? "Technical" : run.typeface ?? "Simple"];
    const weight = marks.includes("Bold") ? 700 : node ? 500 : 400;
    const style = marks.includes("Italic") ? "italic" : "normal";
    const decorations = [];
    if (marks.includes("Underline") || run.href) decorations.push("underline");
    if (marks.includes("Strikethrough")) decorations.push("line-through");
    const attributes = `font-family="${family}" font-size="${size}" font-weight="${weight}" font-style="${style}" text-decoration="${decorations.join(" ") || "none"}"`;
    if (context) context.font = `${style} ${weight} ${size}px ${family}`;
    const measure = (s: string) => context ? context.measureText(s).width : s.length * size * 0.62;
    let part = "";
    function flush() {
      if (part) line.spans.push(`<tspan ${attributes}>${escapeText(part)}</tspan>`);
      part = "";
    }
    function append(word: string, width: number) {
      if (line.width && line.width + width > limit) {
        flush();
        newline();
        if (!word.trim()) return;
      }
      line.size = Math.max(line.size, size);
      line.width += width;
      part += word;
    }
    const value = marks.includes("Uppercase") ? run.text.toUpperCase() : run.text;
    for (const token of value.match(/\r\n?|\n|[^\S\r\n]+|\S+/g) ?? []) {
      if (/^[\r\n]/.test(token)) {
        flush();
        line.size ||= size;
        newline();
        continue;
      }
      const width = measure(token);
      if (width <= limit) append(token, width);
      else for (const char of token) append(char, measure(char));
    }
    flush();
  }
  newline();

  const spacing = node ? 1.35 : 1.3;
  const width = lines.reduce((max, row) => Math.max(max, row.width), 0) + (node ? 22 : 14);
  const height = lines.reduce((sum, row) => sum + (row.size || defaultSize) * spacing, 0) + (node ? 12 : 6);
  const left = section ? x : x - width / 2, top = section || below || area?.top ? y : y - height / 2;
  const background = section ? fill ?? "#dde0e3" : !node || below ? "#f6f8fa" : undefined;
  const tab = background ? `<rect x="${left}" y="${top}" width="${width}" height="${height}" rx="5" fill="${background}"/>` : "";
  let cursor = top + (node ? 6 : 3);
  const spans = lines.map(row => {
    const size = row.size || defaultSize;
    const baseline = cursor + size * (spacing / 2 + 0.34);
    cursor += size * spacing;
    return `<tspan x="${section ? x + 11 : x}" y="${baseline}">${row.spans.join("")}</tspan>`;
  });
  const svg = `${tab}<text xml:space="preserve" text-anchor="${section ? "start" : "middle"}" fill="${readableInk(fill)}">${spans.join("")}</text>`;
  return { svg, left, top, width, height };
}

function outline(node: BoardNode, fill: string | undefined, depth?: number) {
  const { x, y, width, height } = node;
  const cx = x + width / 2, cy = y + height / 2;
  const paint = depth === undefined ? `fill="${fill ?? "#fff"}" stroke="${wire}" stroke-width="2"`
    : `fill="${fill ?? "#222833"}" fill-opacity="${0.05 / (1 + depth * 0.5)}" stroke="#8d969f" stroke-width="1.25"`;
  switch (node.type) {
    case "path": return `<path d="${pathMarkup(node)}" fill="${node.path!.closed && fill || "none"}" stroke="${node.stroke ?? wire}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
    case "symbol": {
      const asset = shapeAsset(node);
      // Keep a newer library's symbol visible, with its label or ID inside.
      if (!asset) return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" ${paint} stroke-dasharray="6 5"/>`;
      return `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${asset.frame.join(" ")}" preserveAspectRatio="none" overflow="visible" ${paint} color="${detailInk(fill)}" stroke-linecap="round">${asset.art}</svg>`;
    }
    case "ellipse": return `<ellipse cx="${cx}" cy="${cy}" rx="${width / 2}" ry="${height / 2}" ${paint}/>`;
    case "diamond": return `<polygon points="${cx},${y} ${x + width},${cy} ${cx},${y + height} ${x},${cy}" ${paint}/>`;
    case "link":
    case "section":
    case "box": return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" ${paint}/>`;
    default: throw new Error("Unsupported shape in SVG export.");
  }
}

// The light card from board-image.css, without its shadow. The picture keeps its exact rectangle.
function picture(node: BoardNode, href: string) {
  const { x, y, width, height } = node;
  const image = (clip = "") => `<image x="${x}" y="${y}" width="${width}" height="${height}"${clip} xlink:href="${href}"/>`;
  if (!node.framed) return image();
  const mat = frameWidth(node), card = painted(node), clip = `clip-${stableId(node.id)}`;
  // Strokes straddle their path. Inset by half so nothing paints beyond the card bounds.
  const box = (b: typeof card, radius: number, paint: string) => `<rect x="${b.x + 0.5}" y="${b.y + 0.5}" width="${b.width - 1}" height="${b.height - 1}" rx="${radius}" ${paint}/>`;
  return `<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${0.2 * mat}"/></clipPath>` +
    box(card, 0.6 * mat, 'fill="#fff" stroke="#d3dae0"') + image(` clip-path="url(#${clip})"`) +
    box(node, 0.2 * mat, 'fill="none" stroke="#222833" stroke-opacity="0.12"');
}

export async function exportSvg(board: Board, sectionId?: string): Promise<string> {
  const ids = sectionId === undefined ? undefined : subtree(board, sectionId);
  const bounds = sectionBounds(board, sectionId, ids);
  const nodes = ids ? board.nodes.filter(node => ids.has(node.id)) : board.nodes;
  const byId = new Map(board.nodes.map(node => [node.id, node]));
  const section = sectionId === undefined ? undefined : byId.get(sectionId);
  const depths = sectionDepths(board.nodes);
  const drawings = new Map(board.customDrawings?.map(drawing => [drawing.id, drawing]));
  const context = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  let left = bounds.x, top = bounds.y, right = left + bounds.width, bottom = top + bounds.height;
  function label(item: BoardNode | BoardEdge, x: number, y: number, fill?: string) {
    const box = caption(item, context, x, y, fill);
    left = Math.min(left, box.left);
    top = Math.min(top, box.top);
    right = Math.max(right, box.left + box.width);
    bottom = Math.max(bottom, box.top + box.height);
    return box.svg;
  }

  function symbolLabel(node: BoardNode, fill?: string) {
    const { x, y, width, height } = node;
    const asset = shapeAsset(node), area = labelArea(node);
    if (!node.label && asset) return "";
    if (isIcon(asset)) {
      // Above the lines, like a connector's label.
      labels.push(`<g id="label-${stableId(node.id)}">${label(node, x + width / 2, y + height - 2)}</g>`);
      return "";
    }
    if (area) return label(node, x + (area.x + area.width / 2) * width,
      y + (area.y + (area.top ? 0 : area.height / 2)) * height, area.canvas ? undefined : fill);
    return label(node.label ? node : { ...node, label: node.symbol! }, x + width / 2, y + height / 2, fill);
  }

  const sections: { depth: number; svg: string }[] = [];
  const shapes: string[] = [], paths: string[] = [], threads: string[] = [], pins: string[] = [], labels: string[] = [];
  const images = new Map<string, string>();
  for (const node of nodes) {
    const { x, y, width, height, assetId } = node;
    const depth = depths.get(node.id);
    let content: string;
    if (node.type === "image" && assetId) {
      if (!images.has(assetId)) images.set(assetId, await embeddedPng(assetId));
      content = picture(node, images.get(assetId)!);
    } else if (node.type === "drawing") {
      const drawing = drawings.get(node.drawingId!);
      if (!drawing) throw new Error("Missing custom drawing for SVG export.");
      content = `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="0 0 ${drawing.width} ${drawing.height}" stroke-linecap="round">${drawingMarkup(drawing, svgLabel)}</svg>`;
    } else {
      const fill = /^#[a-f\d]{6}$/i.test(node.fill ?? "") ? node.fill : undefined;
      content = outline(node, fill, depth);
      if (depth !== undefined) content += label(node, x, y, fill);
      else if (node.type === "symbol") content += symbolLabel(node, fill);
      else if (node.label) content += label(node, x + width / 2, y + height / 2, fill);
    }
    const svg = `<g id="node-${stableId(node.id)}">${content}</g>`;
    if (depth === undefined) shapes.push(svg);
    else sections.push({ depth, svg });
  }
  for (const edge of board.edges) {
    if (section && ids && ![edge.from, edge.to].every(end => sectionHasEndpoint(section, ids, end))) continue;
    const ends = edgeEnds(edge, byId);
    const path = edgePath(edge, ...ends);
    const id = stableId(edge.id);
    if (edge.route === "yarn") {
      const yarn = yarnSvg(...ends, edge.color);
      threads.push(`<g id="edge-${id}">${yarn.thread}</g>`);
      pins.push(`<g id="pins-${id}">${yarn.pins}</g>`);
    } else paths.push(`<path id="edge-${id}" d="${path.d}" fill="none" stroke="${wire}" stroke-width="2" marker-end="url(#arrow)"/>`);
    if (edge.label) labels.push(`<g id="label-${id}">${label(edge, path.x, path.y)}</g>`);
  }
  const width = right - left + 16, height = bottom - top + 16;
  if (!Number.isFinite(width + height)) throw new Error("Diagram is too large to export.");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="${left - 8} ${top - 8} ${width} ${height}" stroke-linejoin="round">`,
    `<defs><marker id="arrow" refX="8" refY="5" markerWidth="10" markerHeight="10" orient="auto" markerUnits="userSpaceOnUse"><path d="M1 1 L8 5 L1 9" stroke="${wire}" fill="none" stroke-width="2" stroke-linecap="round"/></marker></defs>`,
    ...sections.sort((a, b) => a.depth - b.depth).map(section => section.svg), ...paths, ...shapes, ...threads, ...pins, ...labels, "</svg>",
  ].join("\n");
}
