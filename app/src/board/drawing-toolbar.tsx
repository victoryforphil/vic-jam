import { useState, type MouseEvent } from "react";
import {
  ArrowUpRight, Check, Circle, Diamond, Hand, Maximize, MousePointer2,
  RotateCcw, Square, Workflow, X,
} from "lucide-react";
import { Button } from "../components/instrument/button";
import { Toolbar, ToolbarGroup, ToolbarPopover, ToolbarSeparator } from "../components/instrument/toolbar";
import { CustomFill } from "./custom-fill";
import "./compact.css";

export const tools = [
  ["select", MousePointer2, "Select", "V"],
  ["hand", Hand, "Pan", "H"],
  ["box", Square, "Box", "R"],
  ["ellipse", Circle, "Ellipse", "O"],
  ["diamond", Diamond, "Decision", "D"],
  ["bent", Workflow, "Bent connector", "X"],
  ["straight", ArrowUpRight, "Straight connector", "L"],
] as const;
export type Tool = (typeof tools)[number][0];
export const colors = ["#ffffff", "#ffefac", "#fdd2c0", "#ffcfdf", "#e0d6ff", "#c9e5ff", "#bdeedd"];
const sizes = [
  { label: "Small", width: 112, height: 64 },
  { label: "Medium", width: 168, height: 96 },
  { label: "Large", width: 224, height: 128 },
];
export const defaults = { fill: colors[0], size: sizes[1] };

export function useCompactLayout() {
  const key = "vic-jam:toolbar-layout";
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem(key) === "compact"; }
    catch { return false; }
  });
  function toggle() {
    setCompact(!compact);
    try { localStorage.setItem(key, compact ? "full" : "compact"); }
    catch { /* Keep the layout for this session if local storage is disabled. */ }
  }
  return [compact, toggle] as const;
}

interface Props {
  compact: boolean;
  tool: Tool;
  choose: (tool: Tool) => void;
  shape: typeof defaults;
  setShape: (value: typeof defaults) => void;
  fit: () => void;
  resetZoom: () => void;
}

function dismiss(event: MouseEvent<HTMLButtonElement>) {
  event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
}

export function DrawingToolbar({ compact, tool, choose, shape, setShape, fit, resetZoom }: Props) {
  const [preview, setPreview] = useState<string>();
  function drawButton([value, Glyph, label, shortcut]: (typeof tools)[number]) {
    if (!compact) return (
      <Button key={value} variant="ghost" aria-label={label} title={label + " (" + shortcut + ")"}
        pressed={value === tool} onClick={() => choose(value)}>
        <Glyph />
        <small aria-hidden="true">{shortcut}</small>
      </Button>
    );

    const connector = value === "bent" || value === "straight";
    const navigation = value === "select" || value === "hand";
    const dimensions = `${shape.size.width} × ${shape.size.height}`;
    const title = `${label} (${shortcut})` + (navigation || connector ? "" : ` · ${dimensions}`);
    return (
      <ToolbarPopover key={value} label={label} pressed={value === tool}
        icon={<span className="tool-glyph" title={title}>
          <Glyph fill={value === tool && preview ? preview : "none"} />
        </span>}
        onOpen={() => choose(value)}>
        {navigation ? (
          <div className="tool-view">
            <Button variant="ghost" icon={<Maximize />} onClick={event => { fit(); dismiss(event); }}>Fit diagram</Button>
            <Button variant="ghost" icon={<RotateCcw />} onClick={event => { resetZoom(); dismiss(event); }}>Actual size</Button>
          </div>
        ) : connector ? (
          <div className="tool-routes">
            {tools.slice(5).map(([route, RouteIcon]) => (
              <Button key={route} variant="ghost" pressed={route === tool}
                icon={<RouteIcon />} onClick={event => { choose(route); dismiss(event); }}>
                {route === "bent" ? "Bent" : "Straight"}
              </Button>
            ))}
          </div>
        ) : (
          <>
            <div className="tool-fills" role="group" aria-label="New shape fill">
              {colors.map(fill => (
                <Button key={fill} variant="ghost" pressed={shape.fill === fill}
                  title={fill} aria-label={"Use fill " + fill} style={{ background: fill }}
                  onClick={() => setShape({ ...shape, fill })}>
                  {shape.fill === fill && <Check />}
                </Button>
              ))}
              <CustomFill fill={shape.fill} custom={!colors.includes(shape.fill)}
                preview={setPreview} apply={fill => setShape({ ...shape, fill })} />
            </div>
            <div className="tool-sizes" role="group" aria-label="New shape size">
              {sizes.map(size => (
                <Button variant="ghost" key={size.label} pressed={shape.size === size}
                  aria-label={size.label} title={`${size.label} · ${size.width} × ${size.height}`}
                  onClick={() => setShape({ ...shape, size })}>{size.label[0]}</Button>
              ))}
            </div>
          </>
        )}
        <Button variant="ghost" iconOnly icon={<X />} aria-label="Close tool options"
          title="Close tool options (Esc)" onClick={dismiss} />
      </ToolbarPopover>
    );
  }
  if (!compact) return <Toolbar label="Drawing tools" className="surface tools">{tools.map(drawButton)}</Toolbar>;

  return (
    <Toolbar label="Drawing tools" appearance="compact" className="surface compact-tools"
      onBlur={event => {
        if (!event.relatedTarget || event.currentTarget.contains(event.relatedTarget)) return;
        event.currentTarget.querySelector<HTMLElement>(":popover-open")?.hidePopover();
      }}
      onKeyDown={event => {
        const panel = event.currentTarget.querySelector<HTMLElement>(":popover-open");
        if (!panel || event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          // Keep the tool active while the native popover closes and restores focus.
          event.stopPropagation();
        } else if (event.key === "?" || tools.some(t => t[3].toLowerCase() === event.key.toLowerCase())) {
          panel.hidePopover();
        }
      }}>
      <ToolbarGroup label="Navigation">{tools.slice(0, 2).map(drawButton)}</ToolbarGroup>
      <ToolbarSeparator />
      <ToolbarGroup label="Shapes">{tools.slice(2, 5).map(drawButton)}</ToolbarGroup>
      <ToolbarSeparator />
      <ToolbarGroup label="Connectors">{tools.slice(5).map(drawButton)}</ToolbarGroup>
    </Toolbar>
  );
}
