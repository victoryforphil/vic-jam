import type { ComponentPropsWithoutRef } from "react";

export type StatusTone = "nominal" | "caution" | "warning" | "select" | "neutral";
export type AnnunciatorTone = "nominal" | "caution" | "warning" | "select" | "command";
/** @deprecated Use StatusTone. "critical" maps to "warning", and "info" maps to "neutral". */
export type LegacyTone = "critical" | "info";
/** @deprecated Use StatusTone for new code. Legacy names are retained for one minor release. */
export type Tone = StatusTone | LegacyTone;

export function resolveTone(tone: Tone): StatusTone {
  if (tone === "critical") return "warning";
  if (tone === "info") return "neutral";
  return tone;
}

export interface StatusProps extends ComponentPropsWithoutRef<"span"> {
  tone?: Tone;
}

export function Status({ tone = "neutral", children, className = "", ...props }: StatusProps) {
  return (
    <span className={`iu-status ${className}`} data-tone={resolveTone(tone)} {...props}>
      <i className="iu-status-mark" aria-hidden="true" />
      <span className="iu-status-label">{children}</span>
    </span>
  );
}
