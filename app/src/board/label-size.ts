import type { BoardNode } from "./model";
import { lineElements, runSpan } from "./label-state";
import { isIcon, labelArea, shapeAsset } from "./shapes";
import { resized, type Corner } from "./resize";
import { textInset, textLineHeight, textMinHeight } from "./text-box";
import type { Point } from "./model";

// Measure only on a formatting or label commit. Keep existing bounds whenever
// the text fits, and grow around the center in the same undo operation.
export function spaceForLabel(node: BoardNode) {
  if (node.type === "text") return { height: textHeight(node) };
  // An icon's label hangs below it, free to grow.
  if (node.type === "section" || isIcon(shapeAsset(node)) || (!node.fontSize && !node.typeface && !node.runs)) return {};
  const size = node.runs?.reduce((max, run) => Math.max(max, run.fontSize ?? 16), 16) ?? node.fontSize ?? 16;
  const sample = labelSample(node);
  const area = labelArea(node);
  const inset = area ? 1 - area.width : node.type === "diamond" ? 0.28 : 0;
  let width = Math.max(node.width, Math.ceil((size * 1.6 + 22) / (1 - inset)));
  Object.assign(sample.style, {
    width: width * (1 - inset) + "px", padding: inset ? "0" : "7px 11px",
  });
  document.body.append(sample);
  let height = Math.max(node.height, area ? Math.ceil(sample.offsetHeight / area.height) : sample.offsetHeight + Math.ceil(width * inset));
  if (shapeAsset(node)?.resize === "proportional") width = height = Math.max(width, height);
  sample.remove();
  return { width, height, x: node.x - (width - node.width) / 2, y: node.y - (height - node.height) / 2 };
}

export function resizeWithLabel(node: BoardNode, delta: Point, corner: Corner) {
  const next = resized(node, delta, corner);
  if (node.type !== "text" || node.width === next.width) return next;
  const height = textHeight({ ...node, width: next.width });
  return { ...next, height, y: corner.startsWith("n") ? node.y + node.height - height : node.y };
}

export function textHeight(node: BoardNode) {
  // Empty lines and empty tasks still take room while they are being typed.
  if (!node.label.trim() && !node.blocks && !node.label.includes("\n")) return textMinHeight;
  const sample = labelSample(node);
  Object.assign(sample.style, { display: "block", width: node.width + "px",
    padding: `${textInset.y}px ${textInset.x}px`, lineHeight: String(textLineHeight) });
  // Preserve the last empty line, which plain pre-wrapped DOM text otherwise collapses.
  if (node.label.endsWith("\n") && !node.blocks) sample.append("\u200b");
  document.body.append(sample);
  const height = Math.max(textMinHeight, sample.offsetHeight);
  sample.remove();
  return height;
}

function labelSample(node: BoardNode) {
  const sample = document.createElement("div");
  sample.className = "caption";
  sample.dataset.typeface = node.typeface ?? "Simple";
  sample.dataset.format = node.marks?.join(" ") ?? "";
  if (node.blocks) sample.append(...lineElements(node));
  else if (node.runs) {
    const line = document.createElement("div");
    for (const run of node.runs) {
      const span = runSpan(run);
      span.textContent = run.text;
      line.append(span);
    }
    sample.append(line);
  } else sample.textContent = node.label || "M";
  Object.assign(sample.style, {
    position: "fixed", visibility: "hidden", height: "auto",
    fontSize: (node.fontSize ?? 16) + "px", fontWeight: node.marks?.includes("Bold") ? "700" : "500",
    lineHeight: "1.35",
  });
  return sample;
}
