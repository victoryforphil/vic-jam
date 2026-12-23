import { useState, type MouseEvent } from "react";
import {
  ArrowUpRight, Circle, Diamond, Frame, Hand, Maximize, MousePointer2, NotebookPen, Pin,
  PenTool, RotateCcw, Shapes, Sheet, Square, Type, Workflow, X,
} from "lucide-react";
import { Button } from "../components/instrument/button";
import { Toolbar, ToolbarGroup, ToolbarPopover, ToolbarSeparator } from "../components/instrument/toolbar";
import { CustomFill } from "./custom-fill";
import { ColorSwatches, fillColors } from "./color-swatches";
import { creationFill } from "./creation-style";
import type { ResolvedAppearance } from "./theme";
import "./compact.css";

export const tools = [
  ["select", MousePointer2, "Select", "V"],
  ["hand", Hand, "Pan", "H"],
  ["box", Square, "Box", "R"],
  ["ellipse", Circle, "Ellipse", "O"],
  ["diamond", Diamond, "Decision", "D"],
  ["symbol", Shapes, "More shapes", "/"],
  ["bent", Workflow, "Bent connector", "X"],
  ["straight", ArrowUpRight, "Straight connector", "L"],
  ["yarn", Pin, "Yarn connector", "Y"],
  ["section", Frame, "Section", "Shift+S"],
  ["pen", PenTool, "Pen", "P"],
  ["text", Type, "Text", "T"],
  ["table", Sheet, "Sheet", "B"],
  // The shape library already has a "note", a sheet with a folded corner.
  ["floating-note", NotebookPen, "Floating note", "Shift+N"],
] as const;
const keyLabel = (shortcut: string) => shortcut.replace("Shift+", "⇧");
export type Tool = (typeof tools)[number][0];
const sizes = [
  { label: "Large", width: 224, height: 128 },
  { label: "Medium", width: 168, height: 96 },
  { label: "Small", width: 112, height: 64 },
];
type ShapeOptions = { fill?: string; size: (typeof sizes)[number] };
export const defaults: ShapeOptions = { size: sizes[1] };
const flyoutColors = [...fillColors].reverse();

interface Props {
  compact: boolean;
  tool: Tool;
  choose: (tool: Tool, focus?: "canvas" | "options") => void;
  shape: ShapeOptions;
  setShape: (value: ShapeOptions) => void;
  appearance: ResolvedAppearance;
  recentColors: readonly string[];
  rememberColor: (color: string) => void;
  fit: () => void;
  resetZoom: () => void;
}

function moveOption(panel: HTMLElement, button: HTMLButtonElement, key: string) {
  // Closed popovers inside the panel keep their buttons, such as the screen color picker. Only visible ones count.
  const items = Array.from(panel.querySelectorAll<HTMLButtonElement>("button:not(dialog *)"))
    .filter(item => item.getClientRects().length);
  const index = items.indexOf(button);
  const fills = button.closest(".tool-fills");
  const columns = fills ? getComputedStyle(fills).gridTemplateColumns.split(" ").length : 1;
  const firstFill = fills ? items.length - fills.childElementCount : 0;
  let next = index;
  switch (key) {
    case "Home": next = 0; break;
    case "End": next = items.length - 1; break;
    case "ArrowUp": next = Math.max(firstFill - 1, index - columns); break;
    case "ArrowDown": next += columns; break;
    case "ArrowLeft": next--; break;
    case "ArrowRight": next++; break;
  }
  if (next >= items.length && key === "ArrowDown") panel.hidePopover();
  else items[next]?.focus();
}

function dismiss(event: MouseEvent<HTMLButtonElement>) {
  event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
}

