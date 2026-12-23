import { labelMarks, safeLink, type Label, type LabelMark, type LabelRun } from "./model.ts";
import { labelRuns, packLabel } from "./runs.ts";

// Structure for standalone text boxes. The label stays plain text with one "\n" between lines. A line is
// a paragraph unless `blocks` names it, so old text boxes and plain readers lose nothing.
export const blockTypes = ["heading", "bullet", "number", "quote", "task"] as const;
export type BlockType = typeof blockTypes[number];
export const maxHeading = 3;
export const maxListDepth = 3;

export interface TextBlock {
  /** Zero-based line of the label. Lines are separated by "\n". */
  line: number;
  type: BlockType;
  /** Heading 1 to 3, or list depth 0 to 3. Quotes have none. */
  level?: number;
  /** A finished task. Absent means unchecked, and no other type has it. */
  checked?: true;
}

/** What one line is. A paragraph is the absence of a block. */
export type LineKind = Pick<TextBlock, "type" | "level" | "checked"> | undefined;

/** Bullets, numbers and tasks. They nest, continue on Enter and step out the same way. */
export const isList = (kind: LineKind): kind is NonNullable<LineKind> & { type: "bullet" | "number" | "task" } =>
  kind?.type === "bullet" || kind?.type === "number" || kind?.type === "task";

export const headingScale: Record<number, number> = { 1: 1.6, 2: 1.3, 3: 1.12 };

