import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { Button } from "../components/instrument/button";
import { TextInput } from "../components/instrument/fields";
import type { BoardNode } from "./model";
import { isIcon, labelArea, searchShapes, shapeAsset, type ShapeAsset } from "./shapes";
import { detailInk, readableInk } from "./theme";
import "./shape-library.css";

/** Library artwork filling its box. The markup is bundled with the app, never read from a board. */
export function ShapeArt({ asset, className, style }: { asset: ShapeAsset; className?: string; style?: CSSProperties }) {
  return <svg className={className} style={style} width="100%" height="100%" aria-hidden="true"
    viewBox={asset.frame.join(" ")} preserveAspectRatio="none" strokeLinecap="round" strokeLinejoin="round"
    dangerouslySetInnerHTML={{ __html: asset.art }} />;
}

export function SymbolArt({ node, fill }: { node: BoardNode; fill?: string }) {
  const asset = shapeAsset(node);
  if (asset) return <ShapeArt asset={asset} className="outline" style={{ fill: fill ?? "#fff", color: detailInk(fill) }} />;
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
export function symbolCaption(node: BoardNode, fill?: string): CSSProperties {
  const asset = shapeAsset(node), area = labelArea(node);
  if (isIcon(asset)) return { color: "var(--ink)" };
  if (!area) return { color: readableInk(fill) };
  const percent = (value: number) => `${value * 100}%`;
  return {
    color: area.canvas ? "var(--ink)" : readableInk(fill), position: "absolute", padding: 0,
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

export function ShapeLibrary({ mode, side, right, current, pick, close }: {
  mode: LibraryMode;
  side: "left" | "right";
  /** Distance from the window edge, clear of the notes panel. */
  right: number;
  current?: string;
  pick: (id: string) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [shown, show] = useState<ShapeAsset>();
  const panel = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const groups = searchShapes(query);
  const count = groups.reduce((sum, group) => sum + group.assets.length, 0);
  useEffect(() => input.current?.focus({ preventScroll: true }), [mode]);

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
        {groups.map(group => (
          <div key={group.id} role="group" aria-label={group.name}>
            <h3>{group.name}</h3>
            <div className="library-grid">
              {group.assets.map(asset => (
                <button key={asset.id} type="button" className="library-item" data-family={isIcon(asset) ? "icon" : asset.resize}
                  tabIndex={-1} aria-label={asset.name} title={asset.name} aria-pressed={asset.id === current}
                  onFocus={() => show(asset)} onPointerEnter={() => show(asset)} onClick={() => pick(asset.id)}>
                  <ShapeArt asset={asset} />
                </button>
              ))}
            </div>
          </div>
        ))}
        {!count && <p>No shapes match “{query}”. Try a broader word, such as storage or arrow.</p>}
      </div>
      <footer aria-hidden="true">
        {shown && count ? <><b>{shown.name}</b> {shown.aliases.slice(0, 3).join(", ")}</> : hints[mode]}
      </footer>
    </section>
  );
}
