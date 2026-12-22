import { ColorPicker } from "../components/instrument/color-picker";
import "./custom-fill.css";

export function CustomFill({ label = "Custom fill", fill, custom, apply, preview }: {
  label?: string;
  fill?: string;
  custom: boolean;
  apply: (value: string) => void;
  preview: (value?: string) => void;
}) {
  const current = fill && /^#[a-f0-9]{6}$/i.test(fill) ? fill.toLowerCase() : "#ffffff";
  return (
    <div className="custom-fill" data-custom={custom || undefined}
      title={label + " · " + current.toUpperCase()}
      onClickCapture={event => {
        // Place the desktop dialog opposite the shape so its preview stays visible.
        const wrapper = event.currentTarget;
        if (wrapper.querySelector("dialog[open]")) return;
        const bounds = (wrapper.parentElement ?? wrapper).getBoundingClientRect();
        wrapper.dataset.side = bounds.left + bounds.width / 2 < innerWidth / 2 ? "right" : "left";
      }}
      onKeyDown={event => {
        if (event.currentTarget.querySelector("dialog[open]")) event.stopPropagation();
      }}
    >
      <ColorPicker label={label} value={current} onPreview={preview} onChange={apply} />
    </div>
  );
}
