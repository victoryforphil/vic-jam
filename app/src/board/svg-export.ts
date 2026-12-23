import { bounds as painted, edgeEnds, edgePath, frameWidth } from "./geometry.ts";
import { pathMarkup } from "./paths.ts";
import { drawingMarkup } from "./custom-drawings.ts";
import { yarnSvg } from "./yarn.ts";
import { isStyled, lineAttributes } from "./line-style.ts";
import { isIcon, labelArea, shapeAsset } from "./shapes.ts";
import { languageNames } from "./code.ts";
import { tableMetrics } from "./table.ts";
import { fitTable, isBand, tableType, wrapText } from "./table-layout.ts";
import { isTableView, tableName } from "./item-view.ts";
import { imageId, pngSize } from "./image-data.ts";
import { localImage } from "./images.ts";
import type { Board, BoardEdge, BoardNode, LabelRun } from "./model.ts";
import { noteName } from "./board-note.ts";
import type { NoteLine } from "./note-lines.ts";
import { hideUrls } from "./links.ts";
import { labelRuns } from "./runs.ts";
import { sectionBounds, sectionDepths, sectionHasEndpoint, subtree } from "./sections.ts";
import { detailInk, readableInk } from "./theme.ts";
import { appearanceFor, appearanceInk, frameOutset, paintMarkup, shapePaint } from "./shape-appearance.ts";
import { textInset, textLineHeight } from "./text-box.ts";
import { headingScale, isList, lineKinds, listNumbers, splitLines } from "./text-blocks.ts";
import { onShape } from "./label-companion.ts";

const wire = "#414e5b";

// A movable label reads as its shape's own label: the shape's ink, or the page's ink on icons, open symbols
// and anywhere off the shape.
// A label that was given its own background reads against that instead.
function labelInkOf(label: BoardNode, host: BoardNode) {
  if (appearanceFor(label).background !== "none") return appearanceInk(label, "#ffffff");
  if (isIcon(shapeAsset(host)) || labelArea(host)?.canvas || !onShape(label, host)) return readableInk(undefined);
  if (host.appearance) return appearanceInk(host, "#ffffff");
  return readableInk(/^#[a-f\d]{6}$/i.test(host.fill ?? "") ? host.fill : undefined);
}
const fonts = {
  Simple: "IBM Plex Sans, sans-serif", Bookish: "IBM Plex Serif, serif",
  Technical: "IBM Plex Mono, monospace", Scribbled: "Caveat, cursive", Handwritten: "Patrick Hand, cursive",
};

// Only labels become XML text. Never copy markup, links, styles or DOM attributes.
export function svgLabel(text: string) {
  return hideUrls(text)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, "�");
}

function escapeText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function stableId(id: string) {
  return id.replace(/[^a-z0-9-]/gi, c => `_${c.charCodeAt(0).toString(16)}_`);
}

export type ExportOptions = {
  /** Where image bytes come from. Defaults to this profile's image store. */
  loadImage?: (asset: string) => Promise<Blob>;
  /** Draw a plain placeholder for an image that can't be loaded, instead of failing the whole picture. */
  placeholderImages?: boolean;
};

