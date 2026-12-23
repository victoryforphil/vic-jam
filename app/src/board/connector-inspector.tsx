import { ArrowUpRight, ChevronDown, Pin as Pushpin, Trash2, Type, Undo2, Workflow } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Button } from "../components/instrument/button";
import { SegmentedControl } from "../components/instrument/controls";
import { Toolbar, ToolbarGroup, ToolbarPopover, ToolbarSeparator } from "../components/instrument/toolbar";
import { clearSelection } from "./clear-popover";
import { ColorSwatches } from "./color-swatches";
import {
  defaultLineWidth, lineColorNames, lineColors, lineStyles, lineWidths, resolveLine, type LineMarker, type LineStyleName,
} from "./line-style";
import { InlineColorPicker } from "./live-controls";
import type { BoardEdge } from "./model";
import { threadColor, yarnColors } from "./yarn";
import "./connector-inspector.css";

export const routeActions = {
  straight: { name: "Straight", icon: ArrowUpRight },
  bent: { name: "Bent", icon: Workflow },
  yarn: { name: "Yarn", icon: Pushpin },
};
const routes = ["straight", "bent", "yarn"] as const;
const strokeNames: Record<LineStyleName, string> = { solid: "Solid", dashed: "Dashed", dotted: "Dotted" };
const ends = [
  { value: "none-none", name: "None" }, { value: "arrow-none", name: "Start" },
  { value: "none-arrow", name: "End" }, { value: "arrow-arrow", name: "Both ends" },
] as const;

export type LinePatch = Partial<Pick<BoardEdge, "color" | "lineWidth" | "lineStyle" | "startMarker" | "endMarker">>;

/** A sample of the stroke. Dashes stay short enough to repeat at this size, and heavy lines are capped to fit. */
function StrokeSample({ dash, width, length = 26 }: { dash: LineStyleName; width: number; length?: number }) {
  const weight = Math.min(width, dash === "solid" ? 8 : 4);
  return <svg width={length} height="16" viewBox={`0 0 ${length} 16`} aria-hidden="true">
    <line x1="2" y1="8" x2={length - 2} y2="8" stroke="currentColor" strokeWidth={weight}
      strokeDasharray={dash === "dashed" ? "6 4" : dash === "dotted" ? `0 ${weight * 1.4 + 2}` : undefined} strokeLinecap={dash === "dotted" ? "round" : "butt"} />
  </svg>;
}

function EndsSample({ start, end, flip }: { start: boolean; end: boolean; flip: boolean }) {
  return <svg width="26" height="16" viewBox="0 0 26 16" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" style={flip ? { transform: "scaleX(-1)" } : undefined}>
    <path d={"M3 8H23" + (start ? "M8 3.5L3 8L8 12.5" : "") + (end ? "M18 3.5L23 8L18 12.5" : "")} />
  </svg>;
}

/** What the control changes, drawn as it is now, with a caret that says there is more behind it. */
const Preview = ({ children }: { children: ReactNode }) =>
  <span className="connector-preview">{children}<ChevronDown className="connector-caret" /></span>;

const choice = (name: string, sample?: ReactNode) =>
  <span className="connector-choice" title={name}>{sample}<span className="iu-sr">{name}</span></span>;

/** Focus lands on the current choice, so the arrow keys work as soon as a panel opens. */
const currentChoice = (panel: string): RefObject<HTMLElement | null> => ({
  get current() {
    return document.querySelector<HTMLElement>(`.${panel} :is(input:checked, .iu-button[aria-pressed=true])`);
  },
});
const focusColor = currentChoice("connector-colors"), focusStroke = currentChoice("connector-stroke"),
  focusEnds = currentChoice("connector-ends");

/** Left and Right step through the swatches. Tab still leaves for the next control. */
function stepSwatches(event: KeyboardEvent<HTMLElement>) {
  const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
  const keys = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(":scope > .iu-button"));
  const index = keys.indexOf(event.target as HTMLElement);
  if (!by || index < 0) return;
  event.preventDefault();
  keys[(index + by + keys.length) % keys.length].focus();
}

