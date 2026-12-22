"use client";
import { useLayoutEffect, useRef, type ComponentPropsWithoutRef, type ReactNode } from "react";

export interface ToolbarProps extends Omit<ComponentPropsWithoutRef<"div">, "role"> {
  label: string;
  end?: ReactNode;
  appearance?: "bar" | "strip";
}

export interface ToolbarGroupProps extends Omit<ComponentPropsWithoutRef<"div">, "role"> {
  label?: string;
}

const rovingSelector = 'button:not(:disabled), [role="button"]:not([aria-disabled="true"]), a[href]';
const independentSelector = 'input, select, textarea, [contenteditable="true"], [role="radio"]';

function rovingKeys(toolbar: HTMLElement) {
  return Array.from(toolbar.querySelectorAll<HTMLElement>(rovingSelector)).filter(key =>
    key.closest(".iu-toolbar") === toolbar && !key.closest(independentSelector) &&
    !key.matches(':disabled, [aria-disabled="true"]')
  );
}

export function Toolbar({ label, children, end, appearance = "bar", className = "", onKeyDown, ...props }: ToolbarProps) {
  const root = useRef<HTMLDivElement>(null);
  const activeKey = useRef<HTMLElement | undefined>(undefined);

  useLayoutEffect(() => {
    const toolbar = root.current;
    if (!toolbar) return;

    const syncTabStops = (focused?: EventTarget | null) => {
      const keys = rovingKeys(toolbar);
      const previous = activeKey.current;
      if (previous && toolbar.contains(previous) && !keys.includes(previous) && previous.tabIndex !== -1) {
        previous.tabIndex = -1;
      }
      const active = keys.find(key => key === focused) ?? keys.find(key => key === previous) ?? keys[0];
      activeKey.current = active;
      for (const key of keys) {
        const tabIndex = key === active ? 0 : -1;
        if (key.getAttribute("tabindex") !== String(tabIndex)) key.tabIndex = tabIndex;
      }
    };

    const handleFocus = (event: FocusEvent) => {
      syncTabStops(event.target);
    };
    syncTabStops();
    const observer = new MutationObserver(() => syncTabStops());
    observer.observe(toolbar, { attributes: true, attributeFilter: ["disabled", "aria-disabled", "href", "role", "tabindex"], childList: true, subtree: true });
    toolbar.addEventListener("focusin", handleFocus);
    return () => {
      observer.disconnect();
      toolbar.removeEventListener("focusin", handleFocus);
    };
  });

  return (
    <div
      {...props}
      ref={root}
      className={`iu-toolbar ${className}`}
      data-appearance={appearance}
      role="toolbar"
      aria-label={label}
      aria-orientation="horizontal"
      onKeyDown={event => {
        onKeyDown?.(event);
        if (event.defaultPrevented || !(event.target instanceof Element) || event.target.closest(independentSelector)) return;
        const keys = rovingKeys(event.currentTarget);
        const index = keys.findIndex(key => key === event.target);
        if (index < 0) return;
        const last = keys.length - 1;
        let next: number;
        switch (event.key) {
          case "ArrowRight": next = index === last ? 0 : index + 1; break;
          case "ArrowLeft": next = index === 0 ? last : index - 1; break;
          case "Home": next = 0; break;
          case "End": next = last; break;
          default: return;
        }
        event.preventDefault();
        keys[next]?.focus();
      }}
    >
      <div className="iu-toolbar-start">{children}</div>
      {end != null && <div className="iu-toolbar-end">{end}</div>}
    </div>
  );
}

export function ToolbarGroup({ label, className = "", ...props }: ToolbarGroupProps) {
  return <div className={`iu-toolbar-group ${className}`} role="group" aria-label={label} {...props} />;
}

export function ToolbarSeparator() {
  return <div className="iu-toolbar-separator" role="separator" aria-orientation="vertical" />;
}
