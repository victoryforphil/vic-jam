import "./text-blocks.css";
import type { Label, LabelRun } from "./model";
import { runAttributes, runFontSize } from "./runs";
import { lineAttributes, lineKinds, listNumbers, splitLines, type TextBlock } from "./text-blocks";

export function RichLabel({ runs }: { runs: LabelRun[] }) {
  return <span className="rich-label">{runs.map((run, index) => {
    const props = { ...runAttributes(run), style: { fontSize: run.fontSize && runFontSize(run.fontSize) } };
    if (!run.href) return <span key={index} {...props}>{run.text}</span>;
    return <a key={index} {...props} href={run.href} target="_blank" rel="noopener noreferrer"
      title={`Ctrl/⌘ + click to open ${run.href}`} draggable={false}
      onPointerDown={event => { if (event.ctrlKey || event.metaKey) event.stopPropagation(); }}
      onClick={event => {
        if (event.detail && !event.ctrlKey && !event.metaKey) event.preventDefault();
      }}
      onKeyDown={event => event.stopPropagation()}>{run.text}</a>;
  })}</span>;
}

/** The checkbox of a task line. Without `onToggle` it only shows the state. */
function TaskBox({ checked, name, onToggle }: { checked: boolean; name: string; onToggle?: (pointer: boolean) => void }) {
  return <button type="button" role="checkbox" className="task-box" aria-checked={checked} aria-label={name || "Task"}
    disabled={!onToggle}
    // A plain press checks the box. Modified presses still select or pan like a press on the text.
    onPointerDown={event => { if (!event.button && !event.shiftKey && !event.ctrlKey && !event.metaKey) event.stopPropagation(); }}
    onDoubleClick={event => event.stopPropagation()}
    onKeyDown={event => { if (event.key === " " || event.key === "Enter") event.stopPropagation(); }}
    onKeyUp={event => { if (event.key === " ") event.stopPropagation(); }}
    onClick={event => { event.stopPropagation(); onToggle?.(event.detail > 0); }} />;
}

/** A standalone text box with headings, lists or quotes. Plain boxes render as they always have. */
export function BlockLabel({ label, runs, blocks, onToggle }: Label & {
  blocks: TextBlock[];
  onToggle?: (line: number, pointer: boolean) => void;
}) {
  const kinds = lineKinds(label, blocks), numbers = listNumbers(kinds);
  // A uniform label takes its face and size from the caption, which a heading then scales.
  return <>{splitLines(runs ?? [{ text: label }]).map((line, index) =>
    <div key={index} {...lineAttributes(kinds[index], numbers[index])}>
      {kinds[index]?.type === "task" && <TaskBox checked={!!kinds[index].checked} name={line.map(run => run.text).join("")}
        onToggle={onToggle && (pointer => onToggle(index, pointer))} />}
      {line.length ? <RichLabel runs={line} /> : <br />}
    </div>)}</>;
}