export function readBlocks(value: unknown, label: string, path: string): TextBlock[] | undefined {
  if (value === undefined) return;
  const lines = label.split("\n").length;
  if (!Array.isArray(value) || !value.length || value.length > lines) throw new Error(`${path} needs one entry per structured line`);
  let previous = -1;
  return Array.from(value, (entry, index) => {
    const at = `${path}[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`${at} must be an object`);
    for (const key of Object.keys(entry)) if (!["line", "type", "level", "checked"].includes(key)) throw new Error(`Unsupported field ${at}.${key}`);
    const { line, type, level, checked } = entry as Record<string, unknown>;
    if (typeof line !== "number" || !Number.isInteger(line) || line <= previous || line >= lines) {
      throw new Error(`${at}.line must be an increasing line of the label`);
    }
    previous = line;
    if (!blockTypes.includes(type as BlockType)) throw new Error(`${at}.type must be one of ${blockTypes.join(", ")}`);
    const block: TextBlock = { line, type: type as BlockType };
    if (checked !== undefined && (type !== "task" || typeof checked !== "boolean")) throw new Error(`${at}.checked must be a boolean on a task`);
    if (type === "quote") {
      if (level !== undefined) throw new Error(`${at}.level does not apply to a quote`);
      return block;
    }
    const [min, max] = type === "heading" ? [1, maxHeading] : [0, maxListDepth];
    if (typeof level !== "number" || !Number.isInteger(level) || level < min || level > max) {
      throw new Error(`${at}.level must be an integer from ${min} to ${max}`);
    }
    return { ...block, level, ...(checked === true && { checked }) };
  });
}

export function lineKinds(label: string, blocks?: readonly TextBlock[]): LineKind[] {
  const kinds: LineKind[] = Array.from({ length: label.split("\n").length });
  for (const { line, type, level, checked } of blocks ?? []) kinds[line] = { type, level, ...(checked && { checked }) };
  return kinds;
}

/** The stored form of the structure of every line. Undefined when every line is a paragraph. */
export function blocksOf(kinds: readonly LineKind[]): TextBlock[] | undefined {
  const blocks = kinds.flatMap((kind, line): TextBlock[] =>
    kind ? [{ line, type: kind.type, ...(kind.level !== undefined && { level: kind.level }), ...(kind.checked && { checked: kind.checked }) }] : []);
  return blocks.length ? blocks : undefined;
}

/** Item numbers per line. An item continues its list until something at the same or a shallower level interrupts it. */
export function listNumbers(kinds: readonly LineKind[]): (number | undefined)[] {
  let counters: number[] = [];
  return kinds.map(kind => {
    if (kind?.type === "number") {
      const depth = kind.level ?? 0;
      counters = counters.slice(0, depth + 1);
      counters[depth] = (counters[depth] ?? 0) + 1;
      return counters[depth];
    }
    counters = isList(kind) ? counters.slice(0, kind.level ?? 0) : [];
    return undefined;
  });
}

export function lineAttributes(kind: LineKind, number?: number) {
  return {
    className: "text-line",
    "data-block": kind?.type,
    "data-level": kind?.level,
    "data-checked": kind?.checked,
    "data-n": number,
    style: kind?.type === "heading" ? { "--text-scale": headingScale[kind.level ?? 1] } as Record<string, number> : undefined,
  };
}

/** Check or clear one task line. The text and every other line stay as they are. */
export function toggleTask(blocks: readonly TextBlock[], line: number): TextBlock[] {
  return blocks.map(block => block.line !== line || block.type !== "task" ? block
    : { line, type: block.type, level: block.level, ...(!block.checked && { checked: true as const }) });
}

export function sameStyle(a: Omit<LabelRun, "text">, b: Omit<LabelRun, "text">) {
  return a.typeface === b.typeface && a.fontSize === b.fontSize && !a.code === !b.code && a.href === b.href &&
    (a.marks ?? []).join() === (b.marks ?? []).join();
}

/** Join lines of runs with "\n", folding each break into the run it ends. */
export function joinLines(lines: readonly (readonly LabelRun[])[]): LabelRun[] {
  const result: LabelRun[] = [];
  function push(run: LabelRun) {
    const last = result.at(-1);
    if (last && sameStyle(last, run)) result[result.length - 1] = { ...last, text: last.text + run.text };
    else result.push(run);
  }
  lines.forEach((line, index) => {
    for (const run of line) if (run.text) push(run);
    if (index < lines.length - 1) {
      const last = line.at(-1);
      push(last ? { ...last, text: "\n" } : { text: "\n" });
    }
  });
  return result.length ? result : [{ text: "" }];
}

/** The runs of each line, split at "\n". An empty line has no runs. */
export function splitLines(runs: readonly LabelRun[]): LabelRun[][] {
  const lines: LabelRun[][] = [[]];
  for (const { text, ...style } of runs) {
    text.split("\n").forEach((part, index) => {
      if (index) lines.push([]);
      if (part) lines[lines.length - 1].push({ text: part, ...style });
    });
  }
  return lines;
}

export function structuredLabel(lines: readonly (readonly LabelRun[])[], kinds: readonly LineKind[]): Label & { blocks?: TextBlock[] } {
  return { ...packLabel(joinLines(lines)), blocks: blocksOf(kinds) };
}

// Markdown out. Only what the inline model can say is written: bold, italic, strikethrough, code and links.
function escapeLead(text: string) {
  return text.replace(/^(\s*)([#>+\-*]|\d+[.)])(?=\s|$)/, "$1\\$2");
}

function inlineMarkdown(runs: readonly LabelRun[]) {
  return runs.map(run => {
    const marks = run.marks ?? [];
    let text = run.code ? run.text : run.text.replace(/[\\`*_~[\]]/g, "\\$&");
    if (run.code) {
      const fence = "`".repeat(Math.max(1, ...Array.from(run.text.matchAll(/`+/g), match => match[0].length + 1)));
      text = fence + (/^`|`$/.test(run.text) ? ` ${run.text} ` : run.text) + fence;
    }
    if (marks.includes("Bold")) text = `**${text}**`;
    if (marks.includes("Italic")) text = `*${text}*`;
    if (marks.includes("Strikethrough")) text = `~~${text}~~`;
    return run.href ? `[${text}](${run.href})` : text;
  }).join("");
}

/** Markdown for the text of a box: headings, nested lists, quotes and inline emphasis. */
export function toMarkdown(label: Label & { blocks?: readonly TextBlock[] }): string {
  const lines = splitLines(labelRuns(label));
  const kinds = lineKinds(label.label, label.blocks);
  const numbers = listNumbers(kinds);
  return lines.map((runs, index) => {
    const kind = kinds[index], body = inlineMarkdown(runs);
    switch (kind?.type) {
      case "heading": return `${"#".repeat(kind.level ?? 1)} ${body}`;
      case "bullet": return `${"  ".repeat(kind.level ?? 0)}- ${body}`;
      case "number": return `${"  ".repeat(kind.level ?? 0)}${numbers[index]}. ${body}`;
      case "task": return `${"  ".repeat(kind.level ?? 0)}- [${kind.checked ? "x" : " "}] ${body}`;
      case "quote": return `> ${body}`;
      default: return escapeLead(body);
    }
  }).join("\n");
}

// Markdown in. Deliberately partial: no HTML, images, tables, setext headings or reference links.
// Anything unsupported stays as the literal characters typed or pasted.
function style(marks: Set<LabelMark>, extra: Partial<LabelRun> = {}): Omit<LabelRun, "text"> {
  const ordered = labelMarks.filter(mark => marks.has(mark));
  return { ...(ordered.length && { marks: ordered }), ...extra };
}

export function parseInline(source: string): LabelRun[] {
  const runs: LabelRun[] = [];
  const marks = new Set<LabelMark>();
  let buffer = "";
  const word = /[\p{L}\p{N}]/u;
  let italic: string | undefined;
  function flush() {
    if (!buffer) return;
    const run = { text: buffer, ...style(marks) };
    const last = runs.at(-1);
    if (last && sameStyle(last, run)) last.text += buffer;
    else runs.push(run);
    buffer = "";
  }
  function toggle(mark: LabelMark) {
    flush();
    if (marks.has(mark)) marks.delete(mark);
    else marks.add(mark);
  }
  for (let i = 0; i < source.length;) {
    const rest = source.slice(i), char = source[i], before = source[i - 1] ?? " ";
    if (char === "\\" && /^\\[\\`*_~[\]#>+\-.()]/.test(rest)) { buffer += source[i + 1]; i += 2; continue; }
    if (char === "`") {
      const fence = /^`+/.exec(rest)![0];
      const end = source.indexOf(fence, i + fence.length);
      if (end > i + fence.length) {
        flush();
        const code = source.slice(i + fence.length, end);
        runs.push({ text: /^ .* $/.test(code) && code.trim() ? code.slice(1, -1) : code, ...style(marks), code: true });
        i = end + fence.length;
        continue;
      }
      buffer += fence; i += fence.length; continue;
    }
    if (rest.startsWith("**") && (marks.has("Bold") || (/^\*\*\S/.test(rest) && source.includes("**", i + 2)))) { toggle("Bold"); i += 2; continue; }
    if (rest.startsWith("~~") && (marks.has("Strikethrough") || (/^~~\S/.test(rest) && source.includes("~~", i + 2)))) { toggle("Strikethrough"); i += 2; continue; }
    if ((char === "*" || char === "_") && !rest.startsWith(char + char)) {
      const next = source[i + 1] ?? " ";
      // Underscores inside a word, as in snake_case, stay literal.
      if (italic) {
        if (char === italic && !/\s/.test(before) && (char === "*" || !word.test(next))) { toggle("Italic"); italic = undefined; i++; continue; }
      } else if (!/\s/.test(next) && source.indexOf(char, i + 1) > 0 && (char === "*" || !word.test(before))) {
        toggle("Italic"); italic = char; i++; continue;
      }
    }
    if (char === "[") {
      const link = /^\[([^\]\n]+)\]\(([^()\s]+)\)/.exec(rest);
      if (link && safeLink(link[2])) {
        flush();
        runs.push({ text: link[1], ...style(marks), href: link[2] });
        i += link[0].length;
        continue;
      }
    }
    buffer += char; i++;
  }
  flush();
  return runs;
}

const blockPatterns: [RegExp, (match: RegExpExecArray) => LineKind][] = [
  [/^ {0,3}(#{1,6})[ \t]+(.*)$/, m => ({ type: "heading", level: Math.min(m[1].length, maxHeading) })],
  [/^( *\t*)[-*+][ \t]+\[([ xX])\](?:[ \t]+(.*))?$/, m => ({ type: "task", level: depth(m[1]), ...(m[2] !== " " && { checked: true }) })],
  [/^( *\t*)[-*+][ \t]+(.*)$/, m => ({ type: "bullet", level: depth(m[1]) })],
  [/^( *\t*)\d{1,9}[.)][ \t]+(.*)$/, m => ({ type: "number", level: depth(m[1]) })],
  [/^ {0,3}>[ \t]?(.*)$/, () => ({ type: "quote" })],
];
const depth = (indent: string) => Math.min(maxListDepth, Math.floor((indent.replaceAll("\t", "  ").length) / 2));

/** The line kind a Markdown line starts with, and the rest of the line. */
export function markdownLine(line: string): { kind: LineKind; text: string } {
  for (const [pattern, make] of blockPatterns) {
    const match = pattern.exec(line);
    if (match) return { kind: make(match), text: match.at(-1) ?? "" };
  }
  return { kind: undefined, text: line };
}

/** Pasted Markdown as a text box label. Returns undefined when it has no Markdown, so plain text pastes literally. */
export function fromMarkdown(source: string): (Label & { blocks?: TextBlock[] }) | undefined {
  const rows = source.replace(/\r\n?/g, "\n").split("\n").map(markdownLine);
  const lines = rows.map(row => parseInline(row.text));
  const kinds = rows.map(row => row.kind);
  const plain = rows.every((row, index) => !row.kind && (lines[index].length ? lines[index].length === 1 &&
    !lines[index][0].marks && !lines[index][0].code && !lines[index][0].href && lines[index][0].text === row.text : !row.text));
  if (plain) return;
  return structuredLabel(lines, kinds);
}

/** Increase or decrease the level of a list line, or toggle it between kinds. */
export function setKind(kind: LineKind, next: NonNullable<LineKind> | undefined): LineKind {
  if (!next) return undefined;
  return kind && kind.type === next.type && kind.level === next.level ? undefined : next;
}
