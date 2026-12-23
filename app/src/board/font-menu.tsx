import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "../components/instrument/button";
import { CommittedNumber } from "./live-controls";
import { typefaces, type Typography } from "./model";
import sans from "@fontsource/ibm-plex-sans/LICENSE?raw";
import serif from "@fontsource/ibm-plex-serif/LICENSE?raw";
import mono from "@fontsource/ibm-plex-mono/LICENSE?raw";
import caveat from "@fontsource/caveat/LICENSE?raw";
import patrickHand from "@fontsource/patrick-hand/LICENSE?raw";
import "./font-menu.css";

const sizes = [["Small", 16], ["Medium", 24], ["Large", 40], ["Extra large", 64], ["Huge", 96]] as const;

export function FontMenu({ typeface, fontSize, mixedFace, mixedSize, previewSize, onTypography }: Typography & {
  mixedFace: boolean;
  mixedSize: boolean;
  previewSize: (size?: number) => void;
  onTypography: (patch: Typography) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const preview = useRef(previewSize);
  preview.current = previewSize;

  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (root.current?.contains(event.target as Node)) return;
      // A custom size still being typed commits on blur, so leaving the menu never drops it.
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && panel.current?.contains(active)) active.blur();
      setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // Typed text that has not been committed is reverted first. The next Escape closes the menu.
      if (event.target instanceof HTMLInputElement && event.target.dataset.dirty !== undefined) return;
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
      if (panel.current?.contains(document.activeElement)) trigger.current?.focus();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape, true);
      preview.current();
    };
  }, [open]);

  function apply(patch: Typography) {
    if ((patch.typeface && (mixedFace || patch.typeface !== typeface)) ||
        (patch.fontSize && (mixedSize || patch.fontSize !== fontSize))) {
      onTypography(patch);
    }
    if (panel.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  }

  return (
    <div ref={root} className="font-control">
      <Button
        ref={trigger} variant="ghost" aria-label="Font and size" title="Font and size"
        aria-expanded={open} aria-haspopup="dialog"
        onClick={event => {
          setOpen(!open);
          if (!open && !event.detail) requestAnimationFrame(() => panel.current?.querySelector("button")?.focus());
        }}
      >
        <span data-typeface={mixedFace ? undefined : typeface}>{mixedFace ? "Mixed" : typeface}</span>
        <span className="font-value">{mixedSize ? "—" : fontSize}</span>
        <ChevronDown />
      </Button>
      {open && (
        <div className="font-options" ref={panel} role="dialog" aria-label="Font and size"
          onKeyDown={event => {
            event.stopPropagation();
            if (!(event.target instanceof HTMLButtonElement)) return;
            const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
            const index = buttons.indexOf(event.target);
            let next: number;
            switch (event.key) {
              case "ArrowDown": case "ArrowRight": next = (index + 1) % buttons.length; break;
              case "ArrowUp": case "ArrowLeft": next = (index + buttons.length - 1) % buttons.length; break;
              case "Home": next = 0; break;
              case "End": next = buttons.length - 1; break;
              default: return;
            }
            event.preventDefault();
            buttons[next]?.focus();
          }}>
          <div>
            <strong>Typeface</strong>
            {typefaces.map(face => (
              <Button variant="ghost" key={face} pressed={!mixedFace && face === typeface} onClick={() => apply({ typeface: face })}>
                <span data-typeface={face}>{face}</span>{!mixedFace && face === typeface && <Check />}
              </Button>
            ))}
          </div>
          <div>
            <strong>Size</strong>
            {sizes.map(([name, size]) => (
              <Button variant="ghost" key={size} pressed={!mixedSize && size === fontSize} onClick={() => apply({ fontSize: size })}>
                {name}<span className="font-value">{size}</span>
              </Button>
            ))}
          </div>
          <div className="font-custom">
            <span>Custom size</span>
            <CommittedNumber label="Custom size" min={8} max={256} unit="px" value={fontSize ?? 0} mixed={mixedSize || fontSize === undefined}
              onPreview={previewSize} onCommit={size => apply({ fontSize: size })} />
          </div>
          <details className="font-licenses">
            <summary>Font licenses</summary>
            <pre>{[sans, serif, mono, caveat, patrickHand].join("\n\n")}</pre>
          </details>
        </div>
      )}
    </div>
  );
}
