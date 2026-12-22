"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { Annunciator } from "./annunciator";
import { EmptyState } from "./empty-state";
import { findGaps, formatTick, layoutFlags, limitBands, niceStep, tickValues, timeStep, traceSample, type PlotLimit, type SignalSlot, type Trace } from "./plot-scale";

export type { PlotLimit, SignalSlot, Trace } from "./plot-scale";

export interface SignalPlotProps {
  label: string;
  traces: readonly Trace[];
  domain: readonly [number, number];
  duration: number;
  unit?: string;
  timeDirection?: "elapsed" | "lookback";
  limits?: readonly PlotLimit[];
  yStep?: number;
  xStep?: number;
  precision?: number;
  legend?: "below" | "none";
  cursor?: number | null;
  onCursorChange?: (index: number | null) => void;
  onTraceToggle?: (id: string) => void;
  quality?: "live" | "stale";
  staleNote?: string;
  staleAge?: string;
  loading?: boolean;
  empty?: ReactNode;
  height?: number;
  className?: string;
}

export interface PlotLegendProps {
  traces: readonly Trace[];
  /** Index on the longest trace. Use null to show the latest finite values. */
  index?: number | null;
  precision?: number;
  quality?: "live" | "stale";
  onTraceToggle?: (id: string) => void;
  className?: string;
}

type PlotState = "ready" | "empty" | "loading" | "invalid";
type Font = { font: string; tracking: number };
type PlotMeasurement = { width: number; height: number; data: Font; strong: Font; label: Font };

const slots: readonly SignalSlot[] = [1, 2, 3, 4, 5, 6];
const noLimits: readonly PlotLimit[] = [];
const flagHeight = 15;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
const snap = (value: number) => Math.round(value) + 0.5;
const finite = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value);
const labelPrefix = (limit: PlotLimit) => limit.label ?? (limit.tone === "caution" ? "CAUT" : "WARN");
const longest = (traces: readonly Trace[]) => traces.reduce((count, trace) => Math.max(count, trace.samples.length), 0);

function decimals(precision: number) {
  return finite(precision) ? clamp(Math.trunc(precision), 0, 12) : 1;
}

function fixed(value: number, precision: number) {
  const formatted = value.toFixed(precision);
  return Number(formatted) === 0 ? (0).toFixed(precision) : formatted.replace(/^-/, "−");
}

function latest(trace: Trace) {
  for (let index = trace.samples.length - 1; index >= 0; index--) {
    const value = trace.samples[index];
    if (finite(value)) return value;
  }
  return null;
}

function traceStyle(trace: Trace) {
  return trace.color ? { "--iu-plot-color": trace.color } as CSSProperties : undefined;
}

let canvas: CanvasRenderingContext2D | null | undefined;
function textWidth(text: string, metrics: Font) {
  canvas ??= document.createElement("canvas").getContext("2d");
  if (!canvas) return text.length * 8;
  canvas.font = metrics.font;
  return canvas.measureText(text).width + Math.max(0, text.length - 1) * metrics.tracking;
}

function readFont(node: Element): Font {
  const style = getComputedStyle(node);
  return {
    font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
    tracking: Number.parseFloat(style.letterSpacing) || 0,
  };
}

