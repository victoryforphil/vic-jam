import { Button } from "../components/instrument/button";
import { XIcon } from "../components/instrument/icons";
import { layerCommands } from "./layers";

const mod = /Mac/.test(navigator.platform) ? "⌘" : "Ctrl";

function group(title: string, rows: readonly (readonly string[])[]) {
  return (
    <section>
      <h3>{title}</h3>
      <dl>
        {rows.map(([label, ...keys]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{keys.map(key => <kbd key={key}>{key}</kbd>)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ShortcutHelp({ tools, close }: {
  tools: readonly (readonly [string, string])[];
  close: (restore: boolean) => void;
}) {
  return (
    <aside className="surface help" id="shortcuts" role="dialog" aria-labelledby="shortcuts-title"
      onBlur={event => {
        const next = event.relatedTarget;
        if (next instanceof Element && !event.currentTarget.contains(next)) close(false);
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.altKey) return;
        if (event.key === "Escape" || event.key === "?") {
          event.preventDefault();
          if (!event.repeat) close(true);
        }
      }}>
      <header>
        <strong id="shortcuts-title">Keyboard shortcuts</strong>
        <Button variant="ghost" autoFocus aria-label="Close shortcuts" onClick={() => close(true)}><XIcon /></Button>
      </header>
      <div className="shortcut-groups">
        <div>
          {group("Tools", tools)}
          {group("View", [
            ["Pan temporarily", "Space", "Drag"], ["Fit board", "Shift", "1"], ["Fit selection", "Shift", "2"],
          ])}
        </div>
        <div>
          {group("Edit", [
            ["Open Create menu", "Tap Space"],
            ["Place shape / edit", "Enter"], ["Connect right", mod, "Enter"], ["New line", "Shift", "Enter"],
            ["Section notes, or open a floating note", "N"], ["Reset connector route", "Shift", "R"], ["Tools of any selected item", "Alt", "F10"], ["Back from tools to the item", "Esc"], ["Format label", mod, "B / I / U"], ["Cancel", "Esc"], ["Delete", "Del"],
            ["Copy canvas selection", mod, "C"], ["Paste objects, images or links", mod, "V"], ["Frame image", "F"],
            ["Undo", mod, "Z"], ["Redo", mod, "Shift", "Z"],
          ])}
          {group("Selection", [
            ["Select all", mod, "A"], ["Toggle item", "Shift", "Click"], ["Add with marquee", "Shift", "Drag"],
            ["Drag without snapping", mod, "Drag"],
            ["Group", mod, "G"], ["Ungroup", mod, "Shift", "G"],
            ["Nudge / nudge 10", "Arrows", "Shift + Arrows"],
            ...layerCommands.map(({ label, key, step }) => step ? [label, mod, key] : [label, key]),
          ])}
          {group("While editing text", [
            ["Inline code", mod, "E"], ["Link selection", mod, "K"],
            ["Strikethrough", mod, "Shift", "X"], ["Check task", mod, "Alt", "Enter"], ["Formatting toolbar", "Alt", "F10"],
          ])}
          {group("While editing notes", [
            ["Back to canvas", "Esc"], ["Heading 1–3", mod, "Alt", "1–3"],
            ["Lists", mod, "Shift", "8 / 7 / 9"], ["Open link, check task", mod, "Enter"],
          ])}
          {group("While editing code", [
            ["Edit selected panel", "Enter"], ["Close find, then leave", "Esc"], ["Indent / outdent", "Tab", "Shift Tab"],
            ["Let Tab move focus", ...mod === "⌘" ? ["Shift", "Alt", "M"] : ["Ctrl", "M"]], ["Find and replace", mod, "F"],
          ])}
          {group("While in a Sheet or Table", [
            ["Move between cells", "Arrows"], ["Edit cell, save and move down", "Enter"], ["Next / previous cell", "Tab", "Shift Tab"],
            ["Leave the cells", "Esc"], ["New line in a cell", "Alt", "Enter"], ["Clear cells", "Del"],
            ["Insert row or column", "Alt", "Shift", "Arrows"], ["Delete row / column", "Alt", "Shift", "⌫ / " + mod + " ⌫"],
            ["Paste spreadsheet cells", mod, "V"], ["Select row / column", "Shift Space", "Ctrl Space"],
          ])}
          {group("Board", [
            ["Comment on a cloud board", "C"], ["Place it on the selected item", "C", "Enter"],
            ["Command palette", "K"], ["Command palette, too", mod, "K"], ["Command palette from Create", "Tap Space twice"],
            ["Actions", "Shift", "F10"], ["Open JSON", mod, "O"], ["Save JSON", mod, "S"], ["Shortcuts", "?"],
          ])}
        </div>
      </div>
    </aside>
  );
}
