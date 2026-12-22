import { useEffect, useRef } from "react";
import type { KeyboardEvent } from "react";
import { Pause, Play, RotateCw } from "lucide-react";
import { Button } from "../instrument/button";
import type { View, ViewDefinition } from "./views";

export interface ViewActions {
  views: readonly ViewDefinition[];
  view: View;
  onView: (view: View) => void;
  paused: boolean;
  canPause: boolean;
  onPause: () => void;
  onRefresh: () => void;
}

export function ViewMenu({ id, views, view, onView, paused, canPause, onPause, onRefresh, close }: ViewActions & {
  id: string;
  close: (restoreFocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]')?.focus();
  }, []);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const { key } = event;
    if (key === "Escape" || key === "Tab") {
      if (key === "Escape") event.preventDefault();
      close(true);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
    const index = items.findIndex(item => item === document.activeElement);
    const next = key === "Home" ? 0 : key === "End" ? items.length - 1
      : (index + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    event.preventDefault();
    items[next]?.focus();
  }

  function select(action: () => void) {
    action();
    close(true);
  }

  const PauseIcon = paused ? Play : Pause;
  return <div id={id} ref={menu} className="deck-menu" role="menu" aria-label="Views and actions"
    onKeyDown={navigate}>
    {views.map(({ id: target, label, icon: Icon }) => (
      <Button variant="ghost" size="sm" icon={<Icon />} role="menuitemradio" tabIndex={-1} key={target} aria-checked={view === target}
        onClick={() => select(() => onView(target))}>{label}</Button>
    ))}
    <hr role="separator" />
    <Button variant="ghost" size="sm" icon={<PauseIcon />} role="menuitemcheckbox" tabIndex={-1}
      aria-checked={paused} disabled={!canPause} onClick={() => select(onPause)}>Pause updates</Button>
    <Button variant="ghost" size="sm" icon={<RotateCw />} role="menuitem" tabIndex={-1}
      onClick={() => select(onRefresh)}>Refresh now</Button>
  </div>;
}
