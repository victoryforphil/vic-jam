import { ClearPopover } from "./clear-popover";
import { InlineColorPicker } from "./live-controls";
import "./custom-fill.css";

// The multicolor swatch beside the presets. The picker applies as you use it: a drag or typed hex
// previews on the shape, and releasing or pressing Enter writes one undo step. There is no Apply.
export function CustomFill({ label = "Custom fill", fill, custom, apply, preview }: {
  label?: string;
  fill?: string;
  custom: boolean;
  apply: (value: string) => void;
  preview: (value?: string) => void;
}) {
  const current = fill && /^#[a-f0-9]{6}$/i.test(fill) ? fill.toLowerCase() : "#ffffff";
  return (
    <div className="custom-fill" data-custom={custom || undefined} title={label + " · " + current.toUpperCase()}>
      <ClearPopover label={label} onClose={() => preview(undefined)}
        icon={<span className="iu-color-chip" style={{ backgroundColor: current }} />}>
        <InlineColorPicker label={label} value={current} onPreview={preview} onCommit={apply} />
      </ClearPopover>
    </div>
  );
}
