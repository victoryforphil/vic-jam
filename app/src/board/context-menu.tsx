import { Fragment, useLayoutEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Button } from "../components/instrument/button";
import { CreateMenu, type Create } from "./create-menu";
import { runMenuMnemonic } from "./create-shortcuts";
import type { Point } from "./geometry";
import "./context-menu.css";

type Action = {
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  keys?: string;
  separate?: boolean;
  disabled?: boolean;
  /** Why it is disabled. */
  title?: string;
  run: () => void;
};

function place(at: number, size: number, viewport: number) {
  const end = viewport - size - 8;
  return Math.max(8, Math.min(end, at <= end ? at : at - size));
}

export function ContextMenu({ at, label, actions, create, keyboard, close }: {
  at: Point;
  keyboard?: boolean;
  label: string;
  actions: Action[];
  create?: Create;
  close: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [drilled, setDrilled] = useState<string>();
  useLayoutEffect(() => {
    const panel = menu.current!;
    function position() {
      panel.style.left = `${place(at.x, panel.offsetWidth, innerWidth)}px`;
      panel.style.top = `${place(at.y, panel.offsetHeight, innerHeight)}px`;
    }
    position();
    if (!panel.contains(document.activeElement)) panel.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [at, drilled]);

  function keyDown(event: React.KeyboardEvent<HTMLElement>) {
    // Modified shortcuts belong to the application, not to Create mnemonics.
    if (create && (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing)) return;
    event.stopPropagation();
    const { key, currentTarget } = event;
    if (key === "Escape" || key === "Tab") {
      event.preventDefault();
      close();
      return;
    }
    // A flyout and the submenu openers are not rows of this menu.
    const items = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>("button:not(.create-arrow, :disabled)"))
      .filter(item => item.closest(".context-menu") === currentTarget);
    if (create && runMenuMnemonic(event.nativeEvent, items)) {
      event.preventDefault();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key) || !items.length) return;
    event.preventDefault();
    const index = items.indexOf(event.target as HTMLButtonElement);
    const step = key === "ArrowDown" ? 1 : -1;
    const next = key === "Home" ? 0 : key === "End" ? items.length - 1 : (index + step + items.length) % items.length;
    items[next].focus();
  }

  return (
    <div ref={menu} className="surface context-menu" role="menu" aria-label={label}
      data-create={create ? "" : undefined} data-keyboard={keyboard ? "" : undefined}
      onContextMenu={event => event.preventDefault()}
      onKeyDownCapture={event => { if (create && !event.nativeEvent.isComposing) event.currentTarget.dataset.keyboard = ""; }}
      onPointerDown={event => { if (create) delete event.currentTarget.dataset.keyboard; }}
      onPointerMove={event => { if (create && event.pointerType === "mouse") delete event.currentTarget.dataset.keyboard; }}
      onKeyDown={keyDown}
    >
      {create && <CreateMenu create={create} drilled={drilled} setDrilled={setDrilled} close={close} keyDown={keyDown} />}
      {create && !drilled && actions.length > 0 && <div role="separator" />}
      {!drilled && actions.map(({ label, icon: Icon, shortcut, keys, separate, disabled, title, run }) => (
        <Fragment key={label}>
          {separate && <div role="separator" />}
          <Button role="menuitem" tabIndex={-1} variant="ghost" icon={<Icon />} aria-keyshortcuts={keys} disabled={disabled}
            title={title}
            onClick={() => { close(); run(); }}>
            {label}{shortcut && <span aria-hidden="true">{shortcut}</span>}
          </Button>
        </Fragment>
      ))}
    </div>
  );
}
