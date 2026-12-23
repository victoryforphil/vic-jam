import { Ban, Check, ChevronDown } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../components/instrument/button";
import { SegmentedControl } from "../components/instrument/controls";
import { ClearPopover } from "./clear-popover";
import { InlineColorPicker, LiveRange, CommittedNumber } from "./live-controls";
import { readableInk } from "./theme";
import type { BoardNode } from "./model";
import { appearanceFor, backgrounds, canStyle, frames, maxFrameWidth, type AppearanceKey, type ShapeAppearance } from "./shape-appearance";
import "./appearance-tools.css";

const backgroundColors = ["#ffffff", "#ffefac", "#ffd9c2", "#e4dcff", "#c9e5ff", "#bdeedd", "#222833"];
const frameColors = ["#414e5b", "#7b5bc1", "#216fc0", "#227355", "#bd4c52", "#ffffff"];
const swatchNames = {
  backgroundColor: ["White", "Yellow", "Peach", "Lavender", "Blue", "Mint", "Charcoal"],
  frameColor: ["Slate", "Purple", "Blue", "Green", "Red", "White"],
};
const weights = ["1", "2", "4", "8"];

const glyph = (title: string, drawing: ReactNode) => <span title={title} className="style-glyph">
  <svg viewBox="0 0 20 12" width="20" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">{drawing}</svg>
  <span className="iu-sr">{title}</span>
</span>;
const backgroundChoices = [
  { value: "none", label: <span title="No fill" className="style-glyph"><Ban size={14} aria-hidden="true" /><span className="iu-sr">None</span></span> },
  { value: "solid", label: glyph("Solid", <rect x="3" y="1" width="14" height="10" rx="2" fill="currentColor" stroke="none" />) },
  { value: "hatch", label: glyph("Hatch", <><rect x="3" y="1" width="14" height="10" rx="2" strokeWidth="1.2" /><path d="M6 11 12 1M10 11 16 1M3 8 7 2" strokeWidth="1.2" /></>) },
] satisfies { value: typeof backgrounds[number]; label: ReactNode }[];
const frameChoices = [
  { value: "none", label: <span title="No outline" className="style-glyph"><Ban size={14} aria-hidden="true" /><span className="iu-sr">None</span></span> },
  { value: "solid", label: glyph("Solid", <path d="M2 6h16" />) },
  { value: "dashed", label: glyph("Dashed", <path d="M1 6h5M8 6h5M15 6h4" />) },
  { value: "dotted", label: glyph("Dotted", <path d="M2 6h.1M6 6h.1M10 6h.1M14 6h.1M18 6h.1" strokeLinecap="round" strokeWidth="2.6" />) },
] satisfies { value: typeof frames[number]; label: ReactNode }[];

type PaintKey = "backgroundColor" | "frameColor";

function Swatch({ color, name, selected, onPick }: { color: string; name: string; selected: boolean; onPick: () => void }) {
  return <Button variant="ghost" className="color-swatch" iconOnly pressed={selected} aria-label={name} title={name}
    icon={<span className="shape-paint-chip" style={{ backgroundColor: color, color: readableInk(color) }}>{selected && <Check size={11} strokeWidth={3} />}</span>}
    onClick={onPick} />;
}