export function DrawingToolbar({ compact, tool, choose, shape, setShape, appearance, recentColors, rememberColor, fit, resetZoom }: Props) {
  const [preview, setPreview] = useState<string>();
  function applyFill(fill: string) {
    if (shape.fill === fill) return;
    setShape({ ...shape, fill });
    rememberColor(fill);
  }

  function drawButton([value, Glyph, label, shortcut]: (typeof tools)[number]) {
    if (!compact) return (
      <Button key={value} variant="ghost" aria-label={label} title={label + " (" + shortcut + ")"}
        aria-keyshortcuts={shortcut} pressed={value === tool} onClick={() => choose(value)}>
        <Glyph />
        <small aria-hidden="true">{keyLabel(shortcut)}</small>
      </Button>
    );

    // A section has no presets: it frames whatever you drag around. More shapes opens its own panel.
    if (value === "section" || value === "symbol" || value === "pen" || value === "text" || value === "table" || value === "floating-note") return (
      <Button key={value} variant="ghost" aria-label={label} title={`${label} (${keyLabel(shortcut)})`}
        aria-keyshortcuts={shortcut} pressed={value === tool} onClick={() => choose(value)}
        icon={<span className="tool-glyph"><Glyph /></span>} iconOnly />
    );

    const connector = value === "bent" || value === "straight" || value === "yarn";
    const navigation = value === "select" || value === "hand";
    const dimensions = `${shape.size.width} × ${shape.size.height}`;
    const title = `${label} (${shortcut})` + (navigation || connector ? "" : ` · ${dimensions}`);
    const automaticFill = creationFill(value, appearance);
    const fill = shape.fill ?? automaticFill;
    return (
      <ToolbarPopover key={value} label={label} pressed={value === tool} side="above" anchor="toolbar"
        aria-keyshortcuts={shortcut}
        icon={<span className="tool-glyph" title={title}>
          <Glyph fill={value === tool && preview ? preview : "none"} />
        </span>}
        onOpen={() => choose(value, "options")}>
        <Button variant="ghost" iconOnly icon={<X />} aria-label="Close tool options"
          title="Close tool options (Esc)" onClick={dismiss} />
        {navigation ? (
          <div className="tool-view">
            <Button variant="ghost" icon={<RotateCcw />} onClick={event => { resetZoom(); dismiss(event); }}>Actual size</Button>
            <Button variant="ghost" icon={<Maximize />} onClick={event => { fit(); dismiss(event); }}>Fit diagram</Button>
          </div>
        ) : connector ? (
          <div className="tool-routes">
            {tools.slice(6, 9).map(([route, RouteIcon, name]) => (
              <Button key={route} variant="ghost" pressed={route === tool}
                icon={<RouteIcon />} onClick={event => { choose(route); dismiss(event); }}>
                {name.replace(" connector", "")}
              </Button>
            ))}
          </div>
        ) : (
          <>
            <div className="tool-sizes" role="group" aria-label="New shape size">
              {sizes.map(size => (
                <Button variant="ghost" key={size.label} pressed={shape.size === size}
                  aria-label={size.label} title={`${size.label} · ${size.width} × ${size.height}`}
                  onClick={() => setShape({ ...shape, size })}>{size.label[0]}</Button>
              ))}
            </div>
            <div className="tool-fills" role="group" aria-label="New shape fill">
              <ColorSwatches recent={recentColors} base={flyoutColors} value={shape.fill} label="Use fill" apply={applyFill} />
              <Button variant="ghost" iconOnly icon={<RotateCcw />} pressed={shape.fill === undefined}
                aria-label="Use theme default fill" title="Use theme default fill"
                onClick={() => setShape({ ...shape, fill: undefined })} />
              <CustomFill fill={fill} custom={!!fill && !fillColors.includes(fill)} preview={setPreview} apply={applyFill} />
            </div>
          </>
        )}
      </ToolbarPopover>
    );
  }
  if (!compact) return <Toolbar label="Drawing tools" className="surface tools">{tools.map(drawButton)}</Toolbar>;

  return (
    <Toolbar label="Drawing tools" appearance="compact" className="surface compact-tools"
      onFocus={event => {
        if (!event.target.matches(":popover-open")) return;
        event.target.querySelector<HTMLButtonElement>(
          ".tool-fills > [aria-pressed=true], .custom-fill[data-custom] > button, .tool-routes > [aria-pressed=true], .tool-view > button:last-child"
        )?.focus();
      }}
      onBlur={event => {
        if (!event.relatedTarget || event.currentTarget.contains(event.relatedTarget)) return;
        event.currentTarget.querySelector<HTMLElement>(":popover-open")?.hidePopover();
      }}
      onKeyDown={event => {
        const panel = event.currentTarget.querySelector<HTMLElement>(":popover-open");
        if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
            event.altKey || event.ctrlKey || event.metaKey) return;
        if (!panel) {
          if (event.key === "Escape") choose("select");
          return;
        }
        if (!(event.target instanceof Element) || event.target.closest("dialog, input, textarea, [contenteditable]")) return;
        if (!event.shiftKey && event.target instanceof HTMLButtonElement && panel.contains(event.target) &&
            ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          moveOption(panel, event.target, event.key);
        } else if (!event.repeat) {
          const combo = (event.shiftKey ? "Shift+" : "") + event.key.toUpperCase();
          const match = tools.find(t => t[3] === combo);
          if (!match) return;
          event.preventDefault();
          panel.hidePopover();
          choose(match[0]);
        }
      }}>
      <ToolbarGroup label="Navigation">{tools.slice(0, 2).map(drawButton)}</ToolbarGroup>
      <ToolbarSeparator />
      <ToolbarGroup label="Shapes and text">{[...tools.slice(2, 6), tools[11], tools[12], tools[13]].map(drawButton)}</ToolbarGroup>
      <ToolbarSeparator />
      <ToolbarGroup label="Connectors">{tools.slice(6, 9).map(drawButton)}</ToolbarGroup>
      <ToolbarSeparator />
      <ToolbarGroup label="Sections and paths">{tools.slice(9, 11).map(drawButton)}</ToolbarGroup>
    </Toolbar>
  );
}
