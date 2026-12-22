import { useRef, useState, type PointerEvent } from "react";
import { Check } from "lucide-react";
import { Button } from "../components/instrument/button";
import { readableInk } from "./theme";
import { fromHex, toHex, type HSV } from "./color";
import "./custom-fill.css";

function parseHex(text: string) {
  return /^#?[a-f0-9]{6}$/i.test(text.trim()) ? "#" + text.trim().slice(-6).toLowerCase() : null;
}

function clamp(value: number) {
  return Math.max(0, Math.min(1, value));
}

export function CustomFill({ fill, custom, apply, preview }: {
  fill?: string;
  custom: boolean;
  apply: (value: string) => void;
  preview: (value?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const current = fill && /^#[a-f0-9]{6}$/i.test(fill) ? fill.toLowerCase() : "#ffffff";
  const [draft, setDraft] = useState(current);
  const [color, setColor] = useState(() => fromHex(current));
  function enter(text: string) {
    setDraft(text);
    const parsed = parseHex(text);
    if (parsed) setColor(fromHex(parsed));
    preview(parsed ?? undefined);
  }

  function pick(patch: Partial<HSV>) {
    const next = { ...color, ...patch };
    setColor(next);
    setDraft(toHex(next));
    preview(toHex(next));
  }

  function close() {
    preview();
    dialog.current?.close();
  }

  function point(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    pick({
      saturation: clamp((event.clientX - bounds.left) / bounds.width),
      value: clamp(1 - (event.clientY - bounds.top) / bounds.height),
    });
  }

  const hex = parseHex(draft);
  return (
    <>
      <Button
        variant="ghost"
        aria-label="Custom fill"
        aria-haspopup="dialog"
        title={"Custom fill · " + current.toUpperCase()}
        className="custom-fill"
        style={custom ? { background: current, color: readableInk(current) } : undefined}
        onClick={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (dialog.current) {
            dialog.current.dataset.side = bounds.left < innerWidth / 2 ? "right" : "left";
          }
          enter(current);
          dialog.current?.showModal();
          input.current?.select();
        }}
      >
        {custom && <Check size={12} />}
      </Button>
      <dialog
        className="fill-dialog"
        ref={dialog}
        onCancel={() => preview()}
        aria-label="Custom fill"
        onKeyDown={event => event.stopPropagation()}
      >
        <form onSubmit={event => {
          event.preventDefault();
          if (!hex) return;
          if (hex !== current) apply(hex);
          close();
        }}>
          <strong>Custom fill</strong>
          <div
            className="fill-field"
            style={{ backgroundColor: "hsl(" + color.hue + " 100% 50%)" }}
            role="slider"
            aria-label="Saturation and brightness"
            aria-valuenow={Math.round(color.saturation * 100)}
            aria-valuetext={Math.round(color.saturation * 100) + "% saturation, " + Math.round(color.value * 100) + "% brightness"}
            title="Left and right adjust saturation. Up and down adjust brightness."
            tabIndex={0}
            onPointerDown={event => {
              event.currentTarget.setPointerCapture(event.pointerId);
              point(event);
            }}
            onPointerMove={event => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event);
            }}
            onKeyDown={event => {
              const step = event.shiftKey ? 0.1 : 0.01;
              switch (event.key) {
                case "ArrowLeft": pick({ saturation: clamp(color.saturation - step) }); break;
                case "ArrowRight": pick({ saturation: clamp(color.saturation + step) }); break;
                case "ArrowUp": pick({ value: clamp(color.value + step) }); break;
                case "ArrowDown": pick({ value: clamp(color.value - step) }); break;
                default: return;
              }
              event.preventDefault();
            }}
          >
            <span style={{ left: color.saturation * 100 + "%", top: (1 - color.value) * 100 + "%" }} />
          </div>
          <input
            className="fill-hue"
            type="range"
            aria-label="Hue"
            max={360}
            value={Math.round(color.hue)}
            onChange={event => pick({ hue: event.target.valueAsNumber })}
          />
          <div className="fill-inputs">
            <input
              type="color"
              aria-label="Choose color"
              value={hex ?? current}
              onChange={event => enter(event.target.value)}
            />
            <input
              ref={input}
              aria-label="Hex color"
              aria-invalid={!hex}
              aria-describedby="fill-hint"
              value={draft}
              spellCheck={false}
              onChange={event => enter(event.target.value)}
            />
          </div>
          <div id="fill-hint" role="status">
            {hex ? "Current fill " + current.toUpperCase() : "Use six hex digits, like #345ABC"}
          </div>
          <footer>
            <Button variant="ghost" onClick={close}>Cancel</Button>
            <Button variant="primary" type="submit" disabled={!hex}>Apply</Button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
