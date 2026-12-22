import { ChevronDown } from "lucide-react";
import { useId, useRef, type ReactNode, type RefObject } from "react";
import { Button } from "../components/instrument/button";

const mac = /Mac/.test(navigator.platform);

/** Shortcut hint for a file menu item, with the matching aria-keyshortcuts value. */
export function menuShortcut(key: string) {
  return {
    keys: (mac ? "Meta+" : "Control+") + key,
    hint: <kbd className="menu-shortcut" aria-hidden="true">{mac ? "⌘" : "Ctrl "}{key}</kbd>,
  };
}

export function FileActions({ compact, trigger, children }: {
  compact: boolean;
  trigger: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const startAtEnd = useRef(false);
  if (!compact) return children;

  // Match the header so the bar and its menu read as one surface.
  function fit() {
    const bar = trigger.current?.closest(".filebar");
    if (bar && menu.current) menu.current.style.width = Math.max(240, bar.getBoundingClientRect().width) + "px";
  }

  function close() {
    menu.current?.hidePopover();
    trigger.current?.focus();
  }

  return <>
    <Button ref={trigger} variant="ghost" iconOnly icon={<ChevronDown />} className="file-trigger"
      title="File menu" aria-label="File menu" aria-haspopup="menu" popoverTarget={id}
      onClick={fit}
      onKeyDown={event => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        startAtEnd.current = event.key === "ArrowUp";
        fit();
        menu.current?.showPopover();
      }} />
    <div id={id} ref={menu} className="file-actions" popover="auto" role="menu" aria-label="File menu"
      onToggle={event => {
        if (event.newState !== "open") return;
        const items = event.currentTarget.querySelectorAll("button");
        items[startAtEnd.current ? items.length - 1 : 0].focus();
        startAtEnd.current = false;
      }}
      onClickCapture={event => {
        // Close before a dialog opens so it restores focus to the visible trigger.
        if (event.currentTarget.contains(event.target as Node) && (event.target as Element).closest("button")) close();
      }}
      onKeyDown={event => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        event.stopPropagation();
        const { key } = event;
        if (key === "Escape" || key === "Tab") {
          if (key === "Escape") event.preventDefault();
          close();
          return;
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const items = Array.from(event.currentTarget.querySelectorAll("button"));
        const index = items.indexOf(event.target as HTMLButtonElement);
        let next = index;
        switch (key) {
          case "Home": next = 0; break;
          case "End": next = items.length - 1; break;
          case "ArrowDown": next = (index + 1) % items.length; break;
          case "ArrowUp": next = (index + items.length - 1) % items.length; break;
          default:
            if (key.length !== 1 || key === " ") return;
            for (let offset = 1; offset <= items.length; offset++) {
              next = (index + offset) % items.length;
              if (items[next].textContent.trim().toLowerCase().startsWith(key.toLowerCase())) break;
            }
        }
        event.preventDefault();
        items[next]?.focus();
      }}>
      {children}
    </div>
  </>;
}