async function embeddedPng(asset: string, load: (asset: string) => Promise<Blob> = localImage) {
  const bytes = await (await load(asset)).arrayBuffer();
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

// The same box as on the canvas, `unit` being the size of the text beside it.
function taskBox(left: number, top: number, unit: number, ink: string, checked: boolean) {
  const box = `<rect x="${left + 0.05 * unit}" y="${top + 0.05 * unit}" width="${0.8 * unit}" height="${0.8 * unit}" rx="${0.15 * unit}" fill="none" stroke="${ink}" stroke-width="${0.1 * unit}"/>`;
  return checked ? `${box}<path d="M${left + 0.22 * unit} ${top + 0.46 * unit}L${left + 0.39 * unit} ${top + 0.63 * unit}L${left + 0.69 * unit} ${top + 0.26 * unit}" fill="none" stroke="${ink}" stroke-width="${0.12 * unit}"/>` : box;
}

function caption(item: BoardNode | BoardEdge, context: CanvasRenderingContext2D | null,
  x: number, y: number, fill?: string, ink = readableInk(fill), hung = false, clip = false) {
  const node = "type" in item ? item : undefined;
  // A movable label is centered like the label of the shape it belongs to, until it has headings or lists.
  const section = node?.type === "section", standalone = node?.type === "text" && (!node.labelFor || !!node.blocks);
  const start = section || standalone;
  const area = node && labelArea(node), below = hung || !!node && isIcon(shapeAsset(node));
  const limit = !node ? 206 : below ? 160 : area ? area.width * node.width : node.type === "diamond" ? node.width * 0.72 : node.width - 2 * textInset.x;
  const defaultSize = node ? 16 : 14;
  // Redact across run boundaries so splitting a URL with formatting cannot expose it.
  const text = node?.type === "link" ? (node.notion ? "[Notion page]" : "[link]") : svgLabel(item.label || (section ? "Section" : ""));
  const runs: LabelRun[] = text === item.label ? labelRuns(item) : [{ ...item, text }];
  interface Row { width: number; size: number; spans: string[]; indent: number; gap: number; spacing: number; mark?: { text: string; start: number; size: number; family: string }; quote?: number;
    task?: { start: number; size: number; checked: boolean } }
  // Lay out one logical line. A heading scales default sizes the way the board's --text-scale does.
  function layout(runs: LabelRun[], limit: number, scale = 1, bold = false) {
    const lines: Row[] = [];
    const blank = (): Row => ({ width: 0, size: 0, spans: [], indent: 0, gap: 0, spacing: node ? textLineHeight : 1.3 });
    let line = blank();
    function newline() {
      lines.push(line);
      line = blank();
    }
    for (const run of runs) {
      const marks = run.marks ?? [];
      const size = (run.fontSize ?? defaultSize) * scale;
      const family = fonts[run.code ? "Technical" : run.typeface ?? "Simple"];
      const weight = bold || marks.includes("Bold") ? 700 : node ? 500 : 400;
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
    for (const row of lines) row.size ||= defaultSize * scale;
    return lines;
  }

  let lines: Row[];
  const kinds = standalone && node.blocks ? lineKinds(item.label, node.blocks) : undefined;
  if (!kinds) lines = layout(runs, limit);
  else {
    const numbers = listNumbers(kinds);
    lines = splitLines(runs).flatMap((line, index) => {
      const kind = kinds[index], base = line[0]?.fontSize ?? defaultSize;
      const heading = kind?.type === "heading", list = isList(kind);
      const scale = heading ? headingScale[kind.level ?? 1] : 1;
      const indent = list ? 1.4 * base * ((kind.level ?? 0) + 1) : kind?.type === "quote" ? 0.75 * base + 0.15 * base : 0;
      const rows = layout(line, limit - indent, scale, heading);
      rows.forEach(row => { row.indent = indent; if (heading) row.spacing = 1.25; });
      if (heading && index) rows[0].gap = 0.3 * rows[0].size;
      // The same box as on the canvas, sized by the text box rather than by a run.
      if (kind?.type === "task") rows[0].task = { size: node!.fontSize ?? defaultSize,
        start: 1.4 * (node!.fontSize ?? defaultSize) * (kind.level ?? 0), checked: !!kind.checked };
      else if (list) rows[0].mark = { size: base, family: fonts[line[0]?.typeface ?? "Simple"], start: 1.4 * base * (kind.level ?? 0) + 1.1 * base,
        text: kind.type === "number" ? `${numbers[index]}.` : kind.level === 0 ? "•" : kind.level === 1 ? "◦" : "▪" };
      if (kind?.type === "quote") rows.forEach(row => { row.quote = 0.15 * base; });
      return rows;
    });
  }

  const clipped = clip && lines.length > 1;
  if (clipped) {
    // One row, as on the board, with room for the ellipsis.
    const size = Math.max(...runs.map(run => run.fontSize ?? defaultSize));
    const [row] = layout(runs.map(run => ({ ...run, text: run.text.replace(/\s*[\r\n]\s*/g, " ") })), limit - size);
    row.spans.push(`<tspan font-family="${fonts.Simple}" font-size="${row.size}">…</tspan>`);
    row.width += row.size;
    lines = [row];
  }

  const width = lines.reduce((max, row) => Math.max(max, row.width + row.indent), 0) + (node ? 2 * textInset.x : 14);
  const height = lines.reduce((sum, row) => sum + row.gap + row.size * row.spacing, 0) + (node ? 2 * textInset.y : 6);
  const left = start ? x : x - width / 2, top = start || below || area?.top ? y : y - height / 2;
  const background = section ? fill ?? "#dde0e3" : !node || below ? "#f6f8fa" : undefined;
  const tab = background ? `<rect x="${left}" y="${top}" width="${width}" height="${height}" rx="5" fill="${background}"/>` : "";
  let cursor = top + (node ? textInset.y : 3);
  const extras: string[] = [];
  const spans = lines.map(row => {
    const size = row.size;
    cursor += row.gap;
    const step = size * row.spacing;
    const baseline = cursor + size * (row.spacing / 2 + 0.34);
    const at = x + textInset.x;
    if (row.mark) extras.push(`<text x="${at + row.mark.start}" y="${baseline}" text-anchor="end" fill="${ink}" font-size="${row.mark.size}" font-family="${row.mark.family}">${row.mark.text}</text>`);
    if (row.task) {
      const { size: unit, start: from, checked } = row.task;
      extras.push(taskBox(at + from + 0.2 * unit, cursor + 0.22 * unit, unit, ink, checked));
    }
    if (row.quote !== undefined) extras.push(`<rect x="${at + row.quote}" y="${cursor}" width="3" height="${step}" fill="${ink}" fill-opacity="0.38"/>`);
    cursor += step;
    return `<tspan x="${start ? at + row.indent : x}" y="${baseline}">${row.spans.join("")}</tspan>`;
  });
  const drawn = `${tab}<text xml:space="preserve" text-anchor="${start ? "start" : "middle"}" fill="${ink}">${spans.join("")}</text>${extras.join("")}`;
  const svg = clipped ? `<g><title>${escapeText(text)}</title>${drawn}</g>` : drawn;
  return { svg, left, top, width, height };
}

function outline(node: BoardNode, fill: string | undefined, depth?: number) {
  const { x, y, width, height } = node;
  const cx = x + width / 2, cy = y + height / 2;
  const id = `hatch-${stableId(node.id)}`;
  const authored = node.appearance || node.type === "text" ? paintMarkup(shapePaint(node, id, wire), id) : undefined;
  const paint = authored?.attrs ?? (depth === undefined ? `fill="${fill ?? "#fff"}" stroke="${wire}" stroke-width="2"`
    : `fill="${fill ?? "#222833"}" fill-opacity="${0.05 / (1 + depth * 0.5)}" stroke="#8d969f" stroke-width="1.25"`);
  const defs = authored?.defs ?? "";
  switch (node.type) {
    case "path": {
      const pathPaint = authored?.attrs ?? `fill="${node.path!.closed && fill || "none"}" stroke="${node.stroke ?? wire}" stroke-width="2.5"`;
      return `${defs}<path d="${pathMarkup(node)}" ${pathPaint} stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    case "symbol": {
      const asset = shapeAsset(node);
      // Keep a newer library's symbol visible, with its label or ID inside.
      if (!asset) return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" ${paint} stroke-dasharray="6 5"/>`;
      const ink = authored ? appearanceInk(node, "#ffffff") === "#fff" ? "#ffffff" : "#414e5b" : detailInk(fill);
      return `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${asset.frame.join(" ")}" preserveAspectRatio="none" overflow="visible" ${paint} color="${ink}" stroke-linecap="round">${defs}${asset.art}</svg>`;
    }
    case "ellipse": return `${defs}<ellipse cx="${cx}" cy="${cy}" rx="${width / 2}" ry="${height / 2}" ${paint} stroke-linecap="round"/>`;
    case "diamond": return `${defs}<polygon points="${cx},${y} ${x + width},${cy} ${cx},${y + height} ${x},${cy}" ${paint} stroke-linecap="round"/>`;
    case "link": case "section": case "box": case "text":
      return `${defs}<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${node.type === "text" ? 6 : 8}" ${paint} stroke-linecap="round"/>`;
    default: throw new Error("Unsupported shape in SVG export.");
  }
}

// A collapsed panel is its title bar, and says what it holds.
function titleBar({ x, y, width, height }: BoardNode, title: string, note: string) {
  const text = (value: string, at: number, extra: string) =>
    `<text xml:space="preserve" x="${at}" y="${y + height / 2 + 4}" font-family="${fonts.Simple}" fill="#5f6670" ${extra}>${escapeText(value)}</text>`;
  const room = Math.max(1, Math.floor((width - 24 - note.length * 6) / 7.5)), name = svgLabel(title);
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" fill="#ffffff" stroke="${wire}" stroke-width="1.25"/>` +
    text(name.length > room ? name.slice(0, Math.max(1, room - 1)) + "…" : name, x + 12, 'font-size="12" font-weight="600"') +
    text(note, x + width - 12, 'font-size="11" text-anchor="end"');
}

// A code panel as a picture: its title, language and the source that fits. What doesn't fit is
// counted in the panel rather than silently left out. URLs are redacted as in other pictures.
function codePicture(node: BoardNode) {
  const { x, y, width, height } = node;
  const lines = svgLabel(node.source ?? "").split(/\r\n?|\n/).map(line => line.replaceAll("\t", "    "));
  if (lines.length > 1 && !lines.at(-1)) lines.pop();
  if (node.collapsed !== undefined) return titleBar(node, node.label || "Code", `${languageNames[node.language!]} · ${lines.length} ${lines.length === 1 ? "line" : "lines"} collapsed`);
  // A clean panel has no title bar, in the picture as on the board.
  const head = node.clean ? 0 : 34, line = 19, size = 12.5;
  const room = Math.max(1, Math.floor((height - head - 10) / line));
  const cut = lines.length > room;
  const shown = lines.slice(0, cut ? room - 1 : room);
  const columns = Math.max(1, Math.floor((width - 24) / (size * 0.6)));
  const hidden = lines.length - shown.length;
  const note = [hidden && `${hidden} more ${hidden === 1 ? "line" : "lines"}`,
    shown.some(text => text.length > columns) && "long lines cut off"].filter(Boolean).join(", ");
  const clip = `code-${stableId(node.id)}`;
  const text = (value: string, at: number, extra: string, left = x + 12) =>
    `<text xml:space="preserve" x="${left}" y="${at}" ${extra}>${escapeText(value)}</text>`;
  const mono = `font-family="${fonts.Technical}" font-size="${size}" fill="#222833"`;
  const caption = `font-family="${fonts.Simple}" fill="#5f6670"`;
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" fill="#ffffff" stroke="${wire}" stroke-width="1.25"/>` +
    `<clipPath id="${clip}"><rect x="${x + 1}" y="${y + 1}" width="${width - 2}" height="${height - 2}"/></clipPath><g clip-path="url(#${clip})">` +
    (node.clean ? "" : `<path d="M${x} ${y + head}H${x + width}" stroke="#d3dae0"/>` +
      text(svgLabel(node.label || "Code"), y + 22, `${caption} font-size="12" font-weight="600"`) +
      text(languageNames[node.language!], y + 22, `${caption} font-size="11" text-anchor="end"`, x + width - 12)) +
    shown.map((value, i) => text(value.slice(0, columns + 1), y + head + 17 + i * line, mono)).join("") +
    (note ? text(`… ${note}`, y + height - 8, `${caption} font-size="11" font-style="italic"`) : "") + "</g>";
}

// A floating note in the view it shows. A document draws the lines that fit and counts the rest.
function notePicture(node: BoardNode, noteLines?: (source: string) => NoteLine[]) {
  const { x, y, width, height } = node, title = svgLabel(noteName(node));
  const card = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" fill="#ffffff" stroke="${wire}" stroke-width="1.25"/>`;
  const glyph = (left: number, top: number) =>
    `<path d="M${left} ${top}h16v11l-5 5h-11zM${left + 16} ${top + 11}h-5v5M${left + 3.5} ${top + 5}h9M${left + 3.5} ${top + 9}h5" fill="none" stroke="#5f6670" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (node.view === "icon") return `<title>${escapeText(title)}</title>${card}${glyph(x + 12, y + 12)}`;
  const text = (value: string, left: number, top: number, extra: string) =>
    `<text xml:space="preserve" x="${left}" y="${top}" font-family="${fonts.Simple}" fill="#222833" ${extra}>${escapeText(value)}</text>`;
  const cut = (value: string, room: number) => {
    const [first, ...rest] = wrapText(value, room, true);
    return rest.length ? `${first}…` : first;
  };
  if (node.view === "title") return card + glyph(x + 12, y + 12) + text(cut(title, width - 60), x + 38, y + 24.5, 'font-size="13" font-weight="600"');
  const lines = noteLines!((node.notes ?? "").slice(0, 64 * 1024)).flatMap(line => {
    const value = svgLabel(line.text);
    // Blank lines of a code block keep their place, as they do on the board.
    return wrapText(value, width - 32 - line.indent, line.heading)
      .map((value, i) => ({ ...line, value, marker: i ? undefined : line.marker }))
      .filter(row => row.value || row.marker || row.code);
  });
  const room = Math.max(1, Math.floor((height - 20) / 20)), over = lines.length > room;
  const shown = lines.slice(0, over ? Math.max(1, room - 1) : room), hidden = lines.length - shown.length;
  const clip = `note-${stableId(node.id)}`;
  const row = ({ value, indent, quotes, heading, code, marker }: typeof lines[number], i: number) => {
    const left = x + 16 + indent, base = y + 26 + i * 20;
    const bars = quotes.map(at => `<rect x="${x + 16 + at}" y="${base - 14}" width="3" height="20" fill="#8d969f"/>`).join("");
    const mark = !marker ? "" : marker.type === "task" ? taskBox(left - 18, base - 11, 13, "#222833", marker.checked)
      : text(marker.text, left - 6, base, 'font-size="13" text-anchor="end"');
    const look = `font-size="13"${heading ? ' font-weight="600"' : ""}${quotes.length ? ' fill-opacity="0.72"' : ""}`;
    const words = text(value, left, base, look);
    return bars + mark + (code ? words.replace(fonts.Simple, fonts.Technical) : words);
  };
  return `${card}<clipPath id="${clip}"><rect x="${x + 1}" y="${y + 1}" width="${width - 2}" height="${height - 2}" rx="7"/></clipPath><g clip-path="url(#${clip})">` +
    (lines.length ? "" : text("Empty note", x + 16, y + 26, 'font-size="13" font-style="italic"')) +
    shown.map(row).join("") +
    (hidden ? text(`… ${hidden} more ${hidden === 1 ? "line" : "lines"}`, x + 16, y + height - 9, 'font-size="11" font-style="italic"') : "") + "</g>";
}

// The Table view as a picture. It draws the same layout the board shows, so every cell is there in full.
function tableViewPicture(node: BoardNode) {
  const { x, y, width, height, header, tableStyle } = node, cells = node.cells!;
  const layout = fitTable({ cells, header, width, tableStyle });
  const { columns, rows, lefts, tops, padX, padY } = layout, look = tableStyle?.look ?? "grid";
  const rule = "#d3dae0", edge = "#8d969f", clip = `table-${stableId(node.id)}`;
  const left = x + tableType.border, top = y + tableType.border, right = x + width - tableType.border;
  let svg = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" fill="#ffffff"${look === "minimal" ? "" : ` stroke="${wire}" stroke-width="1.25"`}/>` +
    `<clipPath id="${clip}"><rect x="${left}" y="${top}" width="${width - 2}" height="${height - 2}" rx="7"/></clipPath><g clip-path="url(#${clip})">`;
  if (look === "banded") rows.forEach((size, r) => {
    if (isBand(r, !!header)) svg += `<rect x="${left}" y="${top + tops[r]}" width="${width - 2}" height="${size}" fill="#f4f6f8"/>`;
  });
  if (header && look !== "minimal") svg += `<rect x="${left}" y="${top}" width="${width - 2}" height="${rows[0]}" fill="${look === "banded" ? "#dfe4ea" : "#eef1f4"}"/>`;
  // Rules sit on the last pixel of their row or column, as on the board.
  rows.forEach((size, r) => {
    const heading = !!header && r === 0, at = top + tops[r] + size - 0.5;
    if (r === rows.length - 1 || look === "banded" || (look === "minimal" && !heading)) return;
    svg += `<path d="M${left} ${at}H${right}" stroke="${heading ? edge : rule}"/>`;
  });
  if (look === "grid") columns.slice(0, -1).forEach((size, c) => {
    const at = left + lefts[c] + size - 0.5;
    svg += `<path d="M${at} ${top}V${y + height - 1}" stroke="${rule}"/>`;
  });
  cells.forEach((row, r) => row.forEach((value, c) => {
    if (!value) return;
    const heavy = !!header && r === 0, shown = svgLabel(value), align = tableStyle?.align?.[c] ?? "left";
    // Redact first, then break the lines, so a wrapped address never survives in pieces.
    const lines = shown === value ? layout.lines[r][c] : wrapText(shown, columns[c] - padX * 2 - tableType.rule, heavy);
    const inner = columns[c] - tableType.rule;
    const at = left + lefts[c] + (align === "center" ? inner / 2 : align === "right" ? inner - padX : padX);
    const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
    svg += `<text xml:space="preserve" text-anchor="${anchor}" font-family="${fonts.Simple}" font-size="${tableType.size}" fill="#222833"${heavy ? ' font-weight="600"' : ""}>` +
      lines.map((line, i) => `<tspan x="${at}" y="${top + tops[r] + padY + i * tableType.line + 13.5}">${escapeText(line)}</tspan>`).join("") + "</text>";
  }));
  return svg + "</g>";
}

// A Sheet as a picture: the cells that fit whole, a shaded header row, and a count of the rest. Long
// cells are cut with an ellipsis. The graph JSON and section Markdown carry every cell in full.
function tablePicture(node: BoardNode) {
  const { x, y, width, height } = node, cells = node.cells!, { column, row } = tableMetrics;
  const columns = cells[0].length;
  if (isTableView(node)) return tableViewPicture(node);
  if (node.collapsed !== undefined) return titleBar(node, node.label || tableName(node), `${cells.length} × ${columns} collapsed`);
  const across = Math.max(1, Math.min(columns, Math.floor((width - 2) / column)));
  let down = Math.max(1, Math.min(cells.length, Math.floor((height - 2) / row)));
  const cut = across < columns || down < cells.length;
  // Leave a line for the note, and drop a row if that is what it takes.
  if (cut && down * row + 18 > height - 2 && down > 1) down--;
  const hiddenRows = cells.length - down, hiddenColumns = columns - across;
  const clip = `table-${stableId(node.id)}`;
  const mono = `font-family="${fonts.Simple}" font-size="12" fill="#222833"`;
  const per = Math.max(1, Math.floor((column - 16) / 6.6));
  const fit = (value: string) => {
    const [first, ...rest] = svgLabel(value).split(/\r\n?|\n/);
    const line = first.replaceAll("\t", " ");
    return line.length > per || rest.length ? line.slice(0, Math.max(1, per - 1)) + "…" : line;
  };
  let svg = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" fill="#ffffff" stroke="${wire}" stroke-width="1.25"/>` +
    `<clipPath id="${clip}"><rect x="${x + 1}" y="${y + 1}" width="${width - 2}" height="${height - 2}" rx="7"/></clipPath><g clip-path="url(#${clip})">`;
  if (node.header) svg += `<rect x="${x}" y="${y}" width="${width}" height="${row}" fill="#eef1f4"/>`;
  for (let c = 1; c < across; c++) svg += `<path d="M${x + c * column} ${y}V${y + down * row}" stroke="#d3dae0"/>`;
  for (let r = 0; r < down; r++) {
    const top = y + r * row;
    if (r) svg += `<path d="M${x} ${top}H${x + width}" stroke="#d3dae0"/>`;
    for (let c = 0; c < across; c++) {
      if (!cells[r][c]) continue;
      svg += `<text xml:space="preserve" x="${x + c * column + 8}" y="${top + row / 2 + 4}" ${mono}${node.header && !r ? ' font-weight="700"' : ""}>${escapeText(fit(cells[r][c]))}</text>`;
    }
  }
  if (cut) {
    const note = [hiddenRows && `${hiddenRows} more ${hiddenRows === 1 ? "row" : "rows"}`,
      hiddenColumns && `${hiddenColumns} more ${hiddenColumns === 1 ? "column" : "columns"}`].filter(Boolean).join(", ");
    svg += `<text x="${x + 8}" y="${y + height - 7}" font-family="${fonts.Simple}" font-size="11" font-style="italic" fill="#5f6670">… ${note}</text>`;
  }
  return svg + "</g>";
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

// Keep section export's authored crop, except where it would slice the outline of
// a contained shape touching the edge. Explicit padding is applied after this.
export function sectionExportFrame(board: Board, section: BoardNode) {
  const { x, y, width, height } = section;
  const ids = subtree(board, section.id);
  let left = x, top = y, right = x + width, bottom = y + height;
  for (const node of board.nodes) {
    if (!ids.has(node.id)) continue;
    const outset = frameOutset(node);
    if (!outset || node.x < x || node.y < y || node.x + node.width > x + width || node.y + node.height > y + height) continue;
    left = Math.min(left, node.x - outset); top = Math.min(top, node.y - outset);
    right = Math.max(right, node.x + node.width + outset); bottom = Math.max(bottom, node.y + node.height + outset);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export async function exportSvg(board: Board, sectionId?: string, options: ExportOptions = {}): Promise<string> {
  const ids = sectionId === undefined ? undefined : subtree(board, sectionId);
  const bounds = sectionBounds(board, sectionId, ids);
  const nodes = ids ? board.nodes.filter(node => ids.has(node.id)) : board.nodes;
  const byId = new Map(board.nodes.map(node => [node.id, node]));
  const section = sectionId === undefined ? undefined : byId.get(sectionId);
  const depths = sectionDepths(board.nodes);
  const drawings = new Map(board.customDrawings?.map(drawing => [drawing.id, drawing]));
  const context = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  let left = bounds.x, top = bounds.y, right = left + bounds.width, bottom = top + bounds.height;
  function label(item: BoardNode | BoardEdge, x: number, y: number, fill?: string, ink?: string, hung?: boolean, clip?: boolean) {
    const box = caption(item, context, x, y, fill, ink, hung, clip);
    left = Math.min(left, box.left);
    top = Math.min(top, box.top);
    right = Math.max(right, box.left + box.width);
    bottom = Math.max(bottom, box.top + box.height);
    return box.svg;
  }

  // A picture keeps a whole section title unless it would run under an item or out of its section.
  function sectionTitle(node: BoardNode, fill?: string) {
    const box = caption(node, context, node.x, node.y, fill);
    const right = box.left + box.width, bottom = box.top + box.height;
    const hidden = bottom > node.y + node.height || nodes.some(other => other !== node &&
      (other.type !== "section" || depths.get(other.id)! > depths.get(node.id)!) &&
      other.x < right && other.x + other.width > box.left && other.y < bottom && other.y + other.height > box.top);
    return label(node, node.x, node.y, fill, undefined, false, hidden);
  }

  function symbolLabel(node: BoardNode, fill?: string, ink?: string) {
    const { x, y, width, height } = node;
    const asset = shapeAsset(node), area = labelArea(node);
    if (!node.label && asset) return "";
    if (isIcon(asset)) {
      // Above the lines, like a connector's label.
      const caption = label(node, x + width / 2, y + height - 2);
      if (appearanceFor(node).opacity !== 100) return caption;
      labels.push(`<g id="label-${stableId(node.id)}">${caption}</g>`);
      return "";
    }
    if (area) return label(node, x + (area.x + area.width / 2) * width,
      y + (area.y + (area.top ? 0 : area.height / 2)) * height, area.canvas ? undefined : fill, area.canvas ? undefined : ink);
    return label(node.label ? node : { ...node, label: node.symbol! }, x + width / 2, y + height / 2, fill, ink);
  }

  const sections: { depth: number; svg: string }[] = [];
  const shapes: string[] = [], paths: string[] = [], threads: string[] = [], pins: string[] = [], labels: string[] = [];
  const images = new Map<string, string>();
  // Load the Markdown reader only for a picture that shows a note's text, as the board does for its cards.
  const noteLines = nodes.some(node => node.type === "note" && node.view === "document")
    ? (await import("./note-lines.ts")).noteLines : undefined;
  // One definition per color and thickness. Unstyled connectors share the original arrow.
  const arrows = new Map<string, string>();
  for (const node of nodes) {
    const { x, y, width, height, assetId } = node;
    const depth = depths.get(node.id);
    const outset = frameOutset(node);
    left = Math.min(left, x - outset); top = Math.min(top, y - outset);
    right = Math.max(right, x + width + outset); bottom = Math.max(bottom, y + height + outset);
    let content: string;
    if (node.type === "image" && assetId) {
      if (!images.has(assetId)) {
        try {
          images.set(assetId, await embeddedPng(assetId, options.loadImage));
        } catch (error) {
          if (!options.placeholderImages) throw error;
          images.set(assetId, "");
        }
      }
      const href = images.get(assetId)!;
      content = href ? picture(node, href)
        : `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#e6e9ec" stroke="#aab2ba" stroke-width="2" stroke-dasharray="6 4"/>`;
    } else if (node.type === "code") {
      content = codePicture(node);
    } else if (node.type === "table") {
      content = tablePicture(node);
    } else if (node.type === "note") {
      content = notePicture(node, noteLines);
    } else if (node.type === "drawing") {
      const drawing = drawings.get(node.drawingId!);
      if (!drawing) throw new Error("Missing custom drawing for SVG export.");
      content = `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="0 0 ${drawing.width} ${drawing.height}" stroke-linecap="round">${drawingMarkup(drawing, svgLabel, `drawing-${stableId(node.id)}`)}</svg>`;
    } else {
      const fill = /^#[a-f\d]{6}$/i.test(node.fill ?? "") ? node.fill : undefined;
      const host = node.labelFor ? byId.get(node.labelFor) : undefined;
      const ink = host ? labelInkOf(node, host) : node.appearance || node.type === "text" ? appearanceInk(node, "#ffffff") : undefined;
      content = outline(node, fill, depth);
      if (depth !== undefined) content += sectionTitle(node, fill);
      else if (node.type === "symbol") content += symbolLabel(node, fill, ink);
      else if (host && !node.blocks) {
        // An icon's label hangs from its top edge on a patch of paper, as its fixed label does.
        const hung = isIcon(shapeAsset(host));
        content += label(node, x + width / 2, hung ? y : y + height / 2, undefined, ink, hung);
      }
      else if (node.type === "text") content += label(node, x, y, fill, ink);
      else if (node.label) content += label(node, x + width / 2, y + height / 2, fill, ink);
    }
    const opacity = appearanceFor(node).opacity;
    const svg = `<g id="node-${stableId(node.id)}"${opacity === 100 ? "" : ` opacity="${opacity / 100}"`}>${content}</g>`;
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
    } else if (isStyled(edge)) {
      const line = lineAttributes(edge, wire);
      if (line.marker) arrows.set(line.id, line.marker);
      paths.push(`<path id="edge-${id}" d="${path.d}" fill="none"${line.attributes}/>`);
    } else paths.push(`<path id="edge-${id}" d="${path.d}" fill="none" stroke="${wire}" stroke-width="2" marker-end="url(#arrow)"/>`);
    if (edge.label) labels.push(`<g id="label-${id}">${label(edge, path.x, path.y)}</g>`);
  }
  const width = right - left + 16, height = bottom - top + 16;
  if (!Number.isFinite(width + height)) throw new Error("Diagram is too large to export.");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="${left - 8} ${top - 8} ${width} ${height}" stroke-linejoin="round">`,
    `<defs><marker id="arrow" refX="8" refY="5" markerWidth="10" markerHeight="10" orient="auto" markerUnits="userSpaceOnUse"><path d="M1 1 L8 5 L1 9" stroke="${wire}" fill="none" stroke-width="2" stroke-linecap="round"/></marker>${[...arrows.values()].join("")}</defs>`,
    ...sections.sort((a, b) => a.depth - b.depth).map(section => section.svg), ...paths, ...shapes, ...threads, ...pins, ...labels, "</svg>",
  ].join("\n");
}
