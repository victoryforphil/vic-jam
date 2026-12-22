import { anchor, edgePath } from "./geometry.ts";
import { imageId, pngSize } from "./image-data.ts";
import { localImage } from "./images.ts";
import type { Board, BoardEdge, BoardNode } from "./model.ts";
import { sectionBounds, sectionDepths, subtree } from "./sections.ts";
import { readableInk } from "./theme.ts";

const wire = "#414e5b";
const fonts = {
  Simple: "IBM Plex Sans, sans-serif", Bookish: "IBM Plex Serif, serif",
  Technical: "IBM Plex Mono, monospace", Scribbled: "Caveat, cursive",
};

// Only labels become XML text. Never copy markup, links, styles or DOM attributes.
function plain(text: string) {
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
  const data = new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < data.length; i += 32768) binary += String.fromCharCode(...data.subarray(i, i + 32768));
  return `data:image/png;base64,${btoa(binary)}`;
}

function wrap(text: string, limit: number, measure: (s: string) => number) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r\n?|\n/)) {
    let line = "";
    for (const word of paragraph.match(/\S+|[ \t]+/g) ?? []) {
      if (line && measure(line + word) > limit) {
        lines.push(line.trimEnd());
        line = "";
        if (!word.trim()) continue;
      }
      if (measure(word) <= limit) line += word;
      else for (const char of word) {
        if (line && measure(line + char) > limit) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

function caption(item: BoardNode | BoardEdge, context: CanvasRenderingContext2D | null,
  x: number, y: number, fill?: string) {
  const node = "type" in item ? item : undefined;
  const section = node?.type === "section";
  const marks = item.marks ?? [];
  const size = item.fontSize ?? (node ? 16 : 14);
  const family = fonts[item.typeface ?? "Simple"] ?? "sans-serif";
  const weight = marks.includes("Bold") ? 700 : node ? 500 : 400;
  const style = marks.includes("Italic") ? "italic" : "normal";
  const decoration = [marks.includes("Underline") && "underline", marks.includes("Strikethrough") && "line-through"].filter(Boolean).join(" ");
  if (context) context.font = `${style} ${weight} ${size}px ${family}`;
  const measure = (s: string) => context ? context.measureText(s).width : s.length * size * 0.62;
  const limit = !node ? 206 : node.type === "diamond" ? node.width * 0.72 : node.width - 22;
  const text = plain(item.label || (section ? "Section" : ""));
  const lines = wrap(marks.includes("Uppercase") ? text.toUpperCase() : text, Math.max(size, limit), measure);
  const leading = size * (node ? 1.35 : 1.3);
  const width = lines.reduce((max, line) => Math.max(max, measure(line)), 0) + (node ? 22 : 14);
  const height = leading * lines.length + (node ? 12 : 6);
  const left = section ? x : x - width / 2, top = section ? y : y - height / 2;
  const background = section ? fill ?? "#dde0e3" : !node ? "#f6f8fa" : undefined;
  const tab = background ? `<rect x="${left}" y="${top}" width="${width}" height="${height}" rx="5" fill="${background}"/>` : "";
  const tx = section ? x + 11 : x;
  const spans = lines.map((line, i) => `<tspan x="${tx}" y="${top + (node ? 6 : 3) + (i + 0.5) * leading + size * 0.34}">${escapeText(line)}</tspan>`);
  const svg = `${tab}<text xml:space="preserve" text-anchor="${section ? "start" : "middle"}" font-family="${family}" font-size="${size}" font-weight="${weight}" font-style="${style}" text-decoration="${decoration || "none"}" fill="${readableInk(fill)}">${spans.join("")}</text>`;
  return { svg, left, top, width, height };
}

function outline(node: BoardNode, fill: string | undefined, depth?: number) {
  const { x, y, width, height } = node;
  const cx = x + width / 2, cy = y + height / 2;
  const paint = depth === undefined ? `fill="${fill ?? "#fff"}" stroke="${wire}" stroke-width="2"`
    : `fill="${fill ?? "#222833"}" fill-opacity="${0.05 / (1 + depth * 0.5)}" stroke="#8d969f" stroke-width="1.25"`;
  switch (node.type) {
    case "ellipse": return `<ellipse cx="${cx}" cy="${cy}" rx="${width / 2}" ry="${height / 2}" ${paint}/>`;
    case "diamond": return `<polygon points="${cx},${y} ${x + width},${cy} ${cx},${y + height} ${x},${cy}" ${paint}/>`;
    case "section":
    case "box": return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" ${paint}/>`;
    default: throw new Error("Unsupported shape in SVG export.");
  }
}

export async function exportSvg(board: Board, sectionId?: string): Promise<string> {
  const ids = sectionId === undefined ? undefined : subtree(board, sectionId);
  const bounds = sectionBounds(board, sectionId, ids);
  const nodes = ids ? board.nodes.filter(node => ids.has(node.id)) : board.nodes;
  const byId = new Map(nodes.map(node => [node.id, node]));
  const depths = sectionDepths(board.nodes);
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

  const sections: { depth: number; svg: string }[] = [];
  const shapes: string[] = [], paths: string[] = [], labels: string[] = [];
  const images = new Map<string, string>();
  for (const node of nodes) {
    const { x, y, width, height, assetId } = node;
    const depth = depths.get(node.id);
    let content: string;
    if (node.type === "image" && assetId) {
      if (!images.has(assetId)) images.set(assetId, await embeddedPng(assetId));
      content = `<image x="${x}" y="${y}" width="${width}" height="${height}" xlink:href="${images.get(assetId)}"/>`;
    } else {
      const fill = /^#[a-f\d]{6}$/i.test(node.fill ?? "") ? node.fill : undefined;
      content = outline(node, fill, depth);
      if (depth !== undefined) content += label(node, x, y, fill);
      else if (node.label) content += label(node, x + width / 2, y + height / 2, fill);
    }
    const svg = `<g id="node-${stableId(node.id)}">${content}</g>`;
    if (depth === undefined) shapes.push(svg);
    else sections.push({ depth, svg });
  }
  for (const edge of board.edges) {
    const from = byId.get(edge.from), to = byId.get(edge.to);
    if (!from || !to) continue;
    const path = edgePath(edge, anchor(from, edge.fromSide), anchor(to, edge.toSide));
    const id = stableId(edge.id);
    paths.push(`<path id="edge-${id}" d="${path.d}" fill="none" stroke="${wire}" stroke-width="2" marker-end="url(#arrow)"/>`);
    if (edge.label) labels.push(`<g id="label-${id}">${label(edge, path.x, path.y)}</g>`);
  }
  const width = right - left + 16, height = bottom - top + 16;
  if (!Number.isFinite(width + height)) throw new Error("Diagram is too large to export.");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="${left - 8} ${top - 8} ${width} ${height}" stroke-linejoin="round">`,
    `<defs><marker id="arrow" refX="8" refY="5" markerWidth="10" markerHeight="10" orient="auto" markerUnits="userSpaceOnUse"><path d="M1 1 L8 5 L1 9" stroke="${wire}" fill="none" stroke-width="2" stroke-linecap="round"/></marker></defs>`,
    ...sections.sort((a, b) => a.depth - b.depth).map(section => section.svg), ...paths, ...shapes, ...labels, "</svg>",
  ].join("\n");
}