function usePlotMeasurement(ref: RefObject<HTMLDivElement | null>) {
  const [measurement, setMeasurement] = useState<PlotMeasurement>();
  useEffect(() => {
    const area = ref.current;
    if (!area) return;
    const data = area.querySelector(".iu-plot-data-probe")!;
    const strong = area.querySelector(".iu-plot-strong-probe")!;
    const label = area.querySelector(".iu-plot-label-probe")!;
    let frame = 0;
    let active = true;
    let size = { width: area.clientWidth, height: area.clientHeight };
    const schedule = () => {
      if (!active || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const width = Math.round(size.width);
        const height = Math.round(size.height);
        setMeasurement(width > 0 && height > 0 ? {
          width, height,
          data: readFont(data), strong: readFont(strong), label: readFont(label),
        } : undefined);
      });
    };
    const resize = new ResizeObserver(([entry]) => { size = entry.contentRect; schedule(); });
    const attributes = new MutationObserver(schedule);
    for (let node: Element | null = area; node; node = node.parentElement) {
      attributes.observe(node, { attributes: true, attributeFilter: ["class", "style", "data-iu-density", "data-iu-typeface"] });
    }
    resize.observe(area);
    document.fonts?.addEventListener("loadingdone", schedule);
    document.fonts?.ready.then(schedule);
    schedule();
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      resize.disconnect();
      attributes.disconnect();
      document.fonts?.removeEventListener("loadingdone", schedule);
    };
  }, [ref]);
  return measurement;
}

function chartLayout(measurement: PlotMeasurement, domain: SignalPlotProps["domain"], duration: number,
  direction: NonNullable<SignalPlotProps["timeDirection"]>, unit: string | undefined, limits: readonly PlotLimit[],
  valid: boolean, requestedYStep?: number, requestedXStep?: number) {
  const { width, height, data, label, strong } = measurement;
  const top = 10;
  const bottom = Math.max(top + 1, height - 20);
  const [low, high] = domain;
  const yStep = finite(requestedYStep) && requestedYStep > 0 ? requestedYStep : niceStep(high - low, Math.max(2, Math.floor((bottom - top) / 48)));
  const ys = valid ? tickValues(low, high, yStep) : [];
  const activeLimits = valid ? limits.filter(limit => limit.value >= low && limit.value <= high) : [];
  const yLabels = ys.map(value => formatTick(value, yStep));
  const gutter = Math.max(width < 500 ? 30 : 36, 11 + Math.max(textWidth(unit ?? "", strong), ...yLabels.map(value => textWidth(value, data))));
  const left = Math.min(Math.ceil(gutter), Math.max(1, width - 10));
  const limitLabels = activeLimits.map(limit => {
    const number = String(limit.value).replace(/^-/, "−");
    return { limit, number, label: `${labelPrefix(limit)} ${number}` };
  });
  const margin = width >= 500 && limitLabels.length ? clamp(Math.ceil(Math.max(...limitLabels.map(item => textWidth(item.label.toUpperCase(), label))) + 8), 46, 96) : 8;
  const right = Math.max(left + 1, width - margin);
  const rect = { left, right, top, bottom, width: right - left, height: bottom - top };
  const y = (value: number) => bottom - (value - low) / (high - low) * rect.height;
  const xStep = finite(requestedXStep) && requestedXStep > 0 ? requestedXStep : timeStep(duration, Math.max(1, Math.floor(rect.width / 80)));
  const firstTime = direction === "lookback" ? -duration : 0;
  const times = valid ? tickValues(firstTime, firstTime + duration, xStep) : [];
  const xTicks = times.map((value, index) => {
    const edge = index === times.length - 1 ? "end" : index === 0 ? "start" : "middle";
    const text = formatTick(value, xStep) + (edge === "end" ? " s" : "");
    const x = left + (value - firstTime) / duration * rect.width;
    const size = textWidth(text, edge === "end" ? strong : data);
    const start = x - (edge === "end" ? size : edge === "middle" ? size / 2 : 0);
    return { value, edge, text, x, start, end: start + size } as const;
  });
  const displayLimits = limitLabels.sort((a, b) => b.limit.value - a.limit.value);
  let labelY = top - 7.5;
  const labels = displayLimits.map(item => {
    labelY = Math.max(labelY + 11, y(item.limit.value) + 3.5);
    return { ...item, display: textWidth(item.label.toUpperCase(), label) <= margin - 6 ? item.label : item.number, y: labelY };
  });
  let labelBottom = bottom + 3.5;
  for (let index = labels.length - 1; index >= 0; index--) {
    labels[index].y = Math.min(labelBottom, labels[index].y);
    labelBottom = labels[index].y - 11;
  }
  return { rect, y, xStep, firstTime, xTicks, ys, yLabels, activeLimits, labels };
}

