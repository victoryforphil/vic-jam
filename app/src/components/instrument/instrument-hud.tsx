"use client";
import { useId, useRef } from "react";
import {
  attitudeState, buildAttitudeGeometry, formatAngle, formatHeading, measureText, normalizeBank,
  useInstrumentFont, useMeasuredSize, type InstrumentQuality,
} from "./instrument-geometry";

export interface AttitudeCommand {
  pitch: number;
  roll: number;
}

export interface InstrumentHudProps {
  pitch: number;
  roll: number;
  heading?: number;
  command?: AttitudeCommand;
  quality?: InstrumentQuality;
  staleAge?: string;
  noDataText?: string;
  readouts?: boolean;
  fill?: boolean;
  /** Reserve space inside the frame for insets while retaining the full background. */
  insets?: { inline?: number; bottom?: number };
  label?: string;
  className?: string;
  /** @deprecated No effect. Angles are always degrees. */
  unit?: "deg";
}

const rollTicks = [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60];
const rungs = Array.from({ length: 37 }, (_, index) => (index - 18) * 5).filter(value => value !== 0);
const defaultHudSize = { width: 300, height: 232 };

type HudGeometry = ReturnType<typeof buildAttitudeGeometry>;

function rollPoint(angle: number, radius: number, cx: number, cy: number) {
  const radians = angle * Math.PI / 180;
  return { x: cx + Math.sin(radians) * radius, y: cy - Math.cos(radians) * radius };
}

function RollScale({ geometry, bank }: { geometry: HudGeometry; bank: number }) {
  const { R, cx, cy, minorRungs } = geometry;
  const start = rollPoint(-60, R, cx, cy);
  const end = rollPoint(60, R, cx, cy);
  const top = cy - R;
  return <>
    <g className="iu-hud-roll">
      <path className="iu-hud-roll-arc" d={`M${start.x} ${start.y} A${R} ${R} 0 0 1 ${end.x} ${end.y}`} />
      {rollTicks.map(angle => {
        const major = Math.abs(angle) % 30 === 0;
        if (!major && !minorRungs) return null;
        const p1 = rollPoint(angle, R, cx, cy);
        const p2 = rollPoint(angle, R + (major ? 9 : 5), cx, cy);
        return <line key={angle} className="iu-hud-roll-tick" data-angle={angle} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} />;
      })}
      <path className="iu-hud-roll-index" d={`M${cx} ${top - 1}l-5 -8h10z`} />
    </g>
    <path className="iu-hud-roll-pointer" d={`M${cx} ${top + 2}l-5 8h10z`} transform={`rotate(${-bank} ${cx} ${cy})`} />
  </>;
}

function PitchLadder({ geometry, transform, pitch, clipId, font }: {
  geometry: HudGeometry; transform: string; pitch: number; clipId: string; font: string | null;
}) {
  const { cx, cy, ppd, majorHalf, minorHalf, minorRungs, labelsBoth, R } = geometry;
  const labelDistance = majorHalf + 4;
  return <>
    <g className="iu-hud-ladder" clipPath={`url(#${clipId})`}>
      <g transform={transform}>
        {rungs.map(value => {
          const major = value % 10 === 0;
          if (!major && !minorRungs) return null;
          const half = major ? majorHalf : minorHalf;
          const y = cy - value * ppd;
          return <line key={value} className="iu-hud-rung" data-sign={value < 0 ? "neg" : "pos"}
            x1={cx - half} x2={cx + half} y1={y} y2={y} />;
        })}
      </g>
    </g>
    <g className="iu-hud-ladder-labels" transform={transform}>
      {rungs.filter(value => value % 10 === 0).map(value => {
        const text = String(Math.abs(value));
        const width = font ? measureText(text, font) : text.length * 8;
        if (Math.hypot(labelDistance + width, Math.abs((value - pitch) * ppd) + 4) > R - 14) return null;
        const y = cy - value * ppd + 3.5;
        return <g key={value}>
          {labelsBoth && <text className="iu-hud-rung-label" data-side="left" textAnchor="end" x={cx - labelDistance} y={y}>{text}</text>}
          <text className="iu-hud-rung-label" data-side="right" x={cx + labelDistance} y={y}>{text}</text>
        </g>;
      })}
    </g>
  </>;
}

