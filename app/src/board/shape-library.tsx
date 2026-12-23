import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Pencil, Star, X } from "lucide-react";
import { Button } from "../components/instrument/button";
import { TextInput } from "../components/instrument/fields";
import type { Board, BoardNode } from "./model";
import { drawingKey, type CustomDrawing } from "./custom-drawings";
import { ContextMenu } from "./context-menu";
import { DrawingName } from "./drawing-name";
import { isIcon, labelArea, libraryAsset, searchShapes, shapeAsset, type ShapeAsset } from "./shapes";
import { detailInk, readableInk } from "./theme";
import "./shape-library.css";

/** Library artwork filling its box. The markup is bundled with the app, never read from a board. */
export function ShapeArt({ asset, className, style }: { asset: ShapeAsset; className?: string; style?: CSSProperties }) {
  return <svg className={className} style={style} width="100%" height="100%" aria-hidden="true"
    viewBox={asset.frame.join(" ")} preserveAspectRatio="none" strokeLinecap="round" strokeLinejoin="round"
    dangerouslySetInnerHTML={{ __html: asset.art }} />;
}

export function SymbolArt({ node, fill, ink, paint, defs }: {
  node: BoardNode; fill?: string; ink?: string; paint?: CSSProperties; defs?: ReactNode;
}) {
  const asset = shapeAsset(node);
  if (asset) return <svg className="outline" width="100%" height="100%" aria-hidden="true"
    viewBox={asset.frame.join(" ")} preserveAspectRatio="none" strokeLinecap="round" strokeLinejoin="round"
    style={{ fill: fill ?? "#fff", color: ink ?? detailInk(fill), ...paint }}>
    {defs}<g dangerouslySetInnerHTML={{ __html: asset.art }} />
  </svg>;
  return <svg className="outline unknown" width="100%" height="100%" fill={fill ?? "#fff"} aria-hidden="true">
    <rect width="100%" height="100%" rx="8" />
  </svg>;
}

export function symbolName(node: BoardNode) {
  const asset = shapeAsset(node);
  if (!asset) return `Unknown symbol ${node.symbol}${node.label && ": " + node.label}`;
  return node.label ? `${node.label}, ${asset.name}` : `Empty ${asset.name}`;
}

/** Text goes in the clear part of the artwork, or under an icon. */
export function symbolCaption(node: BoardNode, fill?: string, ink = readableInk(fill)): CSSProperties {
  const asset = shapeAsset(node), area = labelArea(node);
  if (isIcon(asset)) return { color: "var(--ink)" };
  if (!area) return { color: ink };
  const percent = (value: number) => `${value * 100}%`;
  return {
    color: area.canvas ? "var(--ink)" : ink, position: "absolute", padding: 0,
    left: percent(area.x), top: percent(area.y), width: percent(area.width), height: percent(area.height),
    alignItems: area.top ? "start" : undefined,
  };
}

export type LibraryMode = "place" | "replace" | "connect";
const titles = { place: "Shapes", replace: "Change shape", connect: "Connect to a shape" };
const hints = {
  place: "Pick one, then click or drag on the canvas",
  replace: "Keeps the label, color and connectors",
  connect: "Adds it at the end of the arrow",
};

type LibraryEntry = { id: string; name: string } & ({ asset: ShapeAsset } | { drawing: CustomDrawing });
const builtIn = (asset: ShapeAsset): LibraryEntry => ({ id: asset.id, name: asset.name, asset });
const custom = (drawing: CustomDrawing): LibraryEntry => ({ id: drawingKey(drawing.id), name: drawing.name, drawing });

export function pickerEntries(board: Board) {
  const drawings = new Map(board.customDrawings?.map(drawing => [drawingKey(drawing.id), custom(drawing)]));
  const entries = (keys: string[] = []) => keys.flatMap(key => {
    const drawing = drawings.get(key), asset = libraryAsset(key);
    return drawing ? [drawing] : asset ? [builtIn(asset)] : [];
  });
  return {
    drawings: [...drawings.values()], recents: entries(board.shapePicker?.recents), faves: entries(board.shapePicker?.faves),
  };
}