type ChartLayout = ReturnType<typeof chartLayout>;
type SlottedTrace = { trace: Trace; slot: SignalSlot };

function sampleX(rect: ChartLayout["rect"], index: number, count: number) {
  return rect.left + (count > 1 ? index / (count - 1) : 1) * rect.width;
}

function tracePath(trace: Trace, layout: ChartLayout) {
  const { samples } = trace;
  return samples.map((sample, index) => {
    if (!finite(sample)) return "";
    const x = sampleX(layout.rect, index, samples.length);
    const y = layout.y(sample).toFixed(2);
    if (finite(samples[index - 1])) return `L${x.toFixed(2)} ${y}`;
    // A move command alone does not show the first reading or another isolated sample.
    if (!finite(samples[index + 1])) return `M${(x - 0.75).toFixed(2)} ${y}h1.5`;
    return `M${x.toFixed(2)} ${y}`;
  }).join(" ");
}

function cursorLayout(index: number, count: number, traces: readonly SlottedTrace[], layout: ChartLayout, measurement: PlotMeasurement,
  domain: SignalPlotProps["domain"], duration: number, precision: number, unit?: string) {
  const { rect, y, firstTime } = layout;
  const x = sampleX(rect, index, count);
  const seconds = firstTime + (count > 1 ? index / (count - 1) : 1) * duration;
  const time = `${fixed(seconds, 1)} s`;
  const timeWidth = Math.ceil(textWidth(time, measurement.strong) + 10);
  const timeLeft = clamp(x - timeWidth / 2, rect.left, Math.max(rect.left, rect.right - timeWidth));
  const values = traces.flatMap(({ trace, slot }) => {
    const sample = traceSample(trace, index, count);
    if (!finite(sample) || sample < domain[0] || sample > domain[1]) return [];
    const text = `${fixed(sample, precision)}${unit ? ` ${unit}` : ""}`;
    return [{ trace, slot, y: y(sample), text, width: Math.ceil(textWidth(text, measurement.strong) + 10) }];
  });
  const flagValues = values.filter(value => value.width + 7 <= rect.width);
  const maxFlags = Math.max(0, Math.floor((rect.height + 2) / 17));
  const fitting = flagValues.slice(0, maxFlags);
  const placed = layoutFlags(fitting, rect, x);
  const flags = fitting.map((flag, index) => ({ ...flag, ...placed[index] }));
  return { x, time, timeLeft, timeWidth, values, flags };
}

type PlotCursor = ReturnType<typeof cursorLayout>;

export function PlotLegend({ traces, index = null, precision = 1, quality = "live", onTraceToggle, className }: PlotLegendProps) {
  const count = longest(traces);
  const places = decimals(precision);
  return (
    <ul className={className ? `iu-plot-legend ${className}` : "iu-plot-legend"} data-quality={quality} aria-label="Traces">
      {traces.map((trace, position) => {
        const value = trace.hidden ? null : index == null ? latest(trace) : traceSample(trace, index, count);
        const slot = trace.signal ?? slots[position % slots.length];
        const content = <>
          <svg className="iu-plot-swatch" data-signal={slot} style={traceStyle(trace)} width="18" height="6" viewBox="0 0 18 6" aria-hidden="true">
            <line x1="0" x2="18" y1="3" y2="3" />
          </svg>
          <span className="iu-plot-legend-label" title={trace.label}>{trace.label}</span>
          <span className="iu-plot-legend-value">
            {finite(value) ? fixed(value, places) : <><span aria-hidden="true">---</span><span className="iu-sr">no data</span></>}
          </span>
          {!onTraceToggle && trace.hidden && <span className="iu-sr">hidden</span>}
        </>;
        const itemClass = trace.hidden ? "iu-plot-legend-item is-off" : "iu-plot-legend-item";
        return <li key={trace.id} data-hidden={trace.hidden || undefined}>
          {onTraceToggle ? <button className={itemClass} type="button" aria-pressed={!trace.hidden} onClick={() => onTraceToggle(trace.id)}>{content}</button>
            : <span className={itemClass}>{content}</span>}
        </li>;
      })}
    </ul>
  );
}

