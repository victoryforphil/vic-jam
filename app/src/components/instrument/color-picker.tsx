"use client";

import { useRef, useState, type PointerEvent } from "react";
import { Button } from "./button";
import { RangeSlider, TextInput } from "./fields";

export interface ColorPickerProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  /** An undefined preview restores the committed color. */
  onPreview?: (hex?: string) => void;
  disabled?: boolean;
}

function parseHex(text: string) {
  const digits = text.trim().replace(/^#/, "");
  return /^[a-f0-9]{6}$/i.test(digits) ? "#" + digits.toLowerCase() : undefined;
}

function fromHex(hex: string) {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  const r = channel(1), g = channel(3), b = channel(5);
  const brightness = Math.max(r, g, b);
  const delta = brightness - Math.min(r, g, b);
  if (!delta) return { hue: 0, saturation: 0, brightness };
  const sector = brightness === r ? (g - b) / delta
    : brightness === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { hue: (sector * 60 + 360) % 360, saturation: delta / brightness, brightness };
}

type Color = ReturnType<typeof fromHex>;

function toHex({ hue, saturation, brightness }: Color) {
  return "#" + [5, 3, 1].map(offset => {
    const k = (offset + hue / 60) % 6;
    const channel = brightness * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1)));
    return Math.round(255 * channel).toString(16).padStart(2, "0");
  }).join("");
}

export function ColorPicker({ label, value, onChange, onPreview, disabled }: ColorPickerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const current = parseHex(value);
  const [draft, setDraft] = useState(value);
  const [color, setColor] = useState(() => fromHex(current ?? "#ffffff"));
  const hex = parseHex(draft);

  function edit(text: string, next?: Color) {
    setDraft(text);
    const parsed = parseHex(text);
    if (parsed) setColor(next ?? fromHex(parsed));
    onPreview?.(parsed);
  }

  function pick(patch: Partial<Color>) {
    const next = { ...color, ...patch };
    edit(toHex(next), next);
  }

  function point(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.max(0, Math.min(1, n));
    pick({
      saturation: clamp((event.clientX - bounds.left) / bounds.width),
      brightness: clamp(1 - (event.clientY - bounds.top) / bounds.height),
    });
  }

  function close() {
    dialog.current?.close();
    onPreview?.(undefined);
  }

  function apply() {
    if (!hex || disabled) return;
    close();
    if (hex !== current) onChange(hex);
  }

  return <>
    <Button disabled={disabled} aria-haspopup="dialog" onClick={() => {
      setDraft(current ?? value);
      setColor(fromHex(current ?? "#ffffff"));
      dialog.current?.showModal();
      input.current?.select();
    }}>
      <span className="iu-color-chip" style={{ backgroundColor: current }} />
      {label} <span className="iu-data">{current?.toUpperCase() ?? "Invalid"}</span>
    </Button>
    <dialog ref={dialog} className="iu-color-picker" aria-label={label} onCancel={event => {
      event.preventDefault();
      close();
    }}>
      <header><strong>{label}</strong><span className="iu-data">{current?.toUpperCase()}</span></header>
      <div aria-hidden="true" className="iu-color-plane" style={{ backgroundColor: `hsl(${color.hue} 100% 50%)` }}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          point(event);
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event);
        }}>
        <span style={{ left: color.saturation * 100 + "%", top: (1 - color.brightness) * 100 + "%" }} />
      </div>
      <RangeSlider label="Hue" className="iu-color-hue" min={0} max={360} unit="°"
        value={Math.round(color.hue)} onChange={hue => pick({ hue })} />
      <RangeSlider label="Saturation" min={0} max={100} unit="%" value={Math.round(color.saturation * 100)}
        onChange={percent => pick({ saturation: percent / 100 })} />
      <RangeSlider label="Brightness" min={0} max={100} unit="%" value={Math.round(color.brightness * 100)}
        onChange={percent => pick({ brightness: percent / 100 })} />
      <TextInput label="Hex color" ref={input} value={draft} spellCheck={false} autoComplete="off"
        icon={<span className="iu-color-chip" style={{ backgroundColor: hex }} />}
        error={hex ? undefined : "Use six hex digits, like #345ABC."}
        onChange={text => edit(text)} onKeyDown={event => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            apply();
          }
        }} />
      <footer>
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={!hex || disabled} onClick={apply}>Apply</Button>
      </footer>
    </dialog>
  </>;
}