function CommandBars({ geometry, command, pitch, roll, clipId }: {
  geometry: HudGeometry; command: AttitudeCommand; pitch: number; roll: number; clipId: string;
}) {
  const { cx, cy, ppd, R } = geometry;
  const travel = R - 14;
  const clamp = (offset: number) => Math.max(-travel, Math.min(travel, offset));
  const fy = cy - clamp((command.pitch - pitch) * ppd);
  const fx = cx + clamp(normalizeBank(normalizeBank(command.roll) - normalizeBank(roll)) * 1.4);
  const bars = `M${cx - 34} ${fy}h68 M${fx} ${cy - 34}v68`;
  return <g className="iu-hud-command" clipPath={`url(#${clipId})`}>
    <path className="iu-hud-command-halo" d={bars} />
    <path className="iu-hud-command-bar" d={bars} />
  </g>;
}

function Aircraft({ geometry }: { geometry: HudGeometry }) {
  const { cx, cy, wingOuter, wingInner } = geometry;
  const wings = `M${cx - wingOuter} ${cy}H${cx - wingInner}v7 M${cx + wingOuter} ${cy}H${cx + wingInner}v7`;
  return <g className="iu-hud-aircraft">
    <path className="iu-hud-aircraft-halo" d={wings} />
    <path className="iu-hud-aircraft-wing" d={wings} />
    <rect className="iu-hud-aircraft-dot" x={cx - 3} y={cy - 3} width="6" height="6" />
  </g>;
}

function spokenAttitude(label: string, state: ReturnType<typeof attitudeState>, pitch: number, bank: number, heading?: number, staleAge?: string) {
  const direction = (degrees: number, positive: string, negative: string) => {
    const value = formatAngle(Math.abs(degrees));
    return `${value} degrees${value === "0.0" ? "" : ` ${degrees < 0 ? negative : positive}`}`;
  };
  const parts = [`${label}.`, `Pitch ${direction(pitch, "up", "down")}.`, `Roll ${direction(bank, "right", "left")}.`];
  if (heading != null) parts.push(Number.isFinite(heading) ? `Heading ${formatHeading(heading)}.` : "Heading unavailable.");
  if (state === "stale") parts.push(staleAge ? `Data stale, ${staleAge}.` : "Data stale.");
  return parts.join(" ");
}

