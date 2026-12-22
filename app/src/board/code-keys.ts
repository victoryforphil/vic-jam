import { indentLess, indentMore, simplifySelection } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { closeSearchPanel } from "@codemirror/search";
import { countColumn, EditorSelection, type StateCommand } from "@codemirror/state";
import type { Command } from "@codemirror/view";

/** A caret gets spaces up to the next stop, where it stands. A selection indents its lines. */
export const tab: StateCommand = target => {
  const { state, dispatch } = target;
  if (state.readOnly) return false; // Viewers keep ordinary focus movement.
  if (state.selection.ranges.some(range => !range.empty)) return indentMore(target);
  const unit = state.facet(indentUnit);
  dispatch(state.update(state.changeByRange(range => {
    const line = state.doc.lineAt(range.from);
    const column = countColumn(line.text, state.tabSize, range.from - line.from);
    const insert = unit === "\t" ? "\t" : " ".repeat(unit.length - column % unit.length);
    return { changes: { from: range.from, insert }, range: EditorSelection.cursor(range.from + insert.length) };
  }), { scrollIntoView: true, userEvent: "input" }));
  return true;
};

export const shiftTab: StateCommand = indentLess;

/** Escape closes find, then extra carets, then leaves the editor. */
export const escape = (leave: () => void): Command => view => {
  if (closeSearchPanel(view)) return true;
  if (view.state.selection.ranges.length > 1) return simplifySelection(view);
  leave();
  return true;
};
