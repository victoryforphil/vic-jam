import { useId, type ComponentPropsWithoutRef, type CSSProperties, type ReactNode } from "react";
import { Annunciator } from "./annunciator";
import { formatAge, formatReadingParts, limitLevel, limitZones, type LimitLevel, type ReadoutLimits } from "./format";

export type DataQuality = "live" | "stale" | "invalid" | "nodata";

export interface ReadoutProps extends Omit<ComponentPropsWithoutRef<"div">, "children"> {
  label: string;
  value: number | string | null | undefined;
  unit?: string;
  unitLabel?: string;
  digits?: number;
  limits?: ReadoutLimits;
  level?: LimitLevel;
  commanded?: number;
  quality?: DataQuality;
  age?: number;
  size?: "sm" | "md" | "lg";
  detail?: ReactNode;
}

interface ReadoutFrameProps extends Omit<ReadoutProps, "value" | "digits" | "unitLabel" | "age"> {
  value: ReactNode;
  spoken?: string;
  ageText?: string;
  measured?: number;
}

function LimitBar({ limits, value, commanded }: { limits: ReadoutLimits; value?: number; commanded?: number }) {
  const { min, max } = limits;
  const zones = limitZones(limits);
  function position(point: number) {
    const clamped = Math.max(min, Math.min(max, point));
    const span = max - min;
    const fraction = Number.isFinite(span) ? (clamped - min) / span : (clamped / 2 - min / 2) / (max / 2 - min / 2);
    return fraction * 100;
  }
  return <div className="iu-limit" aria-hidden="true">
    <div className="iu-limit-track">
      {zones.map(({ from, to, zone }) => <span key={from} className="iu-limit-zone" data-zone={zone}
        style={{ width: position(to) - position(from) + "%" }} />)}
    </div>
    {zones.length > 0 && commanded !== undefined && Number.isFinite(commanded) && <span className="iu-limit-command" style={{ left: position(commanded) + "%" }} />}
    {zones.length > 0 && value !== undefined && Number.isFinite(value) && <span className="iu-limit-pointer" style={{ left: position(value) + "%" }} />}
  </div>;
}

function ReadoutFrame({
  label, value, spoken, unit, detail, ageText, measured, limits, commanded,
  size = "md", quality = "live", level, className, ...props
}: ReadoutFrameProps) {
  const labelId = useId();
  const status = quality === "live" && level !== "normal" ? level : undefined;
  return <div {...props} className={className ? "iu-readout " + className : "iu-readout"} role="group" aria-labelledby={labelId}
    data-size={size} data-quality={quality} data-level={status}>
    <div className="iu-readout-head">
      <span className="iu-readout-label" id={labelId} title={label}>{label}</span>
      {status && <Annunciator size="sm" tone={status} on label={status === "caution" ? "Caut" : "Warn"} aria-hidden="true" />}
      {quality !== "live" && <span className="iu-readout-tag" data-tag={quality} aria-hidden="true">
        {quality === "stale" ? "Stale" : quality === "invalid" ? "Invalid" : "No data"}
        {quality === "stale" && ageText && <> <span className="iu-readout-age">{ageText}</span></>}
      </span>}
    </div>
    <div className="iu-readout-body">
      <span className="iu-readout-value" aria-hidden={spoken === undefined ? undefined : true}>{value}</span>
      {unit && <span className="iu-readout-unit" aria-hidden={spoken === undefined ? undefined : true}>{unit}</span>}
      {spoken !== undefined && <span className="iu-sr">{spoken}</span>}
    </div>
    {limits && (quality === "live" || quality === "stale") && <LimitBar limits={limits} value={measured} commanded={commanded} />}
    {detail != null && <div className="iu-readout-detail">{detail}</div>}
  </div>;
}

function speechForAge(ageText: string) {
  if (!ageText) return "stale";
  const quantity = ageText.slice(0, -1);
  const suffix = ageText.slice(-1);
  const unit = suffix === "h" ? "hour" : suffix === "m" ? "minute" : "second";
  return `stale, ${quantity} ${unit}${quantity === "1" ? "" : "s"} old`;
}

function speakReading(value: string, unit: string) {
  return [value.replace(/^[−-](?=\d|\.\d)/, "minus "), unit].filter(Boolean).join(" ");
}

export function Readout({
  value, unit = "", unitLabel = unit, digits = 1, quality = "live", limits, level, age, ...props
}: ReadoutProps) {
  const measured = typeof value === "number" ? value : undefined;
  const readingQuality = measured !== undefined && !Number.isFinite(measured) ? "invalid"
    : value == null && quality !== "invalid" ? "nodata" : quality;
  const hasReading = readingQuality === "live" || readingQuality === "stale";
  const shown = hasReading && typeof value === "string" ? value : formatReadingParts(hasReading ? measured : null, unit, digits).value;
  const severity = level ?? limitLevel(measured, limits);
  const ageText = age === undefined ? "" : formatAge(age);
  let spoken = readingQuality === "invalid" ? "invalid" : "no data";
  if (hasReading) {
    const state = readingQuality === "stale" ? speechForAge(ageText) : severity === "normal" ? "" : severity;
    spoken = [speakReading(shown, unitLabel), state].filter(Boolean).join(", ");
  }
  return <ReadoutFrame {...props} value={shown} spoken={spoken} unit={unit} quality={readingQuality}
    ageText={ageText} limits={limits} level={severity} measured={measured} />;
}

export interface ReadoutGridProps extends Omit<ComponentPropsWithoutRef<"div">, "children"> {
  label: string;
  columns?: number;
  children: ReactNode;
}

export function ReadoutGrid({ label, columns, children, className, style, ...props }: ReadoutGridProps) {
  const columnCount = columns === undefined ? undefined : Math.floor(columns);
  const gridStyle = columnCount && Number.isFinite(columnCount) && columnCount > 0
    ? { "--iu-readout-columns": `repeat(${columnCount}, minmax(0, 1fr))`, ...style } as CSSProperties : style;
  return <div {...props} className={className ? "iu-readout-grid " + className : "iu-readout-grid"}
    role="group" aria-label={label} style={gridStyle}>{children}</div>;
}

/** @deprecated Use Readout. Metric renders a live Readout with no limits. */
export function Metric({ label, value, unit, detail }: { label: string; value: ReactNode; unit?: string; detail?: ReactNode }) {
  const spoken = typeof value === "string" || typeof value === "number" ? speakReading(String(value), unit ?? "") : undefined;
  return <ReadoutFrame label={label} value={value} unit={unit} detail={detail} spoken={spoken} />;
}
