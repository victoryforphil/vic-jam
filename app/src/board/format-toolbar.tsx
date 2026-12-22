import { Bold, Italic, Underline, Strikethrough, CaseUpper } from "lucide-react";
import { Button } from "../components/instrument/button";
import { Toolbar } from "../components/instrument/toolbar";
import { FontMenu } from "./font-menu";
import { labelMarks, type LabelMark, type Typography } from "./model";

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
  ...fonts
}: {
  marks?: LabelMark[];
  onTypography: (patch: Typography) => void;
  onToggle: (mark: LabelMark) => void;
} & Typography) {
  return (
    <Toolbar
      label="Label formatting"
      className="surface formatting"
      onPointerDown={(event) => event.preventDefault()}
    >
      <FontMenu {...fonts} />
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
