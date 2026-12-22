import { Fragment, useLayoutEffect, useRef } from "react";
import type { LucideIcon } from "lucide-react";
import { Button } from "../components/instrument/button";
import type { Point } from "./geometry";
import "./context-menu.css";

type Action = {
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  keys?: string;
  separate?: boolean;
  run: () => void;
};

function place(at: number, size: number, viewport: number) {
  const end = viewport - size - 8;
  return Math.max(8, Math.min(end, at <= end ? at : at - size));
}

export function ContextMenu({ at, label, actions, close }: {
  at: Point;
  label: string;
  actions: Action[];
  close: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = menu.current!;
    function position() {
      panel.style.left = `${place(at.x, panel.offsetWidth, innerWidth)}px`;
      panel.style.top = `${place(at.y, panel.offsetHeight, innerHeight)}px`;
    }
    position();
    panel.querySelector("button")?.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [at]);

  return (
    <div ref={menu} className="surface context-menu" role="menu" aria-label={label}
      onContextMenu={event => event.preventDefault()}
      onKeyDown={event => {
        event.stopPropagation();
        const { key, currentTarget } = event;
        if (key === "Escape" || key === "Tab") {
          event.preventDefault();
          close();
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
        event.preventDefault();
        const items = Array.from(currentTarget.querySelectorAll("button"));
        const index = items.indexOf(event.target as HTMLButtonElement);
        const step = key === "ArrowDown" ? 1 : -1;
        const next = key === "Home" ? 0 : key === "End" ? items.length - 1 : (index + step + items.length) % items.length;
        items[next].focus();
      }}
    >
      {actions.map(({ label, icon: Icon, shortcut, keys, separate, run }) => (
        <Fragment key={label}>
          {separate && <div role="separator" />}
          <Button role="menuitem" tabIndex={-1} variant="ghost" icon={<Icon />} aria-keyshortcuts={keys}
            onClick={() => { close(); run(); }}>
            {label}{shortcut && <span aria-hidden="true">{shortcut}</span>}
          </Button>
        </Fragment>
      ))}
    </div>
  );
}
