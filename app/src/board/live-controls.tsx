import { Pipette } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboard, type PointerEvent } from "react";
import { Button } from "../components/instrument/button";
import { RangeSlider, TextInput } from "../components/instrument/fields";
import { hexToHsv, hsvToHex, parseHex, type Hsv } from "./color-math";
import { editGesture, typedNumber } from "./edit-gesture";
import "./live-controls.css";

// Controls that apply as you use them. A drag or typed value previews live and writes one history
// entry on release, Enter or blur. Escape discards an active gesture or invalid text first.

function latest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** While `active()` is true, Escape is ours: it must not also close the popover around the control. */
function useEscape(active: (target: EventTarget | null) => boolean, cancel: () => void) {
  const state = latest({ active, cancel });
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !state.current.active(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      state.current.cancel();
    }
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [state]);
}

/**
 * Handlers that end a gesture: pointer release, a key lifted after stepping, or focus leaving.
 * Keys lifted while the pointer is held, and the Escape that just cancelled, end nothing.
 */
function useRelease(end: () => void) {
  const held = useRef(false);
  const finish = () => { held.current = false; end(); };
  return [{
    onPointerDown: () => { held.current = true; },
    onPointerUp: finish,
    onPointerCancel: finish,
    onBlur: finish,
    onKeyUp: (event: ReactKeyboard) => { if (!held.current && event.key !== "Escape") end(); },
  }, held] as const;
}

export function LiveRange({ label, value, mixed, min, max, unit, onPreview, onCommit }: {
  label: string;
  value: number;
  mixed?: boolean;
  min: number;
  max: number;
  unit: string;
  onPreview: (value?: number) => void;
  onCommit: (value: number) => void;
}) {
  const [live, setLive] = useState<number>();
  const sink = latest({ onPreview, onCommit });
  const gesture = useMemo(() => editGesture<number>({
    preview: next => { setLive(next); sink.current.onPreview(next); },
    commit: next => sink.current.onCommit(next),
  }), [sink]);
  const [release, held] = useRelease(() => { gesture.commit(); });
  useEscape(() => gesture.active, () => gesture.cancel(held.current));
  const shown = live ?? value;
  return <div className="live-range" {...release}>
    <RangeSlider label={label} layout="inline" min={min} max={max} value={shown}
      format={number => mixed && live === undefined ? "Mixed" : `${number} ${unit}`}
      onChange={number => gesture.update(number)} />
  </div>;
}

/** A typed number that commits on Enter or blur. Invalid text is put back without a write. */
export function CommittedNumber({ label, value, mixed, min, max, unit, integer = true, className, onPreview, onCommit }: {
  label: string;
  value: number;
  mixed?: boolean;
  min: number;
  max: number;
  unit: string;
  integer?: boolean;
  className?: string;
  onPreview?: (value?: number) => void;
  onCommit: (value: number) => void;
}) {
  const shown = mixed ? "" : String(value);
  const [draft, setDraft] = useState(shown);
  const [rejected, setRejected] = useState(false);
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setDraft(shown);
  }, [shown]);

  function finish(text: string) {
    if (!typing.current) return;
    typing.current = false;
    onPreview?.();
    if (text === shown) { setRejected(false); return; }
    const number = typedNumber(text, min, max, integer);
    if (number === undefined) { setDraft(shown); setRejected(true); return; }
    setRejected(false);
    setDraft(String(number));
    if (number !== value || mixed) onCommit(number);
  }

  return <label className={["committed-number", className].filter(Boolean).join(" ")} data-rejected={rejected || undefined}>
    <input type="number" aria-label={label} title={rejected ? `Enter ${min} to ${max}` : label} min={min} max={max}
      step={integer ? 1 : "any"} value={draft} placeholder={mixed ? "Mixed" : undefined} aria-invalid={rejected || undefined}
      data-dirty={draft !== shown || rejected ? "" : undefined}
      onPointerDown={event => event.stopPropagation()}
      onFocus={event => event.target.select()}
      onChange={event => {
        typing.current = true;
        setRejected(false);
        setDraft(event.target.value);
        // Stepper clicks and arrow keys are complete edits. Typed digits wait for Enter or blur.
        if (!(event.nativeEvent instanceof InputEvent)) finish(event.target.value);
        else onPreview?.(typedNumber(event.target.value, min, max, integer));
      }}
      onBlur={event => finish(event.target.value)}
      onKeyDown={event => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          finish(event.currentTarget.value);
        } else if (event.key === "Escape" && (draft !== shown || rejected)) {
          event.preventDefault();
          event.stopPropagation();
          typing.current = false;
          onPreview?.();
          setRejected(false);
          setDraft(shown);
        }
      }} />
    <span>{unit}</span>
  </label>;
}

