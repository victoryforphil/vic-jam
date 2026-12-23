import { Button } from "../components/instrument/button";
import { Select } from "../components/instrument/fields";
import { ColorSwatches } from "./color-swatches";
import { CustomFill } from "./custom-fill";
import {
  dashArray, defaultLineWidth, lineColors, lineStyles, lineWidths, resolveLine, type LineMarker, type LineStyleName,
} from "./line-style";
import type { BoardEdge } from "./model";
import "./line-style-controls.css";

const strokeNames: Record<LineStyleName, string> = { solid: "Solid", dashed: "Dashed", dotted: "Dotted" };
const markerOptions = [{ value: "none", label: "None" }, { value: "arrow", label: "Arrow" }];

export type LinePatch = Partial<Pick<BoardEdge, "color" | "lineWidth" | "lineStyle" | "startMarker" | "endMarker">>;

/** A sample of the stroke, drawn with the same dash rule as the canvas. */
function StrokeSample({ style }: { style: LineStyleName }) {
  return <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
    <line x1="2" y1="5" x2="20" y2="5" stroke="currentColor" strokeWidth="2"
      strokeDasharray={dashArray(style, 2)} strokeLinecap={style === "dotted" ? "round" : "butt"} />
  </svg>;
}

/**
 * Compact line options for a selected straight or bent connector. Every choice applies as it is made,
 * so each is one undo step. Custom color previews live and commits on release, Enter or blur.
 */
export function LineStyleControls({ edge, recent, apply, preview }: {
  edge: BoardEdge;
  recent: readonly string[];
  apply: (patch: LinePatch) => void;
  preview: (color?: string) => void;
}) {
  const line = resolveLine(edge);
  const widths = Array.from(new Set([...lineWidths, line.width])).sort((a, b) => a - b);
  return <div className="line-style" role="group" aria-label="Line style">
    <div className="line-style-colors" role="group" aria-label="Line color">
      <Button variant="ghost" className="line-auto" pressed={line.color === undefined} title="Default line color"
        onClick={() => apply({ color: undefined })}>Auto</Button>
      <ColorSwatches recent={recent} base={lineColors} value={line.color} label="Line color"
        apply={color => apply({ color })} />
      <CustomFill key={edge.id} label="Line color" fill={line.color ?? "#414e5b"} preview={preview}
        custom={line.color !== undefined && !lineColors.includes(line.color.toLowerCase())}
        apply={color => apply({ color })} />
    </div>
    <div className="line-style-strokes" role="group" aria-label="Stroke style">
      {lineStyles.map(style => <Button key={style} variant="ghost" iconOnly icon={<StrokeSample style={style} />}
        pressed={line.dash === style} aria-label={strokeNames[style]} title={strokeNames[style] + " stroke"}
        onClick={() => apply({ lineStyle: style })} />)}
    </div>
    <Select size="sm" layout="inline" className="line-style-field" label="Weight" value={String(line.width)}
      options={widths.map(width => ({ value: String(width), label: `${width} px` }))}
      onChange={value => apply({ lineWidth: value === String(defaultLineWidth) ? undefined : Number(value) })} />
    <Select size="sm" layout="inline" className="line-style-field" label="Start" value={line.start}
      options={markerOptions} onChange={value => apply({ startMarker: value as LineMarker })} />
    <Select size="sm" layout="inline" className="line-style-field" label="End" value={line.end}
      options={markerOptions} onChange={value => apply({ endMarker: value as LineMarker })} />
  </div>;
}
