"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import {
  buildTapeTicks, measureText, niceStep, tapeLevel, useInstrumentFont, useMeasuredSize,
  type InstrumentQuality, type ScaleTapeZone,
} from "./instrument-geometry";

export type { ScaleTapeZone } from "./instrument-geometry";

export interface ScaleTapeProps {
  value: number;
  min: number;
  max: number;
  label: string;
  unit?: string;
  orientation?: "horizontal" | "vertical";
  step?: number;
  minorTicks?: number;
  span?: number;
  wrap?: boolean;
  zones?: readonly ScaleTapeZone[];
  command?: number;
  precision?: number;
  format?: (value: number, role: "tick" | "value") => string;
  quality?: InstrumentQuality;
  staleAge?: string;
  caption?: boolean;
  fill?: boolean;
  className?: string;
}

const noReading = "---";
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const crisp = (value: number) => Math.floor(value) + 0.5;

function decimalPlaces(step: number) {
  const [coefficient, exponent = "0"] = String(step).split("e");
  return clamp((coefficient.split(".")[1]?.length ?? 0) - Number(exponent), 0, 3);
}

function formatNumber(value: number, decimals: number) {
  const rounded = value.toFixed(decimals);
  return Number(rounded) === 0 ? (0).toFixed(decimals) : rounded.replace("-", "−");
}

function wrapValue(value: number, min: number, domain: number) {
  const remainder = (value - min) % domain;
  return min + (remainder < 0 ? remainder + domain : remainder);
}

function visibleZones(
  zones: readonly ScaleTapeZone[], min: number, max: number, start: number, end: number, wraps: boolean, length: number,
) {
  const clipped = zones.flatMap(({ from, to, level }) => {
    if (!Number.isFinite(from) || !Number.isFinite(to)) return [];
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    return high >= min && low <= max ? [{ from: low, to: high, level }] : [];
  });
  if (!wraps || clipped.length === 0) return clipped;
  const domain = max - min;
  const first = Math.floor((start - min) / domain);
  const last = Math.floor((end - min) / domain);
  const stride = Math.max(1, Math.ceil((last - first) / length));
  const repeated: ScaleTapeZone[] = [];
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return repeated;
  for (let cycle = first; cycle <= last; cycle += stride) {
    for (const zone of clipped) {
      repeated.push({
        from: Math.max(min, zone.from) + cycle * domain,
        to: Math.min(max, zone.to) + cycle * domain,
        level: zone.level,
      });
    }
  }
  return repeated;
}

