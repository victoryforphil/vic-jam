import { useId, type ReactNode } from "react";
import type { CustomDrawing } from "./custom-drawings";
import type { BoardNode } from "./model";
import { pathData, pathPoints } from "./paths";
import { appearanceFor, appearanceInk, hatchPath, hexColor, shapePaint } from "./shape-appearance";
import { DrawingArt, SymbolArt } from "./shape-library";
import { detailInk } from "./theme";

export function ShapeVisual({ node, drawing, caption, zoom, reshaping, editing, paper }: {
  node: BoardNode; drawing?: CustomDrawing; caption?: ReactNode; zoom: number;
  reshaping: boolean; editing: boolean; paper: string;
}) {
  const id = useId();
  const { width, height, appearance } = node;
  const { hatch, color, ...paint } = shapePaint(node, id, "var(--wire)");
  const defs = hatch ? <defs><pattern id={id} patternUnits="userSpaceOnUse" width="8" height="8">
    <path d={hatchPath} stroke={color} strokeWidth="2" fill="none" />
  </pattern></defs> : undefined;
  const fill = hexColor.test(node.fill ?? "") ? node.fill : undefined;
  const frameEdited = appearance?.frame !== undefined || appearance?.frameWidth !== undefined || appearance?.frameColor !== undefined;
  const stroke = frameEdited || node.type === "text" ? paint.stroke : undefined;
  let art: ReactNode;
  if (drawing) art = <DrawingArt drawing={drawing} />;
  else if (node.path) {
    const path = pathData(pathPoints({ ...node, x: 0, y: 0 }), node.path.closed);
    art = <svg className="path-art" width="100%" height="100%">
      {defs}
      <path className="path-hit" d={path} data-closed={node.path.closed} strokeWidth={Math.max(2.5, 14 / zoom)} />
      <path d={path} {...paint} visibility={reshaping ? "hidden" : undefined} />
    </svg>;
  } else if (node.symbol) {
    const ink = appearance ? appearanceInk(node, paper) === "#fff" ? "#ffffff" : "#414e5b" : detailInk(fill);
    art = <SymbolArt node={node} fill={fill} ink={ink} defs={defs} paint={{ fill: paint.fill, fillOpacity: paint.fillOpacity,
      stroke, strokeWidth: frameEdited ? paint.strokeWidth : undefined, strokeDasharray: paint.strokeDasharray }} />;
  } else {
    art = <svg className="outline" width="100%" height="100%" viewBox={`0 0 ${width} ${height}`}
      fill={paint.fill} fillOpacity={paint.fillOpacity} strokeLinecap="round"
      style={{ stroke, strokeWidth: frameEdited ? paint.strokeWidth : undefined, strokeDasharray: paint.strokeDasharray }}>
      {defs}
      {node.type === "ellipse" ? <ellipse cx="50%" cy="50%" rx="50%" ry="50%" /> : node.type === "diamond"
        ? <polygon points={`${width / 2},0 ${width},${height / 2} ${width / 2},${height} 0,${height / 2}`} />
        : <rect width="100%" height="100%" rx={node.type === "text" ? 4 : 8} />}
    </svg>;
  }
  // Group the artwork and label, not the hit area, selection ring or connection ports.
  const opacity = appearanceFor(node).opacity;
  return <div className="shape-content" style={{ opacity: editing || opacity === 100 ? undefined : opacity / 100 }}>
    {art}{caption}
  </div>;
}
