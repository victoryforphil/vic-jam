import { makeNode, makeShape, type Point } from "./geometry.ts";
import type { BoardNode } from "./model.ts";
import type { ResolvedAppearance } from "./theme.ts";

export function creationFill(type: string, appearance: ResolvedAppearance) {
  if (appearance === "light") return type === "section" ? undefined : "#ffffff";
  switch (type) {
    case "box": return "#364853";
    case "ellipse": return "#36534b";
    case "diamond": return "#51435d";
    case "section": return "#56535a";
    default: return "#544739";
  }
}

export function styledShape(type: string, at: Point, size: Pick<BoardNode, "width" | "height"> | undefined,
  appearance: ResolvedAppearance, fill?: string) {
  const node = type === "section" ? makeNode(type, at, size?.width, size?.height) : makeShape(type, at, size);
  return { ...node, fill: fill ?? creationFill(type, appearance) };
}

export function creationYarn(appearance: ResolvedAppearance) {
  return appearance === "dark" ? "#bd6570" : undefined;
}
