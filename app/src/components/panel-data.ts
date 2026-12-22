import type { Source } from "../bridge";
import type { ReadoutLimits } from "./instrument/format";
import type { PlotLimit, SignalSlot, Trace } from "./instrument/signal-plot";

export const levelLimits = { min: 0, max: 100, cautionLow: 10, cautionHigh: 80, warningHigh: 90 } as const satisfies ReadoutLimits;
export const plotDomain = [levelLimits.min, levelLimits.max] as const;
export const plotLimits = [
  { id: "caution", tone: "caution", value: levelLimits.cautionHigh, band: true },
  { id: "warning", tone: "warning", value: levelLimits.warningHigh, band: true },
] as const satisfies readonly PlotLimit[];

const slotByChannel: Readonly<Record<string, SignalSlot>> = { primary: 1, secondary: 2, bench: 3 };
const slots: readonly SignalSlot[] = [1, 2, 3, 4, 5, 6];

export function sourceSlot(source: Source, index: number): SignalSlot {
  return Object.hasOwn(slotByChannel, source.id) ? slotByChannel[source.id] : slots[index % slots.length];
}

export function sourceCode(source: Source, index: number) {
  const order = Object.hasOwn(slotByChannel, source.id) ? slotByChannel[source.id] : index + 1;
  return "CH" + String(order).padStart(2, "0");
}

export function historyTraces(sources: readonly Source[], hidden: ReadonlySet<string>, duration: number, staleSeconds: number): Trace[] {
  const points = duration + 1;
  const missing = Math.min(points, staleSeconds);
  return sources.map((source, index) => {
    // The bridge emits samples one second apart, ending at the snapshot timestamp.
    const available = points - missing;
    const tail = available > 0 ? source.samples.slice(-available) : [];
    const samples = Array.from({ length: points }, (_, tick) => tail[tick - (available - tail.length)] ?? null);
    return { id: source.id, label: source.label, signal: sourceSlot(source, index), hidden: hidden.has(source.id), samples };
  });
}
