import { SlidersHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../components/instrument/button";
import { ColorPicker } from "../components/instrument/color-picker";
import { RangeSlider, Select } from "../components/instrument/fields";
import { ToolbarPopover } from "../components/instrument/toolbar";
import { fillColors } from "./color-swatches";
import type { BoardNode } from "./model";
import { appearanceEdits, appearanceFor, backgrounds, canStyle, frames, type AppearanceKey, type ShapeAppearance } from "./shape-appearance";
import "./appearance-tools.css";

const titles = { none: "None", solid: "Solid", hatch: "Hatch", dashed: "Dashed", dotted: "Dotted" };
const backgroundColors = ["#ffffff", "#ffefac", "#ffd9c2", "#e4dcff", "#c9e5ff", "#bdeedd", "#222833"];
const frameColors = ["#414e5b", "#7b5bc1", "#216fc0", "#227355", "#bd4c52", "#ffffff"];
const swatchNames = {
  backgroundColor: ["White", "Yellow", "Peach", "Lavender", "Blue", "Mint", "Charcoal"],
  frameColor: ["Slate", "Purple", "Blue", "Green", "Red", "White"],
};

// The stock positioning clears the trigger, but the toolbar itself sits by the
// selected shape. Keep that artwork visible while adjusting its paint.
function clearSelection(panel: HTMLElement) {
  const anchor = panel.previousElementSibling?.getBoundingClientRect();
  const board = panel.closest(".jam");
  const targets = Array.from(board?.querySelectorAll(".shape.selected[data-style-target]") ?? [], node => node.getBoundingClientRect());
  if (!anchor || !targets.length) return;
  const selection = {
    left: Math.min(...targets.map(rect => rect.left)), right: Math.max(...targets.map(rect => rect.right)),
    top: Math.min(...targets.map(rect => rect.top)), bottom: Math.max(...targets.map(rect => rect.bottom)),
  };
  const gap = 12, width = panel.offsetWidth, height = panel.scrollHeight + 2;
  const left = Math.max(gap, Math.min(innerWidth - width - gap, anchor.left + (anchor.width - width) / 2));
  const rightRoom = innerWidth - selection.right, leftRoom = selection.left;
  const above = Math.min(anchor.top, selection.top) - gap;
  const below = Math.max(anchor.bottom, selection.bottom) + gap;
  let x = left, y: number, max: number;
  if (height <= innerHeight - below - gap && anchor.bottom >= selection.bottom) {
    y = below; max = innerHeight - below - gap;
  } else if (height <= above - gap && anchor.top <= selection.top) {
    y = above - height; max = above - gap;
  } else if (Math.max(leftRoom, rightRoom) >= width + 2 * gap) {
    x = rightRoom >= leftRoom ? selection.right + gap : selection.left - width - gap;
    max = innerHeight - 2 * gap;
    y = Math.min(anchor.bottom + gap, Math.max(gap, innerHeight - Math.min(height, max) - gap));
  } else if (above > innerHeight - below) {
    max = Math.max(100, above - gap); y = Math.max(gap, above - Math.min(height, max));
  } else {
    max = Math.max(100, innerHeight - below - gap); y = Math.min(below, innerHeight - max - gap);
  }
  for (const [key, value] of Object.entries({ left: x, top: y, height: max })) {
    panel.style.setProperty(`--appearance-${key}`, `${value}px`);
  }
}

export function AppearanceTools({ nodes, selectionSize, preview, apply, focusCanvas }: {
  nodes: BoardNode[]; selectionSize: number;
  preview: (changes?: ShapeAppearance) => void;
  apply: (changes: ShapeAppearance) => boolean;
  focusCanvas: () => void;
}) {
  const [draft, setDraft] = useState<ShapeAppearance>({});
  const content = useRef<HTMLDivElement>(null);
  const opacity = useRef<HTMLInputElement>(null);
  const ids = nodes.length;
  const fills = nodes.filter(node => canStyle(node, "background")).length;
  const outlines = nodes.filter(node => canStyle(node, "frame")).length;
  const hasEdits = appearanceEdits(nodes, draft).length > 0;

  useLayoutEffect(() => {
    const panel = content.current?.closest<HTMLElement>("[popover]");
    if (!panel) return;
    const place = () => { if (panel.matches(":popover-open")) clearSelection(panel); };
    const observer = new ResizeObserver(place);
    function toggle(event: Event) {
      if ((event as ToggleEvent).newState === "open") {
        place();
        if (content.current) observer.observe(content.current);
        window.addEventListener("resize", place);
      } else {
        observer.disconnect();
        window.removeEventListener("resize", place);
        setDraft({});
        preview();
      }
    }
    panel.addEventListener("toggle", toggle);
    return () => {
      panel.removeEventListener("toggle", toggle);
      observer.disconnect();
      window.removeEventListener("resize", place);
      preview();
    };
  }, [preview]);

  function set(change: ShapeAppearance) {
    const next = { ...draft, ...change };
    setDraft(next);
    preview(next);
  }

  function current<K extends AppearanceKey>(key: K) {
    const values = nodes.filter(node => canStyle(node, key)).map(node => appearanceFor(node)[key]);
    const first = values[0];
    const mixed = draft[key] === undefined && values.some(value => value !== first);
    return { value: draft[key] ?? (mixed ? undefined : first), mixed };
  }

  function slider(key: "opacity" | "backgroundAlpha", label: string) {
    const { value, mixed } = current(key);
    return <RangeSlider ref={key === "opacity" ? opacity : undefined} label={label} min={0} max={100}
      value={value ?? 50} format={number => mixed ? "Mixed" : `${number}%`}
      onChange={number => set({ [key]: number })} />;
  }

  function color(key: "backgroundColor" | "frameColor", label: string, colors: string[]) {
    const { value, mixed } = current(key);
    const active = typeof value === "string" ? value.toLowerCase() : undefined;
    return <div className="shape-paint-color">
      <div className="shape-paint-swatches" role="group" aria-label={`${label} presets`}>
        {colors.map((hex, index) => <Button key={hex} variant="ghost" className="color-swatch" iconOnly
          icon={<span className="shape-paint-chip" style={{ backgroundColor: hex }} />} pressed={hex === active}
          aria-label={`${label}: ${swatchNames[key][index]}`} title={swatchNames[key][index]}
          onClick={() => set({ [key]: hex })} />)}
      </div>
      {mixed && <span className="shape-paint-mixed">Mixed colors</span>}
      <ColorPicker label={`Custom ${label.toLowerCase()}`} value={active ?? (key === "frameColor" ? frameColors[0] : fillColors[0])}
        onPreview={hex => preview(hex ? { ...draft, [key]: hex } : draft)} onChange={hex => set({ [key]: hex })} />
    </div>;
  }

  const background = current("background");
  const frame = current("frame");
  const width = current("frameWidth");
  const widths = Array.from(new Set([1, 2, 4, 8, 12, 16, typeof width.value === "number" ? width.value : 2])).sort((a, b) => a - b);
  function close() { content.current?.closest<HTMLElement>("[popover]")?.hidePopover(); }

  return <ToolbarPopover label="Appearance" side="below" initialFocus={opacity}
    icon={<span className="shape-appearance-trigger"><SlidersHorizontal /><span>Appearance</span></span>}>
    <div ref={content} className="shape-appearance" onKeyDown={event => {
      if (event.target instanceof Element && event.target.closest("dialog[open]")) event.stopPropagation();
    }}>
      <header><strong>Appearance</strong>
        <span>{ids === selectionSize ? (ids === 1 ? "1 item" : `${ids} items`) : `${ids} of ${selectionSize} items`}</span>
      </header>
      {ids < selectionSize && <p>Only shapes and text in this selection will change.</p>}
      {slider("opacity", "Object opacity")}
      {fills > 0 && <fieldset>
        <legend>Background{fills < ids && <small> · {fills} fillable</small>}</legend>
        <Select label="Background style" hideLabel value={String(background.value ?? "")} placeholder="Mixed"
          options={backgrounds.map(value => ({ value, label: titles[value] }))}
          onChange={value => set({ background: value as ShapeAppearance["background"] })} />
        {background.value !== "none" && <>
          {color("backgroundColor", "Background color", backgroundColors)}
          {slider("backgroundAlpha", "Fill opacity")}
        </>}
      </fieldset>}
      {outlines > 0 && <fieldset>
        <legend>Frame <small>· Outline{outlines < ids ? ` · ${outlines} supported` : ""}</small></legend>
        <div className="shape-frame-fields">
          <Select label="Frame style" hideLabel value={String(frame.value ?? "")} placeholder="Mixed"
            options={frames.map(value => ({ value, label: titles[value] }))}
            onChange={value => set({ frame: value as ShapeAppearance["frame"] })} />
          {frame.value !== "none" &&
            <Select label="Frame weight" hideLabel value={String(width.value ?? "")} placeholder="Mixed weight"
              options={widths.map(value => ({ value: String(value), label: `${value} px` }))}
              onChange={value => set({ frameWidth: Number(value) })} />}
        </div>
        {frame.value !== "none" && color("frameColor", "Frame color", frameColors)}
      </fieldset>}
      <footer>
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={!hasEdits} onClick={event => {
          if (!apply(draft)) return;
          close();
          if (event.detail) focusCanvas();
        }}>Apply</Button>
      </footer>
    </div>
  </ToolbarPopover>;
}