/** `thumbnail` keeps lines readable at icon size. The canvas shows the stored SVG as it is. */
export function DrawingArt({ drawing, thumbnail }: { drawing: CustomDrawing; thumbnail?: boolean }) {
  // A drawing without colors of its own takes the theme ink, like the built-in shapes.
  const ink = thumbnail && drawing.parts.every(part => part.type !== "symbol" && !part.fill && !part.stroke && !part.appearance);
  const src = useMemo(() => {
    const style = thumbnail ? `<style>*{vector-effect:non-scaling-stroke}[stroke]{stroke-width:1.5px}${ink ? "[fill]:not(text){fill:none}" : ""}</style>` : "";
    // The first ">" closes the opening <svg> tag.
    return `data:image/svg+xml,${encodeURIComponent(drawing.svg.replace(">", ">" + style))}`;
  }, [drawing.svg, thumbnail, ink]);
  if (ink) return <span className="drawing-art" data-ink style={{ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")` }} />;
  return <img className="drawing-art" src={src} alt="" draggable={false} />;
}

export function ShapeLibrary({ board, mode, side, right, current, fixedOrigin, pick, close, fave, rename }: {
  board: Board;
  mode: LibraryMode;
  side: "left" | "right";
  /** Distance from the window edge, clear of the notes panel. */
  right: number;
  current?: string;
  fixedOrigin?: boolean;
  pick: (id: string) => void;
  close: () => void;
  fave: (id: string) => void;
  rename: (id: string, name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [shown, show] = useState<LibraryEntry>();
  const [focused, focusTile] = useState("");
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; origin: HTMLButtonElement; drawing: CustomDrawing }>();
  const [naming, setNaming] = useState<typeof menu>();
  const panel = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const matches = new Set<string>();
  const groups = searchShapes(query).map(({ id, name, assets }) => {
    for (const asset of assets) matches.add(asset.id);
    return { id, name, items: assets.map(builtIn), empty: "" };
  });
  const favorites = new Set(board.shapePicker?.faves);
  if (mode === "place") {
    const { drawings, recents, faves } = pickerEntries(board);
    const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const matchingDrawings = drawings.filter(item => words.every(word => item.name.toLocaleLowerCase().includes(word)));
    for (const item of matchingDrawings) matches.add(item.id);
    groups.unshift(
      { id: "recents", name: "Recents", items: recents.filter(item => matches.has(item.id)), empty: "Shapes appear here after you place them." },
      { id: "faves", name: "Faves", items: faves.filter(item => matches.has(item.id)), empty: "Star any shape to keep it handy." },
      { id: "drawings", name: "Custom Drawings", items: matchingDrawings, empty: "Save a Pen path or vector group from the canvas." },
    );
  }
  const count = matches.size;
  useEffect(() => input.current?.focus({ preventScroll: true }), [mode, fixedOrigin]);
  useEffect(() => {
    if (!menu) return;
    function dismiss(event: PointerEvent) {
      if (!(event.target as Element).closest(".context-menu")) setMenu(undefined);
    }
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, [menu]);

  function finishName(name?: string) {
    if (!naming) return;
    const { origin, drawing } = naming;
    if (name !== undefined && name !== drawing.name) {
      rename(drawing.id, name);
      show(custom({ ...drawing, name }));
    }
    setNaming(undefined);
    requestAnimationFrame(() => (origin.isConnected ? origin : input.current)?.focus({ preventScroll: true }));
  }

  function navigate(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.stopPropagation();
    const { key } = event;
    if (key === "Escape") {
      event.preventDefault();
      if (query && event.target === input.current) setQuery("");
      else close();
      return;
    }
    const items = Array.from(panel.current!.querySelectorAll<HTMLButtonElement>(".library-item"));
    if (event.target === input.current) {
      if (key === "ArrowDown") {
        event.preventDefault();
        items[0]?.focus();
      } else if (key === "Enter" && items[0]) {
        event.preventDefault();
        items[0].click();
      }
      return;
    }
    if ((event.target as Element).matches(".library-star") && (key === "ArrowLeft" || (key === "Tab" && event.shiftKey))) {
      event.preventDefault();
      (event.target as Element).parentElement?.querySelector<HTMLButtonElement>(".library-item")?.focus();
      return;
    }
    const index = items.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    const here = items[index].getBoundingClientRect();
    // Groups have uneven rows. Go to the nearest item in the next row up or down.
    function row(step: 1 | -1) {
      let best: HTMLButtonElement | undefined, edge: number | undefined, gap = Infinity;
      for (let i = index + step; items[i]; i += step) {
        const box = items[i].getBoundingClientRect();
        if (Math.abs(box.top - here.top) < 2) continue;
        edge ??= box.top;
        if (Math.abs(box.top - edge) > 2) break;
        if (Math.abs(box.left - here.left) < gap) {
          gap = Math.abs(box.left - here.left);
          best = items[i];
        }
      }
      return best;
    }
    const next = key === "ArrowRight" ? items[index + 1] : key === "ArrowLeft" ? items[index - 1]
      : key === "ArrowDown" ? row(1) : key === "ArrowUp" ? row(-1) ?? input.current
      : key === "Home" ? items[0] : key === "End" ? items.at(-1) : undefined;
    if (next) {
      event.preventDefault();
      next.focus();
    } else if (key.length === 1 && key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) input.current?.focus();
  }

  return (
    <section ref={panel} className="surface shape-library" data-side={side}
      style={{ "--library-right": `${right}px` } as CSSProperties} role="dialog" aria-label={titles[mode]} onKeyDown={navigate}>
      <header>
        <strong>{titles[mode]}</strong>
        <Button variant="ghost" iconOnly icon={<X />} aria-label="Close shapes" title="Close (Esc)" onClick={close} />
      </header>
      <TextInput ref={input} label="Search shapes" hideLabel type="search" value={query} onChange={setQuery}
        placeholder="Search shapes, servers, AWS…" />
      <span className="library-count" role="status">{query && `${count} ${count === 1 ? "match" : "matches"}`}</span>
      <div className="library-list">
        {groups.filter(group => group.items.length || !query.trim()).map(group => (
          <div key={group.id} role="group" aria-label={group.name}>
            <h3>{group.name}</h3>
            {group.items.length ? <div className="library-grid" data-shelf={group.id === "recents" || group.id === "faves" || group.id === "drawings" ? "" : undefined}>
              {group.items.map(item => {
                const id = item.id, tile = `${group.id}/${id}`, starred = favorites.has(id);
                const asset = "asset" in item ? item.asset : undefined;
                const drawing = "drawing" in item ? item.drawing : undefined;
                return <div key={id} className="library-tile">
                  <button type="button" className="library-item" data-family={drawing ? "drawing" : isIcon(asset) ? "icon" : asset?.resize}
                    tabIndex={-1} aria-label={item.name} title={item.name} aria-pressed={id === current}
                    aria-keyshortcuts={drawing ? "Shift+F10" : undefined}
                    onFocus={() => { show(item); focusTile(tile); }} onPointerEnter={() => show(item)} onClick={() => pick(id)}
                    onContextMenu={drawing ? event => {
                      event.preventDefault();
                      setMenu({ at: { x: event.clientX, y: event.clientY }, origin: event.currentTarget, drawing });
                    } : undefined}
                    onKeyDown={drawing ? event => {
                      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
                      event.preventDefault();
                      event.stopPropagation();
                      const box = event.currentTarget.getBoundingClientRect();
                      setMenu({ at: { x: box.left, y: box.bottom }, origin: event.currentTarget, drawing });
                    } : undefined}>
                    {asset && <ShapeArt asset={asset} />}
                    {drawing && <><DrawingArt drawing={drawing} thumbnail /><span>{drawing.name}</span></>}
                  </button>
                  {mode === "place" && <Button className="library-star" size="sm" variant="ghost" iconOnly
                    icon={<Star fill={starred ? "currentColor" : "none"} />} pressed={starred} tabIndex={tile === focused ? 0 : -1}
                    aria-label={`Favorite ${item.name}`} title={starred ? `Remove ${item.name} from Faves` : `Add ${item.name} to Faves`}
                    onFocus={() => { show(item); focusTile(tile); }} onClick={() => {
                      if (starred && group.id === "faves") input.current?.focus({ preventScroll: true });
                      fave(id);
                    }} />}
                </div>;
              })}
            </div> : <p className="library-empty">{group.empty}</p>}
          </div>
        ))}
        {!count && <p>No shapes match “{query}”. Try a drawing name or a word such as storage.</p>}
      </div>
      <footer aria-hidden="true">
        {shown && count ? <><b>{shown.name}</b> {"asset" in shown ? shown.asset.aliases.slice(0, 3).join(", ") : "Right-click to rename"}</>
          : fixedOrigin ? "Pick a shape to place it at the canvas click" : hints[mode]}
      </footer>
      {menu && <ContextMenu at={menu.at} label="Drawing actions" close={() => {
        setMenu(undefined);
        menu.origin.focus({ preventScroll: true });
      }} actions={[{ label: "Rename", icon: Pencil, run: () => setNaming(menu) }]} />}
      {naming && <DrawingName initial={naming.drawing.name} title="Rename drawing" submit={finishName} close={() => finishName()} />}
    </section>
  );
}
