import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../components/instrument/button";
import { lastCreated } from "./create-preference";
import { menuMnemonics } from "./create-shortcuts";
import type { Point } from "./geometry";

export type CreateEntry = {
  id: string;
  label: string;
  mnemonic?: string;
  /** The exact action, such as "Place Diamond". */
  action: string;
  icon: ReactNode;
  /** Drawn in board coordinates while this action is focused. */
  ghost?: ReactNode;
  run: () => void;
};
/** Repeat the last entry by default; browse categories use their own icon and always open. */
export type CreateCategory = { id: string; label: string; mnemonic?: string; entries: CreateEntry[]; browse?: ReactNode };
export type Create = { items: (CreateEntry | CreateCategory)[]; preview: (entry?: CreateEntry) => void };

const delay = 120;

function inside(p: Point, a: Point, b: Point, c: Point) {
  const side = (from: Point, to: Point) => (to.x - from.x) * (p.y - from.y) - (to.y - from.y) * (p.x - from.x);
  const turns = [side(a, b), side(b, c), side(c, a)];
  return turns.every(turn => turn >= 0) || turns.every(turn => turn <= 0);
}

function mnemonicLabel(label: string, mnemonic?: string) {
  const index = mnemonic ? label.toLowerCase().indexOf(mnemonic) : -1;
  if (index < 0) return label;
  return <span className="create-label">{label.slice(0, index)}<u>{label[index]}</u>{label.slice(index + 1)}</span>;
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
  const current = create.items.find((item): item is CreateCategory => "entries" in item && item.id === (drilled ?? open));

  function show(entry?: CreateEntry) {
    setActive(entry);
    create.preview(entry);
  }
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => { cancel(); create.preview(); }, []);

  function enter(category: CreateCategory) {
    cancel();
    const drill = matchMedia("(pointer: coarse)").matches || innerWidth < 520;
    const item = `[data-entry="${CSS.escape(remembered(category).id)}"]`;
    if (!drill && open === category.id && flyout.current) {
      flyout.current.querySelector<HTMLButtonElement>(item)?.focus();
      return;
    }
    focus.current = item;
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
  function aim(event: React.PointerEvent | PointerEvent, next?: string, entry?: CreateEntry) {
    if (event.pointerType !== "mouse" || innerWidth < 520) return;
    const at = { x: event.clientX, y: event.clientY }, from = pointer.current;
    pointer.current = at;
    cancel();
    if (next === open) return;
    const box = flyout.current?.getBoundingClientRect();
    const edge = box && (box.left >= from.x ? box.left : box.right);
    const toward = box && inside(at, from, { x: edge!, y: box.top - 8 }, { x: edge!, y: box.bottom + 8 });
    timer.current = window.setTimeout(() => {
      if (flyout.current?.contains(document.activeElement)) {
        root.current?.querySelector<HTMLButtonElement>(`[data-category="${open}"]`)?.focus();
      }
      setOpen(next);
      if (!next) show(entry);
    }, toward ? 320 : delay);
  }

  function run(entry: CreateEntry) {
    close();
    entry.run();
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
    function position() {
      if (!panel || !root.current) return;
      const menu = root.current.parentElement!.getBoundingClientRect();
      const row = root.current.querySelector(`[data-category="${open}"]`)!.getBoundingClientRect();
      const width = panel.offsetWidth, right = menu.right + 2, left = menu.left - width - 2;
      const x = right + width <= innerWidth - 8 || menu.left < innerWidth - menu.right ? right : left;
      panel.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
      panel.style.top = `${Math.max(8, Math.min(row.top - 5, innerHeight - panel.offsetHeight - 8))}px`;
    }
    position();
    if (focus.current) {
      (panel ?? root.current)?.querySelector<HTMLElement>(focus.current)?.focus({ preventScroll: true });
      focus.current = undefined;
    }
    if (!panel) return;
    const parent = root.current!.parentElement!;
    window.addEventListener("resize", position);
    parent.addEventListener("scroll", position);
    return () => {
      window.removeEventListener("resize", position);
      parent.removeEventListener("scroll", position);
    };
  }, [open, drilled]);

  function back(event: React.KeyboardEvent, category: CreateCategory) {
    if (event.key !== "ArrowLeft" || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return false;
    event.preventDefault();
    event.stopPropagation();
    leave(category);
    return true;
  }

  const entries = (category: CreateCategory) => menuMnemonics(category.entries).map(({ item: entry, mnemonic }) => (
    <Button key={entry.id} data-entry={entry.id} data-mnemonic={mnemonic} aria-keyshortcuts={mnemonic?.toUpperCase()}
      role="menuitem" tabIndex={-1} variant="ghost" icon={entry.icon}
      aria-label={entry.action + (!category.browse && entry === remembered(category) ? ", last used" : "")}
      onFocus={() => { cancel(); show(entry); }}
      onPointerEnter={event => { if (event.pointerType === "mouse") { cancel(); show(entry); } }}
      onClick={() => run(entry)}>
      {mnemonicLabel(entry.label, mnemonic)}{!category.browse && entry === remembered(category) && <span aria-hidden="true">•</span>}
    </Button>
  ));
  const footer = <p className="create-footer" aria-hidden="true" data-idle={active ? undefined : ""}>
    <span>{active?.action}</span><span>↵</span>
  </p>;

  if (drilled && current) return (
    <div ref={root} className="create-section" role="group" aria-label={current.label} onKeyDown={event => back(event, current)}>
      <Button role="menuitem" tabIndex={-1} variant="ghost" icon={<ChevronLeft />}
        aria-label={`Back from ${current.label}`} onFocus={() => show()} onClick={() => leave(current)}>{current.label}</Button>
      {entries(current)}
      {footer}
    </div>
  );

  return (
    <div ref={root} className="create-section" role="group" aria-label="Create">
      <p className="create-title" aria-hidden="true">Create</p>
      {menuMnemonics(create.items).map(({ item, mnemonic }) => {
        const category = "entries" in item ? item : undefined;
        const entry = "entries" in item ? remembered(item) : item;
        const preview = category?.browse ? undefined : entry;
        const expanded = !!category && open === category.id;
        return (
          <div key={item.id} className="create-row" role="none" data-open={expanded ? "" : undefined}
            onPointerMove={event => aim(event, category?.id, preview)}>
            <Button data-category={category?.id} data-mnemonic={mnemonic} aria-keyshortcuts={mnemonic?.toUpperCase()}
              role="menuitem" tabIndex={-1} variant="ghost" icon={category?.browse ?? entry.icon}
              aria-haspopup={category ? "menu" : undefined} aria-expanded={category ? expanded : undefined}
              aria-label={category && !category.browse ? `${item.label}, ${entry.action[0].toLowerCase() + entry.action.slice(1)}` : item.label}
              onFocus={() => { cancel(); show(preview); if (!expanded) setOpen(undefined); }}
              onPointerEnter={event => { if (event.pointerType === "mouse") show(preview); }}
              onKeyDown={event => {
                if (!category || event.key !== "ArrowRight" || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                enter(category);
              }}
              onClick={() => { if (category?.browse) enter(category); else run(entry); }}>
              {mnemonicLabel(item.label, mnemonic)}
            </Button>
            {category && <button type="button" className="create-arrow" tabIndex={-1} role="menuitem" aria-haspopup="menu"
              aria-expanded={expanded} aria-label={`Open ${category.label} submenu`} onClick={() => enter(category)}>
              <ChevronRight />
            </button>}
          </div>
        );
      })}
      {footer}
      {current && (
        <div ref={flyout} className="surface context-menu create-flyout" role="menu" aria-label={current.label}
          onPointerEnter={cancel} onKeyDown={event => { if (!back(event, current)) keyDown(event); }}>
          {entries(current)}
        </div>
      )}
    </div>
  );
}
