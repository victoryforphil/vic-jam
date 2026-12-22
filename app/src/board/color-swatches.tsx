import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "../components/instrument/button";
import { colorHistoryKey, orderedSwatches, promoteColor, readRecentColors } from "./color-history";
import { readableInk } from "./theme";

export const fillColors = ["#ffffff", "#ffefac", "#fdd2c0", "#ffcfdf", "#e0d6ff", "#c9e5ff", "#bdeedd"];

export function useRecentColors() {
  const [recent, setRecent] = useState(readRecentColors);
  function remember(color: string) {
    const next = promoteColor(recent, color);
    setRecent(next);
    try {
      localStorage.setItem(colorHistoryKey, JSON.stringify(next));
    } catch {
      // History still works in this editor when browser storage is disabled.
    }
  }
  return { recent, remember };
}

export function ColorSwatches({ recent, base, value, label, apply }: {
  recent: readonly string[];
  base: readonly string[];
  value?: string;
  label: string;
  apply: (color: string) => void;
}) {
  return orderedSwatches(recent, base).map(color => {
    const selected = value?.toLowerCase() === color;
    return <Button variant="ghost" key={color} className="color-swatch" aria-label={`${label} ${color}`}
      title={color.toUpperCase()} aria-pressed={selected} style={{ background: color, color: readableInk(color) }}
      onClick={event => {
        const button = event.currentTarget;
        const focused = document.activeElement === button;
        apply(color);
        // Moving a keyed swatch to the front can drop browser focus.
        if (focused) requestAnimationFrame(() => {
          if (button.isConnected && document.activeElement === document.body) button.focus({ preventScroll: true });
        });
      }}>
      {selected && <Check size={12} />}
    </Button>;
  });
}