function TapePlot({
  value, min, max, label, unit, orientation = "horizontal", step, minorTicks = 1, span, wrap, zones = [],
  command, precision = 1, format, quality = "live", staleAge, caption = true, fill = false, className,
}: ScaleTapeProps & { step: number }) {
  const figure = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const vertical = orientation === "vertical";
  const moving = span !== undefined;
  const wraps = moving && !!wrap;
  const id = useId();
  const hatch = `url(#${id}-hatch)`;
  const clip = `url(#${id}-clip)`;
  const { width, height } = useMeasuredSize(body, vertical ? { width: 54, height: 180 } : { width: 300, height: 30 });
  const tickFont = useInstrumentFont(figure, ".iu-tape-tick-label", 10);
  const boxFont = useInstrumentFont(figure, ".iu-tape-box-text", 13);
  const [metrics, setMetrics] = useState({ boxHeight: 20, minWidth: 54 });
  useLayoutEffect(() => {
    if (!figure.current) return;
    const styles = getComputedStyle(figure.current);
    const boxHeight = parseFloat(styles.getPropertyValue("--iu-tape-box-h")) || 20;
    const minWidth = parseFloat(styles.getPropertyValue("--iu-tape-w")) || 54;
    setMetrics(previous => previous.boxHeight === boxHeight && previous.minWidth === minWidth ? previous : { boxHeight, minWidth });
  }, [width, height, boxFont, tickFont]);

  const domain = max - min;
  const hasReading = Number.isFinite(value);
  const state = !hasReading ? "nodata" : quality;
  const showsReading = hasReading && state !== "invalid";
  const hasCommand = command !== undefined && Number.isFinite(command);
  const valueInDomain = (reading: number) => wraps ? wrapValue(reading, min, domain) : reading;
  const reading = showsReading ? valueInDomain(value) : NaN;
  const target = hasCommand ? valueInDomain(command) : NaN;
  const formatValue = (reading: number) => format?.(reading, "value") ??
    formatNumber(reading, clamp(Number.isFinite(precision) ? Math.trunc(precision) : 1, 0, 100));
  const formatTick = (tick: number) => format?.(tick, "tick") ?? formatNumber(tick, decimalPlaces(step));
  const valueText = showsReading ? formatValue(reading) : noReading;
  const commandText = hasCommand ? formatValue(target) : "";
  const range = !showsReading || wraps || (reading >= min && reading <= max) ? "in" : reading > max ? "over" : "under";
  const level = range === "in" && showsReading ? tapeLevel(reading, zones) : "normal";
  const midpoint = min + domain / 2;
  const center = showsReading ? reading : moving && hasCommand ? target : midpoint;
  const start = moving ? center - span / 2 : min;
  const end = moving ? center + span / 2 : max;
  const extent = span ?? domain;
  const length = vertical ? height : width;
  const padding = moving ? 0 : Math.min(vertical ? 12 : 24, length / 4);
  const pos = (point: number) => {
    const distance = clamp((point - start) / extent, 0, 1) * (length - padding * 2) + padding;
    return vertical ? length - distance : distance;
  };

  const boxTextWidth = measureText(valueText, boxFont);
  const widthSamples = wraps ? [min, Math.max(min, max - step)] : [min, max];
  const tickMinMax = widthSamples.map(sample => measureText(formatTick(sample), tickFont));
  const boxMinMax = [...widthSamples.map(sample => measureText(formatValue(sample), boxFont)), measureText(commandText, boxFont)];
  const requiredWidth = Math.ceil(Math.max(metrics.minWidth, Math.max(...boxMinMax) + 20, Math.max(...tickMinMax) + 22));

  const pin = range === "over" ? (vertical ? 0 : width) : vertical ? height : 0;
  const position = range === "in" ? moving ? length / 2 : pos(showsReading ? reading : midpoint) : pin;
  const boxWidth = vertical ? width - 2 : Math.min(width - 2, Math.max(46, boxTextWidth + 14));
  const boxHeight = vertical ? Math.min(height - 2, metrics.boxHeight) : Math.max(2, height - 9);
  const boxX = vertical ? clamp(width - boxTextWidth - 11, 2, 7) : clamp(position - boxWidth / 2, 1, width - 1 - boxWidth);
  const boxY = vertical ? clamp(position - boxHeight / 2, 1, height - 1 - boxHeight) : 1;
  const boxRight = vertical ? width - 2 : boxX + boxWidth;
  const boxBottom = boxY + boxHeight;
  const notch = vertical ? clamp(position, boxY + 5, boxBottom - 5) : clamp(position, boxX + 6, boxRight - 6);
  const pointerPath = vertical
    ? `M ${boxX} ${boxBottom} L 1 ${notch} L ${boxX} ${boxY}`
    : `M ${boxRight} ${boxBottom} H ${notch + 5} L ${notch} ${height - 2} L ${notch - 5} ${boxBottom} H ${boxX}`;
  const squarePath = vertical
    ? `M ${boxX} ${boxBottom} V ${boxY}`
    : `M ${boxRight} ${boxBottom} H ${boxX}`;
  const boxPath = vertical
    ? `${range === "in" ? pointerPath : squarePath} H ${boxRight} V ${boxBottom} Z`
    : `${range === "in" ? pointerPath : squarePath} V ${boxY} H ${boxRight} Z`;

  const labelNeed = vertical ? 18 : Math.max(...tickMinMax, measureText(formatTick(min + step), tickFont)) + 12;
  const ticks = buildTapeTicks({ min, max, value: center, length, step, minorTicks, span, wrap: wraps, orientation, labelNeed });
  const labels: { start: number; end: number; text: string; position: number }[] = [];
  for (const tick of ticks) {
    if (!tick.labeled) continue;
    const text = formatTick(tick.value);
    const halfSize = vertical ? 5 : measureText(text, tickFont) / 2;
    const first = tick.position - halfSize;
    const last = tick.position + halfSize;
    const boxStart = vertical ? boxY - 2 : boxX - 3;
    const boxEnd = vertical ? boxBottom + 2 : boxRight + 3;
    if (first < 2 || last > length - 2 || (first < boxEnd && last > boxStart)) continue;
    if (vertical && measureText(text, tickFont) > width - 16) continue;
    if (labels.some(label => first < label.end + 2 && last > label.start - 2)) continue;
    labels.push({ start: first, end: last, text, position: tick.position });
  }

  const activeZones = visibleZones(zones, min, max, start, end, wraps, length);
  const zoneLines = new Map<number, ScaleTapeZone["level"]>();
  const paintStart = wraps ? start : Math.max(min, start);
  const paintEnd = wraps ? end : Math.min(max, end);
  for (const { from, to, level } of activeZones) {
    for (const edge of [from, to]) {
      if (edge < paintStart || edge > paintEnd || zoneLines.get(edge) === "warning") continue;
      zoneLines.set(edge, level);
    }
  }
  const zoneEdges = [...new Set([paintStart, paintEnd, ...zoneLines.keys()])].sort((a, b) => a - b);
  const zonesInView = paintStart < paintEnd ? zoneEdges.slice(1).flatMap((to, index) => {
    const from = zoneEdges[index];
    const level = tapeLevel(from + (to - from) / 2, activeZones);
    return level === "normal" ? [] : [{ from, to, level }];
  }) : [];

  const trackRect = (from: number, to: number) => {
    const low = Math.min(pos(from), pos(to));
    const size = Math.abs(pos(from) - pos(to));
    return vertical ? { x: 0, y: low, width, height: size } : { x: low, y: 0, width: size, height };
  };

  const wrappedTarget = wraps && hasCommand
    ? center + wrapValue(target - center, -domain / 2, domain)
    : target;
  const commandOff = wrappedTarget < start || wrappedTarget > end;
  const commandInset = Math.min(6, length / 2);
  const commandNearStart = vertical ? wrappedTarget > end : wrappedTarget < start;
  const bug = commandOff ? (commandNearStart ? commandInset : length - commandInset) : pos(wrappedTarget);
  const bugPath = vertical
    ? `M ${width - 1} ${bug - 6} H ${width - 7} L ${width - 11} ${bug} L ${width - 7} ${bug + 6} H ${width - 1} Z`
    : `M ${bug - 6} ${height - 1} V ${height - 7} L ${bug} ${height - 11} L ${bug + 6} ${height - 7} V ${height - 1} Z`;

  const flag = state === "stale" ? { text: "Stale", tone: "caution", description: staleAge ? `Data stale, ${staleAge}.` : "Data stale." }
    : state === "invalid" ? { text: "Invalid", tone: "warning", description: "Invalid." }
    : state === "nodata" ? { text: "No data", tone: "neutral", description: "No data." }
    : range === "over" ? { text: "Over", tone: "neutral", description: `Above scale maximum ${max}.` }
    : range === "under" ? { text: "Under", tone: "neutral", description: `Below scale minimum ${min}.` }
    : level === "warning" ? { text: "Warn", tone: "warning", description: "Warning.", fill: true }
    : level === "caution" ? { text: "Caut", tone: "caution", description: "Caution.", fill: true }
    : undefined;
  const summary = [
    `${[label, valueText, unit].filter(Boolean).join(" ")}.`,
    flag?.description,
    hasCommand ? `Command ${[commandText, unit].filter(Boolean).join(" ")}.` : undefined,
  ].filter(Boolean).join(" ");
  const fitTextWidth = Math.max(1, boxRight - boxX - (vertical ? 8 : 10));

  return (
    <figure ref={figure} className={className ? `iu-tape ${className}` : "iu-tape"}
      data-orientation={orientation} data-mode={moving ? "moving" : "fixed"} data-quality={state}
      data-level={level} data-range={range} data-fill={vertical && fill}
      style={vertical ? { "--iu-tape-measured-w": `${requiredWidth}px` } as CSSProperties : undefined}>
      {caption && <figcaption className="iu-tape-caption" aria-hidden="true">
        <span className="iu-tape-label" title={label}>{label}</span>
        {unit && <span className="iu-tape-unit">{unit}</span>}
        {(flag || hasCommand) && <span className="iu-tape-flags">
          {flag && <span className="iu-instrument-flag" data-tone={flag.tone} data-variant={flag.fill ? "fill" : "outline"}>
            {flag.text}{state === "stale" && staleAge && <span className="iu-instrument-flag-age">{staleAge}</span>}
          </span>}
          {hasCommand && <span className="iu-tape-command">CMD {commandText}</span>}
        </span>}
      </figcaption>}
      <div className="iu-tape-body" ref={body}>
        <svg className="iu-tape-svg" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={summary}>
          <defs>
            <clipPath id={`${id}-clip`}><rect x="1" y="1" width={width - 2} height={height - 2} /></clipPath>
            <pattern id={`${id}-hatch`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <path className="iu-tape-hatch-line" d="M 1 0 V 6" />
            </pattern>
          </defs>
          <g aria-hidden="true">
            <rect className="iu-tape-bg" x=".5" y=".5" width={width - 1} height={height - 1} />
            <g clipPath={clip}>
              {zonesInView.map(({ from, to, level }) =>
                <rect key={from} className="iu-tape-zone" data-level={level} {...trackRect(from, to)} />
              )}
              {moving && !wraps && start < min && <rect {...trackRect(start, Math.min(min, end))} fill={hatch} />}
              {moving && !wraps && end > max && <rect {...trackRect(Math.max(max, start), end)} fill={hatch} />}
              {[...zoneLines].map(([edge, level]) => {
                const coordinate = crisp(pos(edge));
                return <line key={edge} className="iu-tape-limit" data-level={level}
                  x1={vertical ? 0 : coordinate} y1={vertical ? coordinate : 0}
                  x2={vertical ? width : coordinate} y2={vertical ? coordinate : height} />;
              })}
              {ticks.map(({ position, major, value }, index) => {
                const coordinate = crisp(position);
                const size = major ? vertical ? 10 : 9 : 5;
                return <line key={`${value}-${index}`} className="iu-tape-tick" data-major={major}
                  x1={vertical ? 1 : coordinate} y1={vertical ? coordinate : 1}
                  x2={vertical ? size + 1 : coordinate} y2={vertical ? coordinate : size + 1} />;
              })}
              <text className="iu-tape-tick-label" visibility="hidden">0</text>
              {labels.map(({ position, text }) => <text key={position} className="iu-tape-tick-label"
                textAnchor={vertical ? "start" : "middle"} x={vertical ? 14 : position} y={vertical ? position + 3.5 : 20}>{text}</text>
              )}
              {hasCommand && <path className="iu-tape-bug" data-off={commandOff} d={bugPath} />}
              {state !== "live" && <rect className="iu-tape-hatch" width={width} height={height} fill={hatch} />}
            </g>
            <path className="iu-tape-box" d={boxPath} />
            <text className="iu-tape-box-text" textAnchor={vertical ? "end" : "middle"} dominantBaseline="central"
              x={vertical ? width - 6 : boxX + boxWidth / 2} y={boxY + boxHeight / 2}
              textLength={boxTextWidth > fitTextWidth ? fitTextWidth : undefined}
              lengthAdjust={boxTextWidth > fitTextWidth ? "spacingAndGlyphs" : undefined}>{valueText}</text>
          </g>
        </svg>
      </div>
    </figure>
  );
}

export function ScaleTape(props: ScaleTapeProps) {
  const { min, max, span, minorTicks = 1, label, className } = props;
  const extent = span ?? (max - min);
  const step = props.step ?? niceStep(extent / 5);
  if (![min, max, max - min, extent, step].every(Number.isFinite) ||
      min >= max || extent <= 0 || step <= 0 || !Number.isInteger(minorTicks) || minorTicks < 0 || minorTicks > 9) {
    return <p className={className ? `iu-tape-error ${className}` : "iu-tape-error"}>{label}: the scale needs min below max and a positive step.</p>;
  }
  return <TapePlot {...props} step={step} />;
}
