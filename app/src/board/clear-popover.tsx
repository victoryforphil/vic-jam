import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { ToolbarPopover } from "../components/instrument/toolbar";
import "./clear-popover.css";

// The stock positioning clears the trigger, but the toolbar itself sits by the selected shape.
// Keep that artwork visible while its paint is adjusted.
export function clearSelection(panel: HTMLElement,
  artwork: ArrayLike<Element> = panel.closest(".jam")?.querySelectorAll(".shape.selected[data-style-target]") ?? []) {
  const anchor = panel.previousElementSibling?.getBoundingClientRect();
  const targets = Array.from(artwork, node => node.getBoundingClientRect());
  if (!anchor || !targets.length) { delete panel.dataset.clear; return; }
  const selection = {
    left: Math.min(...targets.map(rect => rect.left)), right: Math.max(...targets.map(rect => rect.right)),
    top: Math.min(...targets.map(rect => rect.top)), bottom: Math.max(...targets.map(rect => rect.bottom)),
  };
  const gap = 12, width = panel.offsetWidth, height = panel.scrollHeight + 2;
  const left = Math.max(gap, Math.min(innerWidth - width - gap, anchor.left + (anchor.width - width) / 2));
  const rightRoom = innerWidth - selection.right, leftRoom = selection.left;
  const above = Math.min(anchor.top, selection.top) - gap;
  const below = Math.max(anchor.bottom, selection.bottom) + gap;
  let x = left, y: number, max: number;
  if (height <= innerHeight - below - gap && anchor.bottom >= selection.bottom) {
    y = below; max = innerHeight - below - gap;
  } else if (height <= above - gap && anchor.top <= selection.top) {
    y = above - height; max = above - gap;
  } else if (Math.max(leftRoom, rightRoom) >= width + 2 * gap) {
    x = rightRoom >= leftRoom ? selection.right + gap : selection.left - width - gap;
    max = innerHeight - 2 * gap;
    y = Math.min(anchor.bottom + gap, Math.max(gap, innerHeight - Math.min(height, max) - gap));
  } else if (above > innerHeight - below) {
    max = Math.max(100, above - gap); y = Math.max(gap, above - Math.min(height, max));
  } else {
    max = Math.max(100, innerHeight - below - gap); y = Math.min(below, innerHeight - max - gap);
  }
  // A resize can leave the selection, and every place beside it, outside the window.
  max = Math.min(max, innerHeight - 2 * gap);
  x = Math.max(gap, Math.min(innerWidth - width - gap, x));
  y = Math.max(gap, Math.min(innerHeight - Math.min(height, max) - gap, y));
  panel.dataset.clear = "";
  for (const [key, value] of Object.entries({ left: x, top: y, height: max })) {
    panel.style.setProperty(`--clear-${key}`, `${value}px`);
  }
}

/**
 * An Instrument toolbar popover that stays out of the selected shape's way. Edits inside it apply
 * as they are made, so closing it never has anything left to save or discard.
 */
export function ClearPopover({ label, icon, children, initialFocus, onClose }: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
  initialFocus?: RefObject<HTMLElement | null>;
  /** Called after the popover hides, whether by Escape, clicking away or the trigger. */
  onClose?: () => void;
}) {
  const content = useRef<HTMLDivElement>(null);
  const focusOnOpen = useMemo(() => ({
    get current() {
      // Native toggle is deferred. Do not blur (and commit) a field the user already reached.
      const active = document.activeElement;
      return active instanceof HTMLElement && content.current?.contains(active) ? active : initialFocus?.current ?? null;
    },
  }), [initialFocus]);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const panel = content.current?.closest<HTMLElement>("[popover]");
    if (!panel) return;
    const place = () => { if (panel.matches(":popover-open")) clearSelection(panel); };
    const observer = new ResizeObserver(place);
    const toggle = (event: Event) => {
      if ((event as ToggleEvent).newState === "open") {
        place();
        if (content.current) observer.observe(content.current);
        window.addEventListener("resize", place);
      } else {
        observer.disconnect();
        window.removeEventListener("resize", place);
        close.current?.();
        // Focus returns to the canvas so Undo, Delete and the tool keys keep working. Nested panels
        // and a deliberate move to another control are left alone.
        requestAnimationFrame(() => {
          const active = document.activeElement;
          const trigger = panel.previousElementSibling;
          if (active && active !== document.body && active !== trigger && !panel.contains(active)) return;
          if (panel.parentElement?.closest("[popover]")) return;
          panel.closest(".jam")?.querySelector<HTMLElement>(".canvas")?.focus({ preventScroll: true });
        });
      }
    };
    panel.addEventListener("toggle", toggle);
    return () => {
      panel.removeEventListener("toggle", toggle);
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, []);
  return <ToolbarPopover label={label} side="below" icon={icon} initialFocus={focusOnOpen}>
    <div ref={content} className="clear-popover-content" onKeyDown={event => {
      // A native dialog inside the panel keeps its own keys.
      if (event.target instanceof Element && event.target.closest("dialog[open]")) event.stopPropagation();
    }}>{children}</div>
  </ToolbarPopover>;
}