function PlotGraphic({ measurement, layout, state, visible, domain, flags, id, unit, gaps, count, staleNote }: {
  measurement: PlotMeasurement; layout: ChartLayout; state: PlotState; visible: readonly (SlottedTrace & { path: string })[];
  domain: SignalPlotProps["domain"]; flags?: PlotCursor; id: string; unit?: string;
  gaps: ReturnType<typeof findGaps>; count: number; staleNote?: string;
}) {
  const { width, height } = measurement;
  const { rect, y, ys, yLabels, xTicks, activeLimits, labels } = layout;
  const { left, right, top, bottom } = rect;
  const valid = state !== "invalid";
  const hatch = `${id}-hatch`;
  const clip = `${id}-clip`;
  const hideXLabel = (tick: ChartLayout["xTicks"][number]) => flags && tick.end > flags.timeLeft - 4 && tick.start < flags.timeLeft + flags.timeWidth + 4;
  return (
    <svg className="iu-plot-svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path className="iu-plot-hatch-mark" d="M3 0v6" />
        </pattern>
        <clipPath id={clip}><rect x={left} y={top} width={rect.width} height={rect.height} /></clipPath>
      </defs>
      {valid && <>
        <g className="iu-plot-bands" clipPath={`url(#${clip})`}>
          {limitBands(activeLimits, domain).map(band => <rect key={`${band.tone}:${band.from}:${band.to}`} className="iu-plot-band"
            data-tone={band.tone} x={left} y={y(band.to)} width={rect.width} height={y(band.from) - y(band.to)} />)}
        </g>
        <g className="iu-plot-grid">
          {ys.filter(value => Math.abs(y(value) - bottom) > 0.5).map(value => <line key={value} className="iu-plot-gridline"
            x1={left} x2={right} y1={snap(y(value))} y2={snap(y(value))} />)}
          {xTicks.filter(tick => tick.x > left + 0.5 && tick.x < right - 0.5).map(tick => <line key={tick.value} className="iu-plot-gridline"
            x1={snap(tick.x)} x2={snap(tick.x)} y1={top} y2={bottom} />)}
        </g>
      </>}
      <g className="iu-plot-axes">
        <line className="iu-plot-axis" x1={snap(left)} x2={snap(left)} y1={top} y2={bottom} />
        <line className="iu-plot-axis" x1={snap(right)} x2={snap(right)} y1={top} y2={bottom} />
        <line className="iu-plot-axis" x1={left} x2={right} y1={snap(bottom)} y2={snap(bottom)} />
      </g>
      {valid && <>
        <g className="iu-plot-ticks">
          {ys.map((value, index) => <text key={value} className="iu-plot-tick" data-axis="y" x={left - 5} y={y(value) + 3.5} textAnchor="end">{yLabels[index]}</text>)}
          {unit && <text className="iu-plot-tick iu-plot-unit" x={left - 5} y={(ys.length ? y(ys[ys.length - 1]) : top) + 15.5} textAnchor="end">{unit}</text>}
          {xTicks.filter(tick => !hideXLabel(tick)).map(tick => <text key={tick.value} className={`iu-plot-tick${tick.edge === "end" ? " iu-plot-unit" : ""}`}
            data-axis="x" x={tick.x} y={bottom + 13} textAnchor={tick.edge}>{tick.text}</text>)}
        </g>
        <g className="iu-plot-limits">
          {activeLimits.map(limit => <line key={limit.id} className="iu-plot-limit" data-tone={limit.tone}
            x1={left} x2={right} y1={snap(y(limit.value))} y2={snap(y(limit.value))} />)}
          {width >= 500 && labels.map(item => <text key={item.limit.id} className="iu-plot-limit-label" data-tone={item.limit.tone}
            x={right + 4} y={item.y}>{item.display}</text>)}
        </g>
        <g className="iu-plot-traces" clipPath={`url(#${clip})`}>
          {visible.map(({ trace, slot, path }) => <path key={trace.id} className="iu-plot-trace" data-trace={trace.id} data-signal={slot} style={traceStyle(trace)} d={path} />)}
        </g>
        <g className="iu-plot-gaps" clipPath={`url(#${clip})`}>
          {gaps.map(gap => {
            const start = sampleX(rect, gap.start, count);
            const end = sampleX(rect, gap.end, count);
            const middle = (start + end) / 2;
            const note = gap.trailing && staleNote && end - start > textWidth(staleNote, measurement.data) + 16 ? staleNote : undefined;
            const title = end - start > textWidth("NO DATA", measurement.label) + 16;
            const labelY = top + rect.height / 2 + (note ? -2 : 3.5);
            return <g key={`${gap.start}:${gap.end}`}>
              <rect className="iu-plot-gap" x={start} y={top} width={end - start} height={rect.height} fill={`url(#${hatch})`} />
              {start > left && <line className="iu-plot-gap-edge" x1={snap(start)} x2={snap(start)} y1={top} y2={bottom} />}
              {!gap.trailing && end < right && <line className="iu-plot-gap-edge" x1={snap(end)} x2={snap(end)} y1={top} y2={bottom} />}
              {title && <text className="iu-plot-gap-title" x={middle} y={labelY} textAnchor="middle">No data</text>}
              {title && note && <text className="iu-plot-gap-note" x={middle} y={labelY + 13} textAnchor="middle">{note}</text>}
            </g>;
          })}
        </g>
      </>}
      {flags && <g className="iu-plot-cursor">
        <line className="iu-plot-cursor-line" x1={snap(flags.x)} x2={snap(flags.x)} y1={top} y2={bottom} />
        {flags.values.map(value => <circle key={value.trace.id} className="iu-plot-marker" cx={flags.x} cy={value.y} r="3" data-signal={value.slot} style={traceStyle(value.trace)} />)}
        {flags.flags.map(flag => {
          const middle = flag.top + flagHeight / 2;
          return <g key={flag.trace.id} className="iu-plot-flag">
            {Math.abs(middle - flag.y) > 4 && <line className="iu-plot-flag-leader" x1={flags.x} y1={flag.y} x2={flag.left < flags.x ? flag.left + flag.width : flag.left} y2={middle} />}
            <rect className="iu-plot-flag-box" x={flag.left} y={flag.top} width={flag.width} height={flagHeight} />
            <text className="iu-plot-flag-text" x={flag.left + 5} y={flag.top + 11}>{flag.text}</text>
          </g>;
        })}
        <g className="iu-plot-time">
          <rect className="iu-plot-time-box" x={flags.timeLeft} y={bottom + 3} width={flags.timeWidth} height={flagHeight} />
          <text className="iu-plot-time-text" x={flags.timeLeft + flags.timeWidth / 2} y={bottom + 14} textAnchor="middle">{flags.time}</text>
        </g>
      </g>}
    </svg>
  );
}

