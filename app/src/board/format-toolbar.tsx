import { Bold, Italic, Underline, Strikethrough, CaseUpper } from "lucide-react";
import { Button } from "../components/instrument/button";
import { Toolbar } from "../components/instrument/toolbar";
import { labelMarks, type LabelMark } from "./model";

const icons = { Bold, Italic, Underline, Strikethrough, Uppercase: CaseUpper };

export function markShortcut(event: KeyboardEvent): LabelMark | undefined {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
  switch (event.key.toLowerCase()) {
    case "b":
      return "Bold";
    case "i":
      return "Italic";
    case "u":
      return "Underline";
  }
}

export function FormatToolbar({
  marks = [],
  onToggle,
}: {
  marks?: LabelMark[];
  onToggle: (mark: LabelMark) => void;
}) {
  return (
    <Toolbar
      label="Label formatting"
      className="surface formatting"
      onPointerDown={(event) => event.preventDefault()}
    >
      {labelMarks.map((name) => {
        const Icon = icons[name];
        return (
          <Button
            key={name}
            variant="ghost"
            iconOnly
            icon={<Icon />}
            title={name}
            aria-label={name}
            pressed={marks.includes(name)}
            onClick={() => onToggle(name)}
          />
        );
      })}
    </Toolbar>
  );
}
