import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { placeBeside, placeOverDock, type Box, type ConnectorSpot, type Placement } from "./connector-placement";
import { useToolPlacement } from "./tool-placement";

const edge = 8;
const fontMenu = { width: 334, height: 340 };

/** The part of the canvas no fixed bar covers. */
function openArea(board: HTMLElement): Box {
  const root = board.closest(".jam")!;
  const origin = board.getBoundingClientRect();
  const area = { left: edge, top: edge, right: board.clientWidth - edge, bottom: board.clientHeight - edge };
  const header = root.querySelector(".filebar")?.getBoundingClientRect();
  if (header) area.top = header.bottom - origin.top + edge;
  for (const bar of root.querySelectorAll(".undo, .compact-tools, .tools, .notes")) {
    const rect = bar.getBoundingClientRect();
    // Notes sit beside a wide canvas and cover the bottom of a narrow one.
    if (rect.left >= origin.left + board.clientWidth || rect.top - origin.top < area.top + 80) continue;
    area.bottom = Math.min(area.bottom, rect.top - origin.top - edge);
  }
  return area;
}

/**
 * Keeps one bar beside the selected connector: the inspector, or the text controls while its label is
 * edited. Both share the last placement, so switching between them swaps the bar in place. A drag
 * forgets it, and the bar returns beside the new line. This device can keep the bar over the tool dock instead.
 */
export function useConnectorBar(canvas: RefObject<HTMLDivElement | null>, id: string | undefined, spot: ConnectorSpot | undefined,
  dragging: boolean) {
  const inspector = useRef<HTMLDivElement>(null);
  const docked = useToolPlacement() === "dock";
  const last = useRef<Placement>(undefined);
  const [side, setSide] = useState<"above" | "below">("above");

  function dock(bar: HTMLElement) {
    const board = canvas.current;
    if (!board || !spot || !id) return () => {};
    const label = board.querySelector(`.edge-label[data-item="${CSS.escape(id)}"]`);
    const place = () => {
      const { width, height } = bar.getBoundingClientRect();
      if (!width) return;
      const origin = board.getBoundingClientRect();
      const text = label?.getBoundingClientRect();
      const area = openArea(board);
      let at = docked ? placeOverDock({ width, height }, area, spot.key) : placeBeside({ width, height }, area, spot, text && {
        left: text.left - origin.left, right: text.right - origin.left, top: text.top - origin.top, bottom: text.bottom - origin.top,
      }, last.current);
      const left = at.center - width / 2;
      // A bar that would cover the save status sits just above it.
      const status = board.closest(".jam")!.querySelector(".compact-status")?.getBoundingClientRect();
      if (status?.width && left < status.right - origin.left && left + width > status.left - origin.left &&
          at.top < status.bottom - origin.top && at.top + height > status.top - origin.top) {
        at = { ...at, top: status.top - origin.top - height - edge };
      }
      last.current = at;
      bar.style.left = `${left}px`;
      bar.style.top = `${at.top}px`;
      // Panels open away from the line, so the result stays in view.
      const above = docked || at.top + height / 2 < (text ? (text.top + text.bottom) / 2 - origin.top : spot.middle.y);
      setSide(above ? "above" : "below");
      bar.dataset.menu = left >= fontMenu.width ? "left" : board.clientWidth - left - width >= fontMenu.width ? "right"
        : above && at.top >= fontMenu.height || at.top > board.clientHeight - at.top - height ? "above" : "below";
      bar.dataset.menuAlign = at.top + fontMenu.height > board.clientHeight ? "end" : "start";
      bar.style.setProperty("--menu-room", `${Math.max(120, (bar.dataset.menu === "above" ? at.top
        : bar.dataset.menu === "below" ? board.clientHeight - at.top - height
        : bar.dataset.menuAlign === "end" ? at.top + height : board.clientHeight - at.top) - 16)}px`);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(board);
    observer.observe(bar);
    if (label) observer.observe(label);
    return () => observer.disconnect();
  }

  useLayoutEffect(() => { if (dragging) last.current = undefined; }, [dragging]);
  useLayoutEffect(() => { last.current = undefined; }, [docked]);
  useLayoutEffect(() => inspector.current ? dock(inspector.current) : undefined);
  return { inspector, dock, side };
}