/** The custom picker is tall enough to flip over the line it is coloring. Move it clear when it does. */
function clearLine(panel: HTMLElement) {
  delete panel.dataset.clear;
  const board = panel.closest(".jam");
  const line = board?.querySelector(".wires .chosen .line");
  if (!board || !line || !panel.matches(":popover-open") || !panel.querySelector(".inline-color")) return;
  const { left, right, top, bottom } = panel.getBoundingClientRect(), art = line.getBoundingClientRect();
  if (left < art.right && art.left < right && top < art.bottom && art.top < bottom) clearSelection(panel, [line]);
}

/**
 * One bar for a selected connector. Routes, the label and Delete are a single press. Color, stroke and
 * arrowheads show their current look and open a panel. Every choice applies as it is made, so each is
 * one undo step.
 */
export function ConnectorInspector({ edge, flip, side, recent, bar, setRoute, resetRoute, applyLine, applyYarn, preview,
  editLabel, remove, history, leave }: {
  edge: BoardEdge;
  /** The line runs right to left on screen, so its arrowhead samples do too. */
  flip: boolean;
  /** Panels open on this side of the bar, away from the line. */
  side: "above" | "below";
  recent: readonly string[];
  bar: RefObject<HTMLDivElement | null>;
  setRoute: (route: BoardEdge["route"]) => void;
  resetRoute: () => void;
  applyLine: (patch: LinePatch) => void;
  applyYarn: (color: string) => void;
  preview: (color?: string) => void;
  editLabel: () => void;
  remove: () => void;
  history: (redo: boolean) => void;
  /** Return the keyboard to the canvas. */
  leave: () => void;
}) {
  const [mixing, setMixing] = useState(false);
  const mixer = useRef<HTMLDivElement>(null);
  const byPointer = useRef(false);
  const exit = useRef(leave);
  useLayoutEffect(() => { exit.current = leave; });
  useLayoutEffect(() => {
    const root = bar.current, content = mixer.current;
    const panel = content?.closest<HTMLElement>("[popover]");
    if (!root || !content || !panel) return;
    const place = () => clearLine(panel);
    // After a pointer opened a panel, closing it hands the keyboard to the canvas, as other panels do.
    // From the keyboard, focus stays on the trigger so the arrow keys carry on along the bar.
    const toggled = (event: Event) => {
      const target = event.target as HTMLElement;
      if ((event as ToggleEvent).newState === "open") return place();
      const active = document.activeElement;
      if (byPointer.current && (active === document.body || active === target.previousElementSibling || target.contains(active))) exit.current();
    };
    const observer = new ResizeObserver(place);
    observer.observe(content);
    root.addEventListener("toggle", toggled, true);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      root.removeEventListener("toggle", toggled, true);
      window.removeEventListener("resize", place);
    };
  }, [bar]);
  const line = resolveLine(edge);
  const yarn = edge.route === "yarn";
  const base = yarn ? yarnColors : lineColors;
  const color = yarn ? threadColor(edge.color) : line.color?.toLowerCase();
  const custom = !!color && !base.includes(color);
  const colorLabel = yarn ? "Yarn color" : "Line color";
  const colorName = color ? lineColorNames[base.indexOf(color)] ?? color.toUpperCase() : "Auto";
  const applyColor = yarn ? applyYarn : (next: string) => applyLine({ color: next });
  const widths = Array.from(new Set([...lineWidths, line.width])).sort((a, b) => a - b);
  const markers = `${line.start}-${line.end}`;

  return <div ref={bar} className="surface connector-inspector" onPointerDownCapture={event => {
    if ((event.target as Element).closest("[aria-haspopup]")) byPointer.current = true;
  }} onKeyDownCapture={event => {
    if ((event.target as Element).closest("[aria-haspopup]")) byPointer.current = false;
  }} onClick={event => {
    // After a pointer press, Delete and the tool keys go to the canvas. Panels and keyboard users keep focus.
    if (event.detail && !(event.target as Element).closest(".iu-toolbar-popover, [aria-haspopup]")) leave();
  }} onKeyDown={event => {
    const target = event.target as Element;
    if (event.nativeEvent.isComposing || target.closest("input:not([type=radio], [type=range])")) return;
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && !event.altKey && (key === "z" || key === "y" && !event.shiftKey)) {
      event.preventDefault();
      history(key === "y" || event.shiftKey);
    } else if (key === "escape" && !event.currentTarget.querySelector(":popover-open")) {
      event.preventDefault();
      leave();
    }
  }}>
    <Toolbar label="Connector">
      <ToolbarGroup label="Route">
        {routes.map(route => {
          const { name, icon: Icon } = routeActions[route];
          return <Button key={route} variant="ghost" iconOnly icon={<Icon />} aria-label={name} title={name}
            pressed={edge.route === route} onClick={() => { if (edge.route !== route) setRoute(route); }} />;
        })}
        {(edge.bend !== undefined || edge.bendAt !== undefined) && <Button variant="ghost" iconOnly icon={<Undo2 />}
          aria-label="Reset route" title="Reset to automatic route (Shift+R)" aria-keyshortcuts="Shift+R"
          onClick={() => { resetRoute(); leave(); }} />}
      </ToolbarGroup>
      <ToolbarSeparator />
      <ToolbarGroup label="Style">
        <ToolbarPopover label={`${colorLabel}: ${colorName}`} side={side} anchor="toolbar" initialFocus={focusColor}
          onOpen={() => setMixing(custom)}
          icon={<Preview><span className="connector-chip" style={{ background: color ?? "var(--wire)" }} /></Preview>}>
          <div ref={mixer} className="connector-panel">
            <div className="connector-colors" role="group" aria-label={colorLabel} onKeyDown={stepSwatches}>
              {!yarn && <Button variant="ghost" className="connector-auto" pressed={!color}
                title="Follow the light or dark appearance" onClick={() => applyLine({ color: undefined })}>Auto</Button>}
              <ColorSwatches recent={recent} base={base} value={color} label={colorLabel} apply={applyColor} />
              <Button variant="ghost" className="color-swatch connector-custom" pressed={custom} aria-expanded={mixing}
                aria-label="Custom color" title="Custom color" onClick={() => setMixing(!mixing)} />
            </div>
            {mixing && <InlineColorPicker key={edge.id} label={`Custom ${colorLabel.toLowerCase()}`} value={color ?? "#414e5b"}
              onPreview={preview} onCommit={applyColor} />}
          </div>
        </ToolbarPopover>
        {!yarn && <>
          <ToolbarPopover label={`Stroke: ${strokeNames[line.dash]}, ${line.width} px`} side={side} anchor="toolbar"
            initialFocus={focusStroke} icon={<Preview><StrokeSample dash={line.dash} width={line.width} /></Preview>}>
            <div className="connector-panel connector-stroke">
              <SegmentedControl<LineStyleName> label="Stroke style" value={line.dash}
                choices={lineStyles.map(value => ({ value, label: choice(strokeNames[value], <StrokeSample dash={value} width={2} length={44} />) }))}
                onChange={lineStyle => applyLine({ lineStyle })} />
              <SegmentedControl label="Weight" className="connector-weights" value={String(line.width)}
                choices={widths.map(width => ({
                  value: String(width),
                  label: <span className="connector-choice" title={`${width} px`}>
                    <span className="connector-weight" style={{ height: Math.min(width, 12) }} />{width}<span className="iu-sr"> px</span>
                  </span>,
                }))}
                onChange={value => applyLine({ lineWidth: value === String(defaultLineWidth) ? undefined : Number(value) })} />
            </div>
          </ToolbarPopover>
          <ToolbarPopover label={`Arrowheads: ${ends.find(item => item.value === markers)!.name}`} side={side} anchor="toolbar"
            initialFocus={focusEnds}
            icon={<Preview><EndsSample start={line.start === "arrow"} end={line.end === "arrow"} flip={flip} /></Preview>}>
            <div className="connector-panel connector-ends">
              <SegmentedControl label="Arrowheads" value={markers} choices={ends.map(({ value, name }) => ({
                value, label: choice(name, <EndsSample start={value.startsWith("arrow")} end={value.endsWith("arrow")} flip={flip} />),
              }))} onChange={value => {
                const [startMarker, endMarker] = value.split("-") as LineMarker[];
                applyLine({ startMarker, endMarker });
              }} />
            </div>
          </ToolbarPopover>
        </>}
      </ToolbarGroup>
      <ToolbarSeparator />
      <Button variant="ghost" className="connector-label" icon={<Type />} aria-label="Edit label" title="Edit label (Enter)"
        onClick={editLabel}>Label</Button>
      <Button variant="ghost" iconOnly icon={<Trash2 />} aria-label="Delete" title="Delete" onClick={remove} />
    </Toolbar>
  </div>;
}
