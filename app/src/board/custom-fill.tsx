import { useRef, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "../components/instrument/button";
import { readableInk } from "./theme";
import "./custom-fill.css";

export function CustomFill({ fill, custom, apply }: {
  fill?: string;
  custom: boolean;
  apply: (value: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const current = fill && /^#[a-f0-9]{6}$/i.test(fill) ? fill.toLowerCase() : "#ffffff";
  const [draft, setDraft] = useState(current);
  const hex = /^#?[a-f0-9]{6}$/i.test(draft.trim())
    ? "#" + draft.trim().slice(-6).toLowerCase()
    : null;

  return (
    <>
      <Button
        variant="ghost"
        aria-label="Custom fill"
        aria-haspopup="dialog"
        title={"Custom fill · " + current.toUpperCase()}
        className="custom-fill"
        style={custom ? { background: current, color: readableInk(current) } : undefined}
        onClick={() => {
          setDraft(current);
          dialog.current?.showModal();
          input.current?.select();
        }}
      >
        {custom && <Check size={12} />}
      </Button>
      <dialog
        className="fill-dialog"
        ref={dialog}
        aria-label="Custom fill"
        onKeyDown={event => event.stopPropagation()}
      >
        <form onSubmit={event => {
          event.preventDefault();
          if (!hex) return;
          if (hex !== current) apply(hex);
          dialog.current?.close();
        }}>
          <strong>Custom fill</strong>
          <div className="fill-inputs">
            <input
              type="color"
              aria-label="Choose color"
              value={hex ?? current}
              onChange={event => setDraft(event.target.value)}
            />
            <input
              ref={input}
              aria-label="Hex color"
              aria-invalid={!hex}
              aria-describedby="fill-hint"
              value={draft}
              spellCheck={false}
              onChange={event => setDraft(event.target.value)}
            />
          </div>
          <div id="fill-hint" role="status">
            {hex ? "Current fill " + current.toUpperCase() : "Use six hex digits, like #345ABC"}
          </div>
          <footer>
            <Button variant="ghost" onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button variant="primary" type="submit" disabled={!hex}>Apply</Button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
