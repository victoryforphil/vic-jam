"use client";
import { useEffect, useState, type RefObject } from "react";
import type { InstrumentHudProps } from "./instrument-hud";

export type InstrumentQuality = "live" | "stale" | "invalid";

type InstrumentSize = { width: number; height: number };

export function normalizeBank(roll: number): number {
  if (roll >= -180 && roll < 180) return roll || 0;
  return ((roll % 360) + 540) % 360 - 180;
}

export function formatAngle(value: number): string {
  if (!Number.isFinite(value)) return "---";
  const formatted = value.toFixed(1);
  return Number(formatted) === 0 ? "0.0" : formatted.replace("-", "−");
}

export function formatHeading(value: number): string {
  if (!Number.isFinite(value)) return "---";
  const wrapped = ((value % 360) + 360) % 360;
  return String(Math.round(wrapped) % 360).padStart(3, "0");
}

export function attitudeState({ pitch, roll, quality = "live" }: Pick<InstrumentHudProps, "pitch" | "roll" | "quality">): InstrumentQuality | "nodata" {
  if (!Number.isFinite(pitch) || !Number.isFinite(roll)) return "nodata";
  return quality === "invalid" || Math.abs(pitch) > 90 ? "invalid" : quality;
}

export function buildAttitudeGeometry(width: number, height: number) {
  const S = Math.min(width, height);
  const majorHalf = Math.max(16, Math.min(26, 0.11 * S));
  return {
    S,
    cx: width / 2,
    cy: height / 2 + 6,
    ppd: (height - 40) / 50,
    R: 0.42 * S,
    majorHalf,
    minorHalf: Math.round(majorHalf * 0.46),
    wingOuter: Math.min(46, 0.29 * S),
    wingInner: Math.min(20, 0.125 * S),
    labelsBoth: S >= 200,
    minorRungs: S >= 140,
  };
}

export function useMeasuredSize(ref: RefObject<Element | null>, fallback: InstrumentSize): InstrumentSize {
  const [measured, setMeasured] = useState<InstrumentSize>();
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      const width = Math.round(entries[0].contentRect.width);
      const height = Math.round(entries[0].contentRect.height);
      if (width <= 0 || height <= 0) return;
      setMeasured(previous => previous?.width === width && previous.height === height ? previous : { width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return measured ?? fallback;
}

let canvasContext: CanvasRenderingContext2D | null | undefined;

export function measureText(text: string, font: string): number {
  if (typeof document === "undefined") return [...text].length * 8;
  canvasContext ??= document.createElement("canvas").getContext("2d");
  if (!canvasContext) return [...text].length * 8;
  canvasContext.font = font;
  return canvasContext.measureText(text).width;
}

export function useInstrumentFont(ref: RefObject<Element | null>, selector?: string, fallbackSize = 10): string {
  const [measured, setMeasured] = useState<{ font: string }>();
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let connected = true;
    const update = (force = false) => {
      if (!connected) return;
      const part = selector ? root.querySelector(selector) : root;
      const style = getComputedStyle(part ?? root);
      const family = part ? style.fontFamily : style.getPropertyValue("--iu-font-data").trim() || style.fontFamily;
      const weight = part ? style.fontWeight : "500";
      const size = part ? style.fontSize : `${fallbackSize}px`;
      const font = `${weight} ${size} ${family}`;
      setMeasured(previous => !force && previous?.font === font ? previous : { font });
    };
    const refresh = () => update();
    const afterFontLoad = () => update(true);
    const ancestorChanges = new MutationObserver(refresh);
    for (let ancestor: Element | null = root; ancestor; ancestor = ancestor.parentElement) {
      ancestorChanges.observe(ancestor, { attributes: true, attributeFilter: ["class", "style", "data-iu-density", "data-iu-typeface"] });
    }
    update();
    document.fonts?.addEventListener("loadingdone", afterFontLoad);
    document.fonts?.ready.then(afterFontLoad);
    return () => {
      connected = false;
      ancestorChanges.disconnect();
      document.fonts?.removeEventListener("loadingdone", afterFontLoad);
    };
  }, [ref, selector, fallbackSize]);
  return measured?.font ?? `500 ${fallbackSize}px monospace`;
}

export interface ScaleTapeZone {
  from: number;
  to: number;
  level: "caution" | "warning";
}

export function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return NaN;
  const decade = 10 ** Math.floor(Math.log10(raw));
  if (decade === 0) return raw;
  return [1, 2, 2.5, 5, 10].map(multiplier => multiplier * decade).find(step => step >= raw) ?? raw;
}

export function tapeLevel(value: number, zones: readonly ScaleTapeZone[] = []): "normal" | "caution" | "warning" {
  let result: "normal" | "caution" = "normal";
  for (const { from, to, level } of zones) {
    if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
    if (!(value >= Math.min(from, to) && value <= Math.max(from, to))) continue;
    if (level === "warning") return level;
    result = level;
  }
  return result;
}

interface TapeTickOptions {
  min: number;
  max: number;
  value: number;
  length: number;
  step: number;
  minorTicks: number;
  span?: number;
  wrap?: boolean;
  orientation: "horizontal" | "vertical";
  labelNeed: number;
}

export function buildTapeTicks({
  min, max, value, length, step, minorTicks, span, wrap, orientation, labelNeed,
}: TapeTickOptions): { position: number; value: number; major: boolean; labeled: boolean }[] {
  const domain = max - min;
  const extent = span ?? domain;
  const padding = span === undefined ? Math.min(orientation === "horizontal" ? 24 : 12, length / 4) : 0;
  const usable = length - padding * 2;
  if (![domain, extent, length, step].every(Number.isFinite) || domain <= 0 || extent <= 0 ||
      usable <= 0 || step <= 0 || !Number.isInteger(minorTicks) || minorTicks < 0 || minorTicks > 9) return [];

  const repeats = span !== undefined && wrap;
  const center = Number.isFinite(value) ? value : min + domain / 2;
  const lower = span === undefined ? min : center - span / 2;
  const upper = span === undefined ? max : center + span / 2;
  const pitch = step / extent * usable;
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || upper <= lower || pitch <= 0) return [];

  const subdivisions = pitch / (minorTicks + 1) >= 4 ? minorTicks + 1 : 1;
  const interval = step / subdivisions;
  const stride = Math.max(1, Math.ceil(1 / pitch));
  const labelStride = [1, 2, 5, 10].find(factor => factor * pitch >= labelNeed) ?? 10;
  const ticks: ReturnType<typeof buildTapeTicks> = [];
  const tolerance = 1e-9;

  const addInterval = (offset: number) => {
    const first = Math.ceil(Math.max(min, lower - offset) / interval - tolerance);
    const last = Math.floor(Math.min(max, upper - offset) / interval + tolerance);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return;

    const firstIndex = Math.ceil(first / stride) * stride;
    for (let index = firstIndex; index <= last; index += stride) {
      const scaled = index * interval;
      if (repeats && scaled >= max - interval * tolerance) break;
      const distance = (scaled + offset - lower) / extent * usable + padding;
      const position = orientation === "vertical" ? length - distance : distance;
      const major = index % subdivisions === 0;
      ticks.push({ position, value: scaled, major, labeled: major && (index / subdivisions) % labelStride === 0 });
    }
  };

  if (!repeats) {
    addInterval(0);
  } else {
    const first = Math.floor((lower - min) / domain);
    const last = Math.floor((upper - min) / domain);
    const periodStride = Math.max(1, Math.ceil(extent / domain / usable));
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return [];
    for (let cycle = first; cycle <= last; cycle += periodStride) addInterval(cycle * domain);
  }
  return ticks;
}