export function InstrumentHud({
  pitch, roll, heading, command, quality, staleAge, noDataText = "No attitude data", readouts = true,
  fill = false, insets, label = "Attitude", className,
}: InstrumentHudProps) {
  const id = useId().replace(/:/g, "");
  const display = useRef<HTMLDivElement>(null);
  const measuring = useRef<HTMLElement>(null);
  const { width, height } = useMeasuredSize(display, defaultHudSize);
  const font = useInstrumentFont(measuring, ".iu-hud-font-probe");
  const safeInset = (value: number | undefined, space: number) =>
    value !== undefined && Number.isFinite(value) ? Math.max(0, Math.min(value, space)) : 0;
  const inlineInset = safeInset(insets?.inline, (width - 96) / 2);
  const bottomInset = safeInset(insets?.bottom, height - 96);
  const available = buildAttitudeGeometry(width - inlineInset * 2, height - bottomInset);
  const geometry = { ...available, cx: available.cx + inlineInset };
  const { cx, cy, ppd, R } = geometry;
  const state = attitudeState({ pitch, roll, quality });
  const usable = state === "live" || state === "stale";
  const bank = normalizeBank(roll);
  const transform = `rotate(${-bank} ${cx} ${cy}) translate(0 ${pitch * ppd})`;
  const extent = Math.hypot(width, height) + height * 4;
  const showCommand = state === "live" && command && Number.isFinite(command.pitch) && Number.isFinite(command.roll);
  const caption = [["Pitch", formatAngle(pitch)], ["Roll", formatAngle(bank)]];
  if (heading !== undefined) caption.push(["Hdg", formatHeading(heading)]);
  const summary = state === "nodata" ? noDataText : state === "invalid" ? "Attitude invalid."
    : spokenAttitude(label, state, pitch, bank, heading, staleAge);
  const frameId = `${id}-frame`;
  const ladderId = `${id}-ladder`;
  const hatchId = `${id}-hatch`;

  return (
    <figure ref={measuring} className={className ? `iu-hud ${className}` : "iu-hud"} data-quality={state} data-fill={fill}
      role={readouts ? "group" : "presentation"} aria-label={readouts ? label : undefined}>
      <div ref={display} className="iu-hud-display">
        <svg className="iu-hud-svg" viewBox={`0 0 ${width} ${height}`} width={width} height={height} preserveAspectRatio="none"
          aria-hidden={readouts ? true : undefined} role={readouts ? undefined : "img"} aria-label={readouts ? undefined : summary}>
          <defs>
            <clipPath id={frameId}><rect x="1" y="1" width={width - 2} height={height - 2} /></clipPath>
            <clipPath id={ladderId}><circle cx={cx} cy={cy} r={R - 14} /></clipPath>
            <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <path className="iu-hud-hatch-line" d="M3 0v6" />
            </pattern>
          </defs>
          <g clipPath={`url(#${frameId})`}>
            {usable && <>
              <g className="iu-hud-world" transform={transform}>
                <rect className="iu-hud-sky" x={cx - extent} y={cy - extent} width={extent * 2} height={extent} />
                <rect className="iu-hud-ground" x={cx - extent} y={cy} width={extent * 2} height={extent} />
                <line className="iu-hud-horizon" x1={cx - extent} x2={cx + extent} y1={cy} y2={cy} />
              </g>
              <PitchLadder geometry={geometry} pitch={pitch} transform={transform} clipId={ladderId} font={measuring.current ? font : null} />
              <RollScale geometry={geometry} bank={bank} />
            </>}
            {showCommand && <CommandBars geometry={geometry} command={command} pitch={pitch} roll={roll} clipId={ladderId} />}
            <Aircraft geometry={geometry} />
            {state !== "live" && <rect className="iu-hud-hatch" width={width} height={height} fill={`url(#${hatchId})`} />}
          </g>
          <rect className="iu-hud-frame" x="0.5" y="0.5" width={width - 1} height={height - 1} />
        </svg>
        <span className="iu-hud-font-probe" aria-hidden="true" />
        {state === "stale" && <span className="iu-instrument-flag iu-hud-flag-corner" data-tone="caution" data-variant="outline" aria-hidden={!readouts || undefined}>
          Stale{staleAge && <> <span className="iu-instrument-flag-age">{staleAge}</span></>}
        </span>}
        {!usable && <span className="iu-instrument-flag iu-hud-flag-center" data-tone={state === "invalid" ? "warning" : "neutral"}
          data-variant="outline" aria-hidden={!readouts || undefined}>
          {state === "invalid" ? "Att invalid" : noDataText}
        </span>}
      </div>
      {readouts && <figcaption className="iu-hud-readouts"><dl>
        {caption.map(([name, value]) => <div key={name} className="iu-hud-readout">
          <dt className="iu-label">{name}</dt>
          <dd><span className="iu-hud-value">{usable ? value : "---"}</span>{" "}<span className="iu-hud-unit">deg</span></dd>
        </div>)}
      </dl></figcaption>}
    </figure>
  );
}

export * from "./scale-tape";
