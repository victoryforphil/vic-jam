import { useLayoutEffect } from "react";
import "./selection-tools.css";

const tools = ":scope > :is(.formatting, .colors, .link-actions, .image-actions, .align-actions), :scope > .inline-tools > .surface";
const docked = ".tools, .compact-tools, .zoom, .undo, .text-hint";
const spacing = 6;
const held = new WeakMap<HTMLElement, { at: string; x: number }>();

// Screen pixels throughout: the board zooms, the tools do not.
function place(root: HTMLElement) {
  const shapes = root.querySelectorAll<HTMLElement>(".canvas .shape.selected");
  // Connectors select no shape and keep their own placement.
  const bars = Array.from(root.querySelectorAll<HTMLElement>(tools)).filter(bar => bar.offsetHeight);
  if (!shapes.length || !bars.length) return;
  const origin = root.getBoundingClientRect();
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity, ceiling = Infinity;
  for (const shape of shapes) {
    const box = shape.getBoundingClientRect();
    const frame = shape.querySelector(".image-frame")?.getBoundingClientRect();
    const zoom = box.width / shape.offsetWidth;
    left = Math.min(left, box.left - origin.left);
    right = Math.max(right, box.right - origin.left);
    top = Math.min(top, box.top - origin.top);
    bottom = Math.max(bottom, box.bottom - origin.top);
    // Clear the ports, which zoom with the board, and the frame an image can gain.
    ceiling = Math.min(ceiling, box.top - origin.top - Math.max(36, 25 * zoom + 8),
      frame ? frame.top - origin.top - 18 : Infinity);
  }
  const notes = root.querySelector(".notes")?.getBoundingClientRect();
  const sheet = notes && notes.width >= origin.width - 1;
  const across = notes && !sheet ? notes.left - origin.left : origin.width;
  const end = sheet ? notes.top - origin.top : origin.height;
  const header = root.querySelector(".filebar")?.getBoundingClientRect().bottom ?? origin.top;
  let width = Math.max(...bars.map(bar => bar.offsetWidth));
  let height = bars.reduce((sum, bar) => sum + bar.offsetHeight + spacing, -spacing);
  const clamp = (x: number, size: number) => Math.max(size / 2 + 6, Math.min(across - size / 2 - 6, x));
  const floor = (x: number) => Array.from(root.querySelectorAll(docked), item => item.getBoundingClientRect())
    .filter(box => box.width && box.right > origin.left + x - width / 2 && box.left < origin.left + x + width / 2)
    .reduce((least, box) => Math.min(least, box.top - origin.top), end) - 8;

  let x = clamp((left + right) / 2, width);
  let y = ceiling - height;
  let inline = false;
  // Other sections keep their title rows and Notes actions.
  const covers = Array.from(root.querySelectorAll(".canvas .shape:not(.selected) > .section-title"),
    title => title.getBoundingClientRect()).some(box =>
    box.right > origin.left + x - width / 2 && box.left < origin.left + x + width / 2 &&
    box.bottom > origin.top + y && box.top < origin.top + y + height);
  // Without room above, take a second row just over the bottom dock.
  if (covers || y < header - origin.top + 8 || y + height > floor(x)) {
    const row = bars.reduce((sum, bar) => sum + bar.offsetWidth + spacing, -spacing);
    inline = row <= across - 12;
    if (inline) {
      width = row;
      height = Math.max(...bars.map(bar => bar.offsetHeight));
    }
    x = clamp(across / 2, width);
    y = floor(x) - height;
  }
  const offscreen = right < 0 || left > across || bottom < 0 || top > end;
  const at = `${Math.round(left)},${Math.round(top)}`;
  let edge = x - width / 2;
  for (const bar of bars) {
    const size = bar.offsetWidth;
    const last = held.get(bar);
    // A format change can widen the item. Keep a bar in use under the pointer.
    const busy = bar.matches(":hover") || bar.querySelector("[aria-expanded=true], :popover-open");
    const center = inline ? edge + size / 2 : clamp(busy && last?.at === at ? last.x : x, size);
    const barTop = inline ? y + height - bar.offsetHeight : y;
    held.set(bar, { at, x: center });
    bar.style.left = `${center}px`;
    bar.style.top = `${barTop}px`;
    bar.style.visibility = offscreen && !bar.contains(document.activeElement) ? "hidden" : "";
    if (bar.querySelector(".font-control")) aimFontMenu(bar, center - size / 2, barTop, across, origin.height);
    edge += size + spacing;
    if (!inline) y += bar.offsetHeight + spacing;
  }
}

// The font menu opens beside the bar when it can, so the item being previewed stays visible.
function aimFontMenu(bar: HTMLElement, left: number, top: number, across: number, down: number) {
  const size = bar.offsetWidth;
  const width = Math.min(318, innerWidth * .95);
  const side = left >= width + 16 ? "left" : across - left - size >= width + 16 ? "right" : "stack";
  const beside = side !== "stack";
  const above = (beside ? top + bar.offsetHeight : top - 12) - 8;
  const below = down - (beside ? top : top + bar.offsetHeight + 12) - 8;
  const up = beside ? below < Math.min(440, above) : above >= Math.min(300, below);
  const x = side === "left" ? -width - 8 : side === "right" ? size + 8
    : Math.max(8, Math.min(left, across - width - 8)) - left;
  bar.dataset.menu = `${side} ${up ? "up" : "down"}`;
  bar.style.setProperty("--menu-x", `${x}px`);
  bar.style.setProperty("--menu-room", `${up ? above : below}px`);
}

/** Places the tools for the selected items just above them, after every render of the caller. */
export function useSelectionTools(root: () => HTMLElement | null | undefined) {
  useLayoutEffect(() => {
    const board = root();
    if (!board) return;
    const update = () => place(board);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(board);
    board.querySelectorAll(`${tools}, .canvas .shape.selected, .notes`).forEach(item => observer.observe(item));
    return () => observer.disconnect();
  });
}