export function SignalPlot({ label, traces, domain, duration, unit, timeDirection = "elapsed", limits = noLimits,
  yStep, xStep, precision = 1, legend = "below", cursor, onCursorChange, onTraceToggle, quality = "live",
  staleNote, staleAge, loading = false, empty, height, className }: SignalPlotProps) {
  const id = useId().replace(/:/g, "");
  const area = useRef<HTMLDivElement>(null);
  const measurement = usePlotMeasurement(area);
  const [pointer, setPointer] = useState<number | null>(null);
  const [keyboardIndex, setKeyboardIndex] = useState<number | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const heldFocus = useRef(false);
  const controlledKeyboard = useRef<number | null>(null);
  const count = longest(traces);
  const last = Math.max(0, count - 1);
  const places = decimals(precision);
  const valid = finite(domain[0]) && finite(domain[1]) && finite(domain[1] - domain[0]) && domain[1] > domain[0] && finite(duration) && duration > 0;
  const slotted = useMemo(() => traces.flatMap((trace, index) => trace.hidden ? [] : [{ trace, slot: trace.signal ?? slots[index % slots.length] }]), [traces]);
  const hasData = slotted.some(({ trace }) => trace.samples.some(finite));
  const state: PlotState = !valid ? "invalid" : hasData ? "ready" : loading ? "loading" : "empty";
  const layout = useMemo(() => measurement && chartLayout(measurement, domain, duration, timeDirection, unit, limits, valid, yStep, xStep),
    [measurement, domain, duration, timeDirection, unit, limits, valid, yStep, xStep]);
  const visible = useMemo(() => layout && valid ? slotted.map(item => ({ ...item, path: tracePath(item.trace, layout) })) : [], [layout, slotted, valid]);
  const gaps = useMemo(() => hasData ? findGaps(traces) : [], [hasData, traces]);
  const trailing = gaps.some(gap => gap.trailing);
  const controlled = cursor !== undefined;
  const requested = controlled ? cursor : pointer ?? (keyboardVisible ? keyboardIndex ?? last : null);
  const current = state === "ready" && finite(requested) ? clamp(Math.round(requested), 0, last) : null;
  const activeIndex = current ?? clamp(keyboardIndex ?? last, 0, last);
  const flags = current !== null && layout && measurement ? cursorLayout(current, count, slotted, layout, measurement, domain, duration, places, unit) : undefined;
  const seconds = (timeDirection === "lookback" ? -duration : 0) + (count > 1 ? activeIndex / last : 1) * duration;
  const ariaValues = slotted.map(({ trace }) => {
    const sample = traceSample(trace, activeIndex, count);
    return `${trace.label} ${finite(sample) ? fixed(sample, places) + (unit ? ` ${unit}` : "") : "no data"}`;
  });
  const units = unit ? ` ${unit}` : "";
  const stateDetail = state === "invalid" ? "Invalid scale. Set an ascending domain and a positive duration."
    : state === "loading" ? "Loading. Waiting for the first samples." : state === "empty" ? "No data. No samples in this window."
    : quality === "stale" ? `Stale. ${staleNote ?? staleAge ?? ""}`.trim() : "";
  const summary = [`${slotted.length} visible ${slotted.length === 1 ? "trace" : "traces"}.`, ...limits.filter(limit => finite(limit.value)).map(limit =>
    `${limit.tone === "warning" ? "Warning" : "Caution"} ${limit.side === "below" ? "below" : "above"} ${limit.value}${units}.`), stateDetail].filter(Boolean).join(" ");

  const pointAt = (event: PointerEvent<HTMLDivElement>) => {
    if (!layout || state !== "ready") return;
    const relative = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const index = Math.round(clamp((relative - layout.rect.left) / layout.rect.width, 0, 1) * last);
    if (!controlled) setPointer(index);
    onCursorChange?.(index);
  };

  const moveByKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!layout || state !== "ready") return;
    const step = event.shiftKey ? 10 : 1;
    const page = Math.max(1, Math.round(layout.xStep / duration * last));
    const position = controlled ? current ?? controlledKeyboard.current ?? last : keyboardIndex ?? last;
    let next: number | null;
    switch (event.key) {
      case "ArrowLeft": next = position - step; break;
      case "ArrowRight": next = position + step; break;
      case "PageUp": next = position + page; break;
      case "PageDown": next = position - page; break;
      case "Home": next = 0; break;
      case "End": next = last; break;
      case "Escape": next = null; break;
      default: return;
    }
    event.preventDefault();
    if (next !== null) next = clamp(next, 0, last);
    if (controlled) {
      if (next !== null) controlledKeyboard.current = next;
    } else {
      setPointer(null);
      if (next !== null) setKeyboardIndex(next);
      setKeyboardVisible(next !== null);
    }
    onCursorChange?.(next);
  };

  return (
    <figure className={className ? `iu-plot ${className}` : "iu-plot"} data-quality={quality} data-state={state} data-compact={measurement ? measurement.width < 500 : undefined}>
      <div ref={area} className="iu-plot-area" role="slider" aria-label={`${label} cursor`} aria-describedby={`${id}-summary`}
        aria-disabled={state !== "ready" || undefined} tabIndex={state === "ready" ? 0 : -1}
        aria-valuemin={0} aria-valuemax={last} aria-valuenow={activeIndex}
        aria-valuetext={state === "ready" ? `${fixed(seconds, 1)} s.${ariaValues.length ? ` ${ariaValues.join(", ")}` : ""}` : stateDetail}
        style={finite(height) && height > 0 ? { height, minHeight: height, flex: "0 0 auto" } : undefined}
        onFocus={event => {
          if (event.target !== event.currentTarget || state !== "ready") return;
          heldFocus.current = true;
          if (controlled) {
            controlledKeyboard.current = current;
            return;
          }
          setKeyboardIndex(last);
          setKeyboardVisible(true);
          onCursorChange?.(pointer ?? last);
        }}
        onBlur={event => {
          if (event.target !== event.currentTarget) return;
          heldFocus.current = false;
          if (controlled) return;
          setPointer(null);
          setKeyboardVisible(false);
          onCursorChange?.(null);
        }}
        onPointerMove={pointAt} onPointerDown={event => { if (event.pointerType === "touch") pointAt(event); }}
        onPointerLeave={() => {
          if (!controlled) setPointer(null);
          const position = controlled ? controlledKeyboard.current : (keyboardVisible ? keyboardIndex ?? last : null);
          onCursorChange?.(heldFocus.current && position !== null ? clamp(position, 0, last) : null);
        }}
        onKeyDown={moveByKey}>
        <span className="iu-plot-data-probe" aria-hidden="true" />
        <span className="iu-plot-strong-probe" aria-hidden="true" />
        <span className="iu-plot-label-probe" aria-hidden="true" />
        {measurement && layout && <>
          <PlotGraphic measurement={measurement} layout={layout} state={state} visible={visible} domain={domain} flags={flags} id={id} unit={unit}
            gaps={gaps} count={count} staleNote={quality === "stale" ? staleNote : undefined} />
          {quality === "stale" && state === "ready" && !trailing && <div className="iu-plot-stale" style={{ right: measurement.width - layout.rect.right + 6, top: layout.rect.top + 6 }}>
            <Annunciator label="Stale" detail={staleAge} tone="caution" on size="sm" />
          </div>}
          {state !== "ready" && <div className="iu-plot-overlay" style={{ left: layout.rect.left + 12, top: layout.rect.top + 4, maxWidth: Math.max(0, Math.min(360, layout.rect.width - 24)) }}>
            {state === "invalid" ? <EmptyState framed state="error" title="Invalid scale" detail="Set an ascending domain and a positive duration." />
              : state === "loading" ? <EmptyState framed state="loading" title="Loading" detail="Waiting for the first samples." />
              : empty ?? <EmptyState framed title="No data" detail="No samples in this window." />}
          </div>}
        </>}
      </div>
      <p className="iu-sr" id={`${id}-summary`}>{summary}</p>
      {legend === "below" && state !== "invalid" && traces.length > 0 && <PlotLegend traces={traces} index={current} precision={places} quality={quality} onTraceToggle={onTraceToggle} />}
    </figure>
  );
}
