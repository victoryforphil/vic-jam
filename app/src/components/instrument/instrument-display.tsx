"use client";

import { useRef } from "react";
import { InstrumentHud, type InstrumentHudProps } from "./instrument-hud";
import { attitudeState, formatAngle, formatHeading, normalizeBank, useMeasuredSize } from "./instrument-geometry";
import { ScaleTape, type ScaleTapeProps } from "./scale-tape";

type InsetTapeProps = Omit<ScaleTapeProps, "orientation" | "fill" | "caption" | "quality" | "staleAge">;

export interface InstrumentDisplayProps extends Omit<InstrumentHudProps, "readouts" | "insets"> {
  signal: InsetTapeProps;
  headingTape?: Partial<Omit<InsetTapeProps, "value">>;
}

const headingDefaults = {
  label: "Heading", unit: "deg", min: 0, max: 360, span: 90, step: 10, wrap: true, format: formatHeading,
} satisfies Omit<InsetTapeProps, "value">;

export function InstrumentDisplay({
  pitch, roll, heading, command, quality, staleAge, noDataText = "No attitude data",
  label = "Attitude", fill = false, className, signal, headingTape,
}: InstrumentDisplayProps) {
  const sideRef = useRef<HTMLDivElement>(null);
  const signalRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const sideSize = useMeasuredSize(sideRef, { width: 76, height: 0 });
  const signalSize = useMeasuredSize(signalRef, { width: 66, height: 0 });
  const headingSize = useMeasuredSize(headingRef, { width: 0, height: 50 });
  const insets = {
    inline: 12 + Math.max(sideSize.width, signalSize.width),
    bottom: heading === undefined ? 0 : headingSize.height + 14,
  };
  const state = attitudeState({ pitch, roll, quality });
  const usable = state === "live" || state === "stale";
  const commandActive = state === "live" && command && Number.isFinite(command.pitch) && Number.isFinite(command.roll);
  const readouts = [
    { label: "Pitch", value: formatAngle(pitch) },
    { label: "Roll", value: formatAngle(normalizeBank(roll)) },
  ];
  if (heading !== undefined) readouts.push({ label: "Hdg", value: formatHeading(heading) });

  return (
    <section className={className ? `iu-instrument-display ${className}` : "iu-instrument-display"}
      aria-label={label} data-quality={state} data-fill={fill}>
      <div className="iu-display-face" aria-hidden="true">
        <InstrumentHud pitch={pitch} roll={roll} command={command} quality={quality} staleAge={staleAge}
          noDataText={noDataText} fill insets={insets} readouts={false} />
      </div>
      <div className="iu-display-overlay">
        <div ref={sideRef} className="iu-display-side">
          <dl className="iu-display-readouts">
            {readouts.map(readout => (
              <div key={readout.label}>
                <dt className="iu-label">{readout.label === "Hdg" ? <abbr title="Heading">Hdg</abbr> : readout.label}</dt>
                <dd className="iu-data">
                  <span>{usable ? readout.value : "---"}</span>
                  {usable && readout.value !== "---" && <span className="iu-display-degree">°</span>}
                </dd>
              </div>
            ))}
          </dl>
          {state !== "live" && <span className="iu-instrument-flag" data-variant="outline"
            data-tone={state === "invalid" ? "warning" : state === "stale" ? "caution" : "neutral"}>
            {state === "invalid" ? "Att invalid" : state === "stale" ? "Stale" : noDataText}
            {state === "stale" && staleAge && <> <span className="iu-instrument-flag-age">{staleAge}</span></>}
          </span>}
          {commandActive && <span className="iu-display-command iu-label">
            <span aria-hidden="true">FD</span><span className="iu-sr">Flight director active</span>
          </span>}
        </div>
        <div ref={signalRef} className="iu-display-signal">
          <ScaleTape {...signal} orientation="vertical" fill quality={quality} staleAge={staleAge} />
        </div>
        <div ref={headingRef} className="iu-display-heading">
          {heading !== undefined && <ScaleTape {...headingDefaults} {...headingTape}
            value={heading} quality={quality} staleAge={staleAge}
            caption={headingTape?.command !== undefined && Number.isFinite(headingTape.command)} />}
        </div>
      </div>
    </section>
  );
}
