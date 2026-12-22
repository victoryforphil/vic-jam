import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../components/instrument/button";
import { lastCreated } from "./create-preference";
import type { Point } from "./geometry";

export type CreateEntry = {
  id: string;
  label: string;
  /** The exact action, such as "Place Diamond". */
  action: string;
  icon: ReactNode;
  /** Drawn in board coordinates while this action is focused. */
  ghost?: ReactNode;
  run: () => void;
};
/** Repeat the last entry by default; browse categories use their own icon and always open. */
export type CreateCategory = { id: string; label: string; entries: CreateEntry[]; browse?: ReactNode };
export type Create = { categories: CreateCategory[]; preview: (entry?: CreateEntry) => void };

const delay = 120;

function inside(p: Point, a: Point, b: Point, c: Point) {
  const side = (from: Point, to: Point) => (to.x - from.x) * (p.y - from.y) - (to.y - from.y) * (p.x - from.x);
  const turns = [side(a, b), side(b, c), side(c, a)];
  return turns.every(turn => turn >= 0) || turns.every(turn => turn <= 0);
}

export function CreateMenu({ create, drilled, setDrilled, close, keyDown }: {
  create: Create;
  /** A touch or narrow submenu that replaces the menu. */
  drilled: string | undefined;
  setDrilled: (id?: string) => void;
  close: () => void;
  keyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
}) {
  const [open, setOpen] = useState<string>();
  const [active, setActive] = useState<CreateEntry>();
  const [last] = useState(lastCreated);
  const root = useRef<HTMLDivElement>(null);
  const flyout = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const pointer = useRef<Point>({ x: 0, y: 0 });
  const focus = useRef<string>(undefined);
  const remembered = (category: CreateCategory) =>
    (!category.browse && category.entries.find(entry => entry.id === last[category.id])) || category.entries[0];
  const current = create.categories.find(category => category.id === (drilled ?? open));

  function show(entry?: CreateEntry) {
    setActive(entry);
    create.preview(entry);
  }
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => { cancel(); create.preview(); }, []);

  function enter(category: CreateCategory) {
    cancel();
    const drill = matchMedia("(pointer: coarse)").matches || innerWidth < 520;
    if (!drill && open === category.id && flyout.current) {
      flyout.current.querySelector("button")?.focus();
      return;
    }
    focus.current = `[data-entry="${CSS.escape(remembered(category).id)}"]`;
    if (drill) setDrilled(category.id);
    else setOpen(category.id);
  }

  function leave(category: CreateCategory) {
    cancel();
    focus.current = `[data-category="${category.id}"]`;
    setOpen(undefined);
    setDrilled(undefined);
  }

  // Wait longer while the pointer travels toward the open flyout.
  function aim(event: React.PointerEvent | PointerEvent, next?: string) {
    if (event.pointerType !== "mouse") return;
    const at = { x: event.clientX, y: event.clientY }, from = pointer.current;
    pointer.current = at;
    cancel();
    if (next === open) return;
    const box = flyout.current?.getBoundingClientRect();
    const edge = box && (box.left >= from.x ? box.left : box.right);
    const toward = box && inside(at, from, { x: edge!, y: box.top - 8 }, { x: edge!, y: box.bottom + 8 });
    timer.current = window.setTimeout(() => {
      setOpen(next);
      if (!next) show();
    }, toward ? 320 : delay);
  }

  // The rest of the menu dismisses the flyout and its preview.
  useEffect(() => {
    const menu = root.current!.parentElement!;
    const outside = (event: Event) => !root.current!.contains(event.target as Node);
    function move(event: PointerEvent) {
      if (!outside(event)) return;
      if (open) aim(event);
      else if (active) show();
    }
    function focused(event: FocusEvent) {
      if (!outside(event)) return;
      cancel();
      setOpen(undefined);
      show();
    }
    menu.addEventListener("pointermove", move);
    menu.addEventListener("focusin", focused);
    return () => {
      menu.removeEventListener("pointermove", move);
      menu.removeEventListener("focusin", focused);
    };
  });

  useLayoutEffect(() => {
    const panel = flyout.current;
    if (panel) {
      const menu = root.current!.parentElement!.getBoundingClientRect();
      const row = root.current!.querySelector(`[data-category="${open}"]`)!.getBoundingClientRect();
      const right = menu.right + 2, width = panel.offsetWidth;
      panel.style.left = `${Math.max(8, right + width <= innerWidth - 8 ? right : menu.left - width - 2)}px`;
      panel.style.top = `${Math.max(8, Math.min(row.top - 5, innerHeight - panel.offsetHeight - 8))}px`;
    }
    if (!focus.current) return;
    (panel ?? root.current)?.querySelector<HTMLElement>(focus.current)?.focus({ preventScroll: true });
    focus.current = undefined;
  }, [open, drilled]);

  const entries = (category: CreateCategory) => category.entries.map(entry => (
    <Button key={entry.id} data-entry={entry.id} role="menuitem" tabIndex={-1} variant="ghost" icon={entry.icon}
      aria-label={entry.action + (!category.browse && entry === remembered(category) ? ", last used" : "")}
      onFocus={() => show(entry)} onPointerEnter={() => { cancel(); show(entry); }}
      onKeyDown={event => {
        if (event.key !== "ArrowLeft") return;
        event.preventDefault();
        event.stopPropagation();
        leave(category);
      }}
      onClick={() => { close(); entry.run(); }}>
      {entry.label}{!category.browse && entry === remembered(category) && <span aria-hidden="true">•</span>}
    </Button>
  ));
  const footer = <p className="create-footer" aria-hidden="true" data-idle={active ? undefined : ""}>{active?.action}<span>↵</span></p>;

  if (drilled && current) return (
    <div ref={root} className="create-section" role="group" aria-label={current.label}>
      <Button role="menuitem" tabIndex={-1} variant="ghost" icon={<ChevronLeft />}
        aria-label={`Back from ${current.label}`} onClick={() => leave(current)}>{current.label}</Button>
      {entries(current)}
      {footer}
    </div>
  );

  return (
    <div ref={root} className="create-section" role="group" aria-label="Create">
      <p className="create-title" aria-hidden="true">Create</p>
      {create.categories.map(category => {
        const entry = remembered(category);
        return (
          <div key={category.id} className="create-row" role="none" data-open={open === category.id ? "" : undefined}
            onPointerMove={event => aim(event, category.id)}>
            <Button data-category={category.id} role="menuitem" tabIndex={-1} variant="ghost" icon={category.browse ?? entry.icon}
              aria-haspopup="menu" aria-expanded={open === category.id}
              aria-label={category.browse ? category.label : `${category.label}, ${entry.action[0].toLowerCase() + entry.action.slice(1)}, has submenu`}
              onFocus={() => { show(category.browse ? undefined : entry); if (open !== category.id) setOpen(undefined); }}
              onPointerEnter={() => show(category.browse ? undefined : entry)}
              onKeyDown={event => {
                if (event.key !== "ArrowRight") return;
                event.preventDefault();
                event.stopPropagation();
                enter(category);
              }}
              onClick={() => {
                if (category.browse) enter(category);
                else { close(); entry.run(); }
              }}>
              {category.label}
            </Button>
            <button type="button" className="create-arrow" tabIndex={-1} role="menuitem" aria-haspopup="menu"
              aria-expanded={open === category.id} aria-label={`Open ${category.label} submenu`}
              onClick={() => enter(category)}>
              <ChevronRight />
            </button>
          </div>
        );
      })}
      {footer}
      {current && (
        <div ref={flyout} className="surface context-menu create-flyout" role="menu" aria-label={current.label}
          onPointerEnter={cancel} onKeyDown={keyDown}>
          {entries(current)}
        </div>
      )}
    </div>
  );
}
