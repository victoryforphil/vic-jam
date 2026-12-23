import { type Label, type LabelMark, type LabelRun, type RunStyle, type Typography } from "./model.ts";

export function labelRuns({ label, runs, marks, typeface, fontSize }: Label): LabelRun[] {
  return runs ?? [{ text: label, marks, typeface, fontSize }];
}

// Keep uniform labels readable by older clients whenever possible. Explicit
// undefined fields also remove the old representation in a patch.
export function packLabel(runs: LabelRun[]): Label {
  const first = runs[0];
  if (runs.length === 1 && !first.code && !first.href) {
    return { label: first.text, marks: first.marks, typeface: first.typeface, fontSize: first.fontSize, runs: undefined };
  }
  return { label: runs.map(run => run.text).join(""), runs, marks: undefined, typeface: undefined, fontSize: undefined };
}

// A heading line sets --text-scale, so an explicit size scales with it and the editor matches the display.
export const runFontSize = (size: number) => `calc(var(--text-scale, 1) * ${size}px)`;

export type Toggle = LabelMark | "Code";
export type Format = Toggle | Typography | { href: string | undefined };

export function pressed(styles: RunStyle[], name: Toggle) {
  const has = (style: RunStyle) => name === "Code" ? style.code : style.marks?.includes(name);
  return styles.every(has) || (styles.some(has) ? "mixed" : false);
}

export function formatter(styles: RunStyle[], format: Format) {
  if (typeof format !== "string") return <T extends RunStyle>(style: T) => ({ ...style, ...format });
  const remove = pressed(styles, format) === true;
  return <T extends RunStyle>(style: T): T => {
    if (format === "Code") return { ...style, code: remove ? undefined : true };
    const marks = style.marks ?? [];
    if (!remove && marks.includes(format)) return style;
    return { ...style, marks: remove ? marks.filter(mark => mark !== format) : [...marks, format] };
  };
}

export function commonFont(styles: RunStyle[], defaultSize: number) {
  const typeface = styles[0].typeface ?? "Simple";
  const fontSize = styles[0].fontSize ?? defaultSize;
  return {
    typeface, fontSize,
    mixedFace: styles.some(style => (style.typeface ?? "Simple") !== typeface),
    mixedSize: styles.some(style => (style.fontSize ?? defaultSize) !== fontSize),
  };
}

export function runAttributes(run: RunStyle) {
  return {
    "data-format": run.marks?.join(" "),
    "data-typeface": run.typeface,
    "data-code": run.code,
    "data-link": run.href ? true : undefined,
  };
}
