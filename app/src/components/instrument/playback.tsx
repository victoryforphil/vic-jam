"use client";

import type { CSSProperties, KeyboardEvent } from "react";

export interface PlaybackControlsProps {
  playing: boolean;
  position: number;
  duration: number;
  onPlayingChange: (playing: boolean) => void;
  onSeek: (position: number) => void;
  step?: number;
  loop?: boolean;
  onLoopChange?: (loop: boolean) => void;
  rate?: number;
  rates?: readonly number[];
  onRateChange?: (rate: number) => void;
  formatTime?: (seconds: number, duration: number) => string;
  label?: string;
}

const defaultRates = [0.25, 0.5, 1, 2, 4] as const;
const validDuration = (duration: number) => Number.isFinite(duration) && duration > 0;

export function formatTimecode(seconds: number, duration: number, fractionDigits: 0 | 1 | 2 | 3 = 1): string {
  const withHours = Number.isFinite(duration) && duration >= 3600;
  const fractionPlaceholder = fractionDigits ? `.${"-".repeat(fractionDigits)}` : "";
  if (!validDuration(duration) || !Number.isFinite(seconds) || seconds < 0) {
    return `${withHours ? "-:" : ""}--:--${fractionPlaceholder}`;
  }
  const rounded = Number(seconds.toFixed(fractionDigits));
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor(rounded / 60) % (withHours ? 60 : Infinity);
  const remainder = (rounded % 60).toFixed(fractionDigits);
  const secondText = remainder.padStart(2 + (fractionDigits ? fractionDigits + 1 : 0), "0");
  return `${withHours ? `${hours}:` : ""}${String(minutes).padStart(2, "0")}:${secondText}`;
}

const glyphs = {
  start: "M6 5v14M19 6l-9 6 9 6z",
  back: "M17 6l-8 6 8 6zM7 6v12",
  play: "M8 5.5v13l10.5-6.5z",
  pause: "M7 5.5h3.5v13H7zM13.5 5.5H17v13h-3.5z",
  forward: "M7 6l8 6-8 6zM17 6v12",
  end: "M18 5v14M5 6l9 6-9 6z",
  loop: "M4 12V9.5A3.5 3.5 0 0 1 7.5 6H19M16 3l3 3-3 3M20 12v2.5a3.5 3.5 0 0 1-3.5 3.5H5M8 21l-3-3 3-3",
};

export function PlaybackControls({
  playing, position, duration, onPlayingChange, onSeek, step, loop = false, onLoopChange,
  rate = 1, rates = defaultRates, onRateChange, formatTime = formatTimecode, label = "Playback",
}: PlaybackControlsProps) {
  const valid = validDuration(duration);
  const clamp = (value: number) => Math.max(0, Math.min(duration, value));
  const current = valid && Number.isFinite(position) ? clamp(position) : 0;
  const increment = step !== undefined && validDuration(step) ? step : 1;
  const showSteps = step !== undefined;
  const time = valid ? formatTime(current, duration) : formatTimecode(NaN, duration);
  const total = valid ? formatTime(duration, duration) : time;
  const rateChoices = rates.includes(rate) ? rates : [...rates, rate].sort((a, b) => a - b);
  const togglePlaying = () => onPlayingChange(!playing);
  const seek = (value: number) => onSeek(clamp(value));

  function scrub(event: KeyboardEvent<HTMLInputElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const delta = event.shiftKey ? (showSteps ? 1 : 10) : increment;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowUp": next = current + delta; break;
      case "ArrowLeft":
      case "ArrowDown": next = current - delta; break;
      case "PageUp": next = current + duration / 10; break;
      case "PageDown": next = current - duration / 10; break;
      case "Home": next = 0; break;
      case "End": next = duration; break;
      case " ":
        event.preventDefault();
        togglePlaying();
        return;
      default: return;
    }
    event.preventDefault();
    seek(next);
  }

  function key(kind: "start" | "back" | "toggle" | "forward" | "end" | "loop", name: string, action: () => void) {
    const glyph = kind === "toggle" ? (playing ? "pause" : "play") : kind;
    return <button type="button" className="iu-playback-key" data-key={kind} aria-label={name} title={name}
      aria-pressed={kind === "loop" ? loop : undefined} disabled={!valid} onClick={action}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={glyphs[glyph]} /></svg>
    </button>;
  }

  return <div className={valid ? "iu-playback" : "iu-playback iu-playback-disabled"} role="group" aria-label={label}>
    <div className="iu-playback-body">
      <span className="iu-playback-keys">
        {showSteps && key("start", "Go to start", () => seek(0))}
        {showSteps && key("back", "Step back", () => seek(current - increment))}
        {key("toggle", playing ? "Pause" : "Play", togglePlaying)}
        {showSteps && key("forward", "Step forward", () => seek(current + increment))}
        {showSteps && key("end", "Go to end", () => seek(duration))}
        {onLoopChange && key("loop", "Loop", () => onLoopChange(!loop))}
      </span>
      <span className="iu-playback-clock">
        <output className="iu-playback-time" aria-live="off">{time}</output>
        <span className="iu-playback-time is-total">/ {total}</span>
      </span>
      <input className="iu-playback-scrubber" type="range" min="0" max={valid ? duration : 1} step="any" value={current}
        aria-label="Playback position" aria-valuetext={`${time} of ${total}`}
        style={{ "--iu-scrub": `${valid ? current / duration * 100 : 0}%` } as CSSProperties}
        disabled={!valid} onChange={event => seek(event.currentTarget.valueAsNumber)} onKeyDown={scrub} />
      {onRateChange && <span className="iu-playback-rate">
        <select aria-label="Playback rate" value={rate} disabled={!valid} onChange={event => onRateChange(Number(event.currentTarget.value))}>
          {rateChoices.map(value => <option key={value} value={value}>{value}×</option>)}
        </select>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </span>}
    </div>
  </div>;
}
