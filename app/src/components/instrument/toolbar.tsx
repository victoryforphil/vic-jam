"use client";
import { useLayoutEffect, useRef, type ComponentPropsWithoutRef, type ReactNode, type RefObject } from "react";
import { Button } from "./button";

export interface ToolbarProps extends Omit<ComponentPropsWithoutRef<"div">, "role"> {
  label: string;
  end?: ReactNode;
  appearance?: "bar" | "strip" | "compact";
}

export interface ToolbarGroupProps extends Omit<ComponentPropsWithoutRef<"div">, "role"> {
  label?: string;
}

const rovingSelector = 'button:not(:disabled), [role="button"]:not([aria-disabled="true"]), a[href]';
const independentSelector = 'input, select, textarea, [contenteditable="true"], [role="radio"], .iu-toolbar-popover';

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

export interface ToolbarPopoverProps {
  label: string;
  icon: ReactNode;
  children: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  onOpen?: () => void;
  /** Preferred side. The panel flips when it fits better on the other one. */
  side?: "above" | "below";
  /** Clear the edge of the whole toolbar instead of the trigger. */
  anchor?: "trigger" | "toolbar";
  /** Focused on open, such as the selected option. The panel takes focus when this is unset or empty. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Describes a shortcut the application handles. */
  "aria-keyshortcuts"?: string;
}

/** An icon trigger and a nonmodal panel for tool-specific controls. */
export function ToolbarPopover({
  label, icon, children, pressed, disabled, onOpen, side = "below", anchor = "trigger", initialFocus,
  "aria-keyshortcuts": keyShortcuts,
}: ToolbarPopoverProps) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const options = useRef({ side, anchor, initialFocus });
  useLayoutEffect(() => { options.current = { side, anchor, initialFocus }; });

  useLayoutEffect(() => {
    const trigger = button.current;
    const popup = panel.current;
    if (!trigger || !popup) return;
    // Set the native relationship directly for React 18 and 19.
    trigger.popoverTargetElement = popup;

    function edge() {
      return (options.current.anchor === "toolbar" && trigger?.closest(".iu-toolbar")) || trigger!;
    }
    function position() {
      if (!trigger || !popup || !popup.matches(":popover-open")) return;
      const bounds = trigger.getBoundingClientRect();
      const { top, bottom } = edge().getBoundingClientRect();
      const gap = 8;
      const below = window.innerHeight - bottom - gap * 2;
      const above = top - gap * 2;
      const up = options.current.side === "above"
        ? popup.scrollHeight <= above || above >= below
        : popup.scrollHeight > below && above > below;
      popup.style.maxHeight = Math.max(0, up ? above : below) + "px";
      popup.style.top = (up ? top - popup.offsetHeight - gap : bottom + gap) + "px";
      const center = bounds.left + (bounds.width - popup.offsetWidth) / 2;
      popup.style.left = Math.max(gap, Math.min(center, window.innerWidth - popup.offsetWidth - gap)) + "px";
    }

    const observer = new ResizeObserver(position);
    function stop() {
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    }
    function toggle() {
      if (!popup || !trigger) return;
      stop();
      if (!popup.matches(":popover-open")) return;
      position();
      observer.observe(popup);
      observer.observe(trigger);
      observer.observe(edge());
      window.addEventListener("resize", position);
      window.addEventListener("scroll", position, true);
      const option = options.current.initialFocus?.current;
      // A clamped panel may need to scroll to the option.
      if (option) option.focus();
      else popup.focus({ preventScroll: true });
    }
    popup.addEventListener("toggle", toggle);
    return () => {
      stop();
      popup.removeEventListener("toggle", toggle);
      trigger.popoverTargetElement = null;
    };
  }, []);

  return <>
    <Button ref={button} variant="ghost" iconOnly icon={icon} aria-label={label} title={label}
      aria-haspopup="dialog" aria-keyshortcuts={keyShortcuts} pressed={pressed} disabled={disabled}
      onClick={() => {
        if (!panel.current?.matches(":popover-open")) onOpen?.();
      }} />
    <div ref={panel} popover="auto" role="dialog" aria-label={label} tabIndex={-1}
      className="iu-toolbar-popover">
      {children}
    </div>
  </>;
}
