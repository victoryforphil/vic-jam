export type SignalSlot = 1 | 2 | 3 | 4 | 5 | 6;

export interface Trace {
  id: string;
  label: string;
  /** Equally spaced samples across the duration. Null and non-finite values break the trace. */
  samples: readonly (number | null)[];
  /** Style slot. Defaults to the trace's position modulo six, plus one. */
  signal?: SignalSlot;
  /** Optional CSS color override. The dash still comes from the slot. */
  color?: string;
  /** Not drawn. The legend still shows the trace in its off state. */
  hidden?: boolean;
}

export interface PlotLimit {
  id: string;
  tone: "caution" | "warning";
  value: number;
  /** Out-of-limit side. Defaults to above. */
  side?: "above" | "below";
  /** Whether to fill the out-of-limit side. Defaults to false. */
  band?: boolean;
  /** Optional label text before the limit value. */
  label?: string;
}

const timeSteps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
const flagHeight = 15;
const flagSpacing = 17;
const flagGap = 7;

function minimumStep(span: number, maxIntervals: number) {
  if (!Number.isFinite(span) || span <= 0 || !Number.isFinite(maxIntervals)) return NaN;
  return span / Math.max(1, Math.floor(maxIntervals));
}

/** Choose a 1/2/2.5/5 decade step. A single argument is the minimum acceptable step. */
export function niceStep(span: number, maxIntervals = 1): number {
  const raw = minimumStep(span, maxIntervals);
  if (!Number.isFinite(raw) || raw <= 0) return NaN;
  const decade = 10 ** Math.floor(Math.log10(raw));
  if (decade === 0) return raw;
  return [1, 2, 2.5, 5, 10].map(value => value * decade).find(step => Number.isFinite(step) && step >= raw) ?? raw;
}

export function timeStep(span: number, maxIntervals: number): number {
  const raw = minimumStep(span, maxIntervals);
  if (!Number.isFinite(raw) || raw <= 0) return NaN;
  return timeSteps.find(step => step >= raw) ?? niceStep(span, maxIntervals);
}

function decimals(step: number) {
  const [coefficient, exponent = "0"] = String(step).split("e");
  return Math.max(0, Math.min(100, (coefficient.split(".")[1]?.length ?? 0) - Number(exponent)));
}

function snapIndex(index: number) {
  const nearest = Math.round(index);
  const tolerance = Math.min(1e-7, Number.EPSILON * Math.max(1, Math.abs(index)) * 4);
  return Math.abs(nearest - index) <= tolerance ? nearest : index;
}

export function tickValues(low: number, high: number, step: number): number[] {
  if (![low, high, step].every(Number.isFinite) || low > high || step <= 0) return [];
  const first = Math.ceil(snapIndex(low / step));
  const last = Math.floor(snapIndex(high / step));
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first > last) return [];
  const precision = decimals(step);
  // An explicit step can be far denser than the display; retain multiples without allocating an unbounded array.
  const stride = Math.max(1, Math.ceil((last - first + 1) / 10_000));
  const ticks: number[] = [];
  for (let index = first; index <= last; index += stride) {
    const rounded = Number((index * step).toFixed(precision));
    const tick = precision === 100 && rounded === 0 ? index * step : rounded;
    ticks.push(Object.is(tick, -0) ? 0 : tick);
  }
  return ticks;
}

export function formatTick(value: number, step: number): string {
  if (!Number.isFinite(value)) return "—";
  const precision = Number.isFinite(step) && step > 0 ? decimals(step) : 0;
  const text = value.toFixed(precision);
  return Number(text) === 0 ? (0).toFixed(precision) : text.replace("-", "−");
}

interface LimitBand {
  tone: PlotLimit["tone"];
  from: number;
  to: number;
}

export function limitBands(limits: readonly PlotLimit[], domain: readonly [number, number]): LimitBand[] {
  const [low, high] = domain;
  if (!Number.isFinite(low) || !Number.isFinite(high) || low >= high) return [];
  const visible = limits.filter(({ value }) => Number.isFinite(value) && value >= low && value <= high);
  const bands: LimitBand[] = [];
  for (const side of ["above", "below"] as const) {
    const sided = visible.filter(limit => (limit.side ?? "above") === side);
    const above = side === "above";
    const edge = above ? high : low;
    const boundary = (values: number[]) => values.reduce((current, value) =>
      above ? Math.min(current, value) : Math.max(current, value), edge);
    const warningEdge = boundary(sided.filter(limit => limit.tone === "warning").map(limit => limit.value));
    for (const tone of ["caution", "warning"] as const) {
      const start = boundary(sided.filter(limit => limit.band && limit.tone === tone).map(limit => limit.value));
      const end = tone === "caution" ? warningEdge : edge;
      const [from, to] = above ? [start, end] : [end, start];
      if (from < to) bands.push({ tone, from, to });
    }
  }
  return bands;
}

/** Maps a plot-wide index to the corresponding sample on an equally spaced trace. */
export function traceSample(trace: Trace, index: number, sampleCount: number): number | null | undefined {
  const length = trace.samples.length;
  if (length === 0 || !Number.isFinite(index)) return undefined;
  if (length === 1 || sampleCount <= 1) return trace.samples[0];
  return trace.samples[Math.round(index / (sampleCount - 1) * (length - 1))];
}

export function findGaps(traces: readonly Trace[]): { start: number; end: number; trailing: boolean }[] {
  const count = traces.reduce((largest, trace) => Math.max(largest, trace.samples.length), 0);
  const visible = traces.filter(trace => !trace.hidden && trace.samples.length > 0);
  const gaps: ReturnType<typeof findGaps> = [];
  let firstMissing = -1;
  if (visible.length === 0) return gaps;

  for (let index = 0; index <= count; index++) {
    const finite = index < count && visible.some(trace => Number.isFinite(traceSample(trace, index, count)));
    if (!finite && index < count) {
      if (firstMissing === -1) firstMissing = index;
      continue;
    }
    if (firstMissing !== -1 && index - firstMissing >= 2) {
      gaps.push({ start: Math.max(0, firstMissing - 1), end: Math.min(index, count - 1), trailing: index === count });
    }
    firstMissing = -1;
  }
  return gaps;
}

export function layoutFlags(
  items: readonly { y: number; width: number }[],
  plot: { top: number; bottom: number; right: number },
  cursorX: number,
): { top: number; left: number }[] {
  const lastTop = Math.max(plot.top, plot.bottom - flagHeight);
  const spacing = Math.min(flagSpacing, (lastTop - plot.top) / Math.max(1, items.length - 1));
  const sorted = items.map((item, index) => ({ ...item, index })).sort((a, b) => a.y - b.y);
  const positions = sorted.map(item => Math.max(plot.top, item.y - flagHeight / 2));
  for (let index = 1; index < positions.length; index++) {
    positions[index] = Math.max(positions[index], positions[index - 1] + spacing);
  }
  let ceiling = lastTop;
  for (let index = positions.length - 1; index >= 0; index--) {
    positions[index] = Math.min(positions[index], ceiling);
    ceiling = positions[index] - spacing;
  }
  const flip = sorted.some(({ width }) => cursorX + flagGap + width > plot.right);
  const result = new Array<{ top: number; left: number }>(items.length);
  for (const [order, item] of sorted.entries()) {
    result[item.index] = { top: positions[order], left: flip ? cursorX - flagGap - item.width : cursorX + flagGap };
  }
  return result;
}