declare global {
  interface Window {
    EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
  }
}

/** Visual and exact color entry that lives inside its panel. There is no Apply: see the file note. */
export function InlineColorPicker({ label, value, onPreview, onCommit }: {
  label: string;
  /** The committed color. Undefined while a mixed selection disagrees. */
  value?: string;
  onPreview: (hex?: string) => void;
  onCommit: (hex: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const committed = parseHex(value ?? "");
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(committed ?? "#ffffff"));
  const [draft, setDraft] = useState(committed ?? "");
  const [live, setLive] = useState(false);
  const sink = latest({ onPreview, onCommit });
  const gesture = useMemo(() => editGesture<string>({
    preview: hex => { setLive(hex !== undefined); sink.current.onPreview(hex); },
    commit: hex => sink.current.onCommit(hex),
  }), [sink]);

  // Follow the board when it changes underneath, such as Undo, but never mid-gesture or mid-typing.
  useEffect(() => {
    if (gesture.active || root.current?.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) return;
    setDraft(committed ?? "");
    if (committed) setHsv(hexToHsv(committed));
  }, [committed, gesture]);

  const hex = parseHex(draft);
  const dirty = draft !== (committed ?? "");

  const [release, held] = useRelease(end);
  function reset() {
    gesture.cancel(held.current);
    setDraft(committed ?? "");
    setHsv(hexToHsv(committed ?? "#ffffff"));
  }
  useEscape(target => gesture.active || dirty && root.current?.contains(target as Node) === true, reset);

  function pick(next: Partial<Hsv>) {
    const color = { ...hsv, ...next };
    setHsv(color);
    const text = hsvToHex(color);
    setDraft(text);
    gesture.update(text);
  }
  function end() {
    // Typed text that was never valid is dropped on blur. A valid pick is already in the preview.
    if (!gesture.commit() && !parseHex(draft)) { setDraft(committed ?? ""); }
  }
  function point(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.max(0, Math.min(1, n));
    pick({
      saturation: clamp((event.clientX - bounds.left) / bounds.width),
      brightness: clamp(1 - (event.clientY - bounds.top) / bounds.height),
    });
  }
  function nudge(event: ReactKeyboard<HTMLDivElement>) {
    const step = event.shiftKey ? 0.1 : 0.02;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
    if (!by) return;
    event.preventDefault();
    pick({
      saturation: Math.max(0, Math.min(1, hsv.saturation + by[0])),
      brightness: Math.max(0, Math.min(1, hsv.brightness + by[1])),
    });
  }

  return <div ref={root} className="inline-color" aria-label={label} role="group" data-live={live || undefined}>
    <div {...release}>
      <div className="inline-color-plane" role="slider" tabIndex={0} aria-label={`${label}: saturation and brightness`}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.saturation * 100)}
        aria-valuetext={`Saturation ${Math.round(hsv.saturation * 100)}%, brightness ${Math.round(hsv.brightness * 100)}%`}
        style={{ backgroundColor: `hsl(${hsv.hue} 100% 50%)` }}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          point(event);
        }}
        onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event); }}
        onKeyDown={nudge}>
        <span style={{ left: hsv.saturation * 100 + "%", top: (1 - hsv.brightness) * 100 + "%" }} />
      </div>
      <RangeSlider label="Hue" hideLabel className="inline-color-hue" min={0} max={360} unit="°" showValue={false}
        value={Math.round(hsv.hue)} onChange={hue => pick({ hue })} />
    </div>
    <div className="inline-color-entry">
      <TextInput label="Hex color" hideLabel value={draft} spellCheck={false} autoComplete="off" maxLength={7}
        icon={<span className="iu-color-chip" style={{ backgroundColor: hex }} />}
        error={draft && !hex ? "Use 3 or 6 hex digits · Esc reverts" : undefined}
        onChange={text => {
          setDraft(text);
          const parsed = parseHex(text);
          if (!parsed) { gesture.cancel(false); return; }
          setHsv(hexToHsv(parsed));
          gesture.update(parsed);
        }}
        onBlur={end}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (hex) { gesture.commit(); setDraft(hex); } else reset();
        }} />
      {window.EyeDropper && <Button variant="ghost" iconOnly icon={<Pipette />} aria-label="Pick a color from the screen"
        title="Pick from screen" onClick={() => {
          new window.EyeDropper!().open().then(({ sRGBHex }) => {
            const picked = parseHex(sRGBHex);
            if (!picked) return;
            setDraft(picked);
            setHsv(hexToHsv(picked));
            gesture.update(picked);
            gesture.commit();
          }, () => { /* Dismissed with Escape: nothing to apply. */ });
        }} />}
    </div>
    <p className="inline-color-hint">Drag previews · release applies</p>
  </div>;
}
