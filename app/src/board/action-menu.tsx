import { MoreHorizontal } from "lucide-react";
import { useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Button } from "../components/instrument/button";
import "./action-menu.css";

export type MenuAction = {
  label: string;
  icon: ReactNode;
  /** Runs after the menu closes. The trigger is passed so a dialog can return focus to it. */
  run: (trigger: HTMLButtonElement | null) => void;
  /** A disabled action stays in the menu and keeps its reason visible and announced. */
  disabled?: boolean;
  reason?: string;
  danger?: boolean;
};

// A "more actions" menu on the Popover API, like the File menu: light dismiss, Escape and focus return come from the
// platform. Items are a roving list: arrows, Home and End move, Tab leaves, and a disabled item can still be reached
// so its reason is read out instead of the item silently vanishing.
export function ActionMenu({ label, actions, triggerRef }: {
  label: string; actions: MenuAction[]; triggerRef?: Ref<HTMLButtonElement>;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useImperativeHandle(triggerRef, () => trigger.current!);
  if (!actions.length) return null;

  function place() {
    const button = trigger.current?.getBoundingClientRect();
    const panel = menu.current;
    if (!button || !panel) return;
    const width = panel.offsetWidth, height = panel.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - width - 8, button.right - width));
    const below = button.bottom + 4;
    const top = below + height > innerHeight - 8 ? Math.max(8, button.top - height - 4) : below;
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  function items() {
    return Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? []);
  }

  function move(step: number) {
    const list = items();
    const from = list.indexOf(document.activeElement as HTMLButtonElement);
    list[(from + step + list.length) % list.length]?.focus();
  }

  return <>
    <Button ref={trigger} variant="ghost" iconOnly icon={<MoreHorizontal />} className="action-menu-trigger"
      aria-label={label} aria-haspopup="menu" aria-expanded={open} popoverTarget={id}
      onKeyDown={event => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        menu.current?.showPopover();
        requestAnimationFrame(() => items()[event.key === "ArrowUp" ? items().length - 1 : 0]?.focus());
      }} />
    <div id={id} ref={menu} className="action-menu" popover="auto" role="menu" aria-label={label}
      onToggle={event => {
        const opened = event.newState === "open";
        setOpen(opened);
        if (opened) {
          place();
          items()[0]?.focus();
        }
      }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
        else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
        else if (event.key === "Home") { event.preventDefault(); items()[0]?.focus(); }
        else if (event.key === "End") { event.preventDefault(); items().at(-1)?.focus(); }
        else if (event.key === "Tab") menu.current?.hidePopover();
      }}>
      {actions.map(action => {
        const reasonId = action.disabled && action.reason ? `${id}-${action.label.replace(/\W+/g, "-")}` : undefined;
        return <div key={action.label} role="none" className="action-item" data-danger={action.danger || undefined}>
          <button type="button" role="menuitem" aria-disabled={action.disabled || undefined} aria-describedby={reasonId}
            onClick={() => {
              if (action.disabled) return;
              // Close first, so a dialog that opens next restores focus to the visible trigger.
              menu.current?.hidePopover();
              action.run(trigger.current);
            }}>
            <span aria-hidden="true" className="action-icon">{action.icon}</span>{action.label}
          </button>
          {reasonId && <span id={reasonId} className="action-reason">{action.reason}</span>}
        </div>;
      })}
    </div>
  </>;
}