export function AppearanceTools({ nodes, selectionSize, recent, preview, apply, undo }: {
  nodes: BoardNode[]; selectionSize: number;
  /** Committed colors only, newest first. */
  recent: readonly string[];
  preview: (changes?: ShapeAppearance) => void;
  /** Writes one history entry. Choosing a color also reveals a hidden fill or outline. */
  apply: (changes: ShapeAppearance, reveal?: boolean) => boolean;
  undo: (redo: boolean) => void;
}) {
  // What the controls show while a gesture previews. Committed values come straight from the nodes.
  const [live, setLive] = useState<ShapeAppearance>({});
  const [custom, setCustom] = useState<PaintKey>();
  const ids = nodes.length;
  const fills = nodes.filter(node => canStyle(node, "backgroundColor")).length;
  const outlines = nodes.filter(node => canStyle(node, "frame")).length;

  // A selection change or unmount mid-gesture must never leave a stale preview on the board.
  useEffect(() => () => preview(undefined), [preview]);

  function previewing(changes?: ShapeAppearance) {
    setLive(changes ?? {});
    preview(changes);
  }
  const commit = (changes: ShapeAppearance, reveal = false) => { apply(changes, reveal); };

  function current<K extends AppearanceKey>(key: K) {
    const values = nodes.filter(node => canStyle(node, key)).map(node => appearanceFor(node)[key]);
    const first = values[0];
    const mixed = live[key] === undefined && values.some(value => value !== first && !(typeof value === "string" && typeof first === "string" && value.toLowerCase() === first.toLowerCase()));
    return { value: live[key] ?? (mixed ? undefined : first), mixed, count: new Set(values.map(value => String(value).toLowerCase())).size };
  }

  const background = current("background");
  const frame = current("frame");
  const width = current("frameWidth");
  const opacity = current("opacity");
  const alpha = current("backgroundAlpha");

  function paint(key: PaintKey, label: string, presets: string[]) {
    const { value, mixed, count } = current(key);
    const active = typeof value === "string" ? value.toLowerCase() : undefined;
    const known = !active || presets.includes(active) || recent.includes(active);
    const open = custom === key;
    return <>
      <div className="appearance-swatches" role="group" aria-label={`${label} presets`}>
        {presets.map((hex, index) => <Swatch key={hex} color={hex} name={`${label}: ${swatchNames[key][index]}`}
          selected={hex === active} onPick={() => commit({ [key]: hex }, true)} />)}
        <Button variant="ghost" className="color-swatch appearance-custom" iconOnly pressed={open || !known}
          aria-expanded={open} aria-label={`Custom ${label.toLowerCase()}`} title={`Custom ${label.toLowerCase()}`}
          icon={<span className="shape-paint-chip" style={known ? undefined : { boxShadow: `inset 0 0 0 5px ${active}` }} />}
          onClick={() => setCustom(open ? undefined : key)} />
      </div>
      {(recent.length > 0 || mixed) && <div className="appearance-recent">
        {recent.length > 0 && <><span>Recent</span><div role="group" aria-label={`Recent ${label.toLowerCase()} colors`}>
          {recent.map(hex => <Swatch key={hex} color={hex} name={`Recent: ${hex.toUpperCase()}`} selected={hex === active}
            onPick={() => commit({ [key]: hex }, true)} />)}
        </div></>}
        {mixed && <strong>Mixed · {count} colors</strong>}
      </div>}
      {open && <InlineColorPicker label={`Custom ${label.toLowerCase()}`} value={active}
        onPreview={hex => previewing(hex ? { [key]: hex } : undefined)}
        onCommit={hex => commit({ [key]: hex }, true)} />}
    </>;
  }

  const fillChip = nodes.find(node => canStyle(node, "backgroundColor"));
  const frameChip = nodes.find(node => canStyle(node, "frame"));
  const fillShown = fillChip && appearanceFor(fillChip);
  const frameShown = frameChip && appearanceFor(frameChip);
  const icon = <span className="appearance-trigger">
    <span className="appearance-fill" data-none={!fillShown || fillShown.background === "none" || undefined}
      data-mixed={background.mixed || fills > 0 && current("backgroundColor").mixed || undefined}
      style={{ backgroundColor: fillShown?.backgroundColor }} />
    <span className="appearance-ring" data-none={frameShown?.frame === "none" || undefined}
      data-mixed={frame.mixed || current("frameColor").mixed || undefined}
      style={{ borderColor: frameShown?.frameColor ?? "var(--iu-text-1)" }} />
    <ChevronDown size={12} aria-hidden="true" />
  </span>;

  return <div className="appearance-root">
    <ClearPopover label="Appearance" icon={icon} onClose={() => {
      previewing(undefined);
      setCustom(undefined);
    }}>
      <div className="shape-appearance" onKeyDown={event => {
        if (!(event.metaKey || event.ctrlKey) || event.altKey || !/^[zy]$/i.test(event.key)) return;
        // Typed text keeps its own undo. Everything else edits the board, as on the canvas.
        if (event.target instanceof HTMLTextAreaElement ||
            event.target instanceof HTMLInputElement && /^(text|number|search|url|email|tel|password)$/.test(event.target.type)) return;
        event.preventDefault();
        event.stopPropagation();
        undo(event.key.toLowerCase() === "y" || event.shiftKey);
      }}>
        <header><strong>Appearance</strong>
          <span>{ids === selectionSize ? (ids === 1 ? "1 item" : `${ids} items`) : `${ids} of ${selectionSize} · ${selectionSize - ids} skipped`}</span>
        </header>
        {fills > 0 && <section aria-label="Fill">
          <div className="appearance-head">
            <h3>Fill{fills < ids && <small> · {fills} of {ids}</small>}</h3>
            <SegmentedControl<typeof backgrounds[number]> label="Fill style" size="sm" choices={backgroundChoices}
              value={(background.value ?? "") as typeof backgrounds[number]} onChange={value => commit({ background: value })} />
          </div>
          {background.value !== "none" && <>
            {paint("backgroundColor", "Fill", backgroundColors)}
            <LiveRange label="Opacity" min={0} max={100} unit="%" value={Number(alpha.value ?? 50)} mixed={alpha.mixed}
              onPreview={value => previewing(value === undefined ? undefined : { backgroundAlpha: value })}
              onCommit={value => commit({ backgroundAlpha: value })} />
          </>}
        </section>}
        {outlines > 0 && <section aria-label="Stroke">
          <div className="appearance-head">
            <h3>Stroke{outlines < ids && <small> · {outlines} of {ids}</small>}</h3>
            <SegmentedControl<typeof frames[number]> label="Stroke style" size="sm" choices={frameChoices}
              value={(frame.value ?? "") as typeof frames[number]} onChange={value => commit({ frame: value })} />
          </div>
          {frame.value !== "none" && <>
            {paint("frameColor", "Stroke", frameColors)}
            <div className="appearance-weight">
              <span>Weight</span>
              <SegmentedControl label="Stroke weight" size="sm" choices={weights.map(value => ({ value, label: value }))}
                value={String(width.value ?? "")} onChange={value => commit({ frameWidth: Number(value) })} />
              <CommittedNumber label="Custom stroke weight" min={1} max={maxFrameWidth} unit="px" integer={false}
                value={Number(width.value ?? 2)} mixed={width.mixed} onCommit={value => commit({ frameWidth: value })} />
            </div>
          </>}
        </section>}
        <section aria-label="Layer">
          <LiveRange label="Layer" min={0} max={100} unit="%" value={Number(opacity.value ?? 50)} mixed={opacity.mixed}
            onPreview={value => previewing(value === undefined ? undefined : { opacity: value })}
            onCommit={value => commit({ opacity: value })} />
        </section>
        <footer>Applies instantly · <kbd>{/Mac/.test(navigator.platform) ? "⌘Z" : "Ctrl Z"}</kbd> undo · <kbd>Esc</kbd> close</footer>
      </div>
    </ClearPopover>
  </div>;
}
