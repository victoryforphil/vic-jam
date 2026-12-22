import type { LabelRun } from "./model";
import { runAttributes } from "./runs";

export function RichLabel({ runs }: { runs: LabelRun[] }) {
  return <span className="rich-label">{runs.map((run, index) => {
    const props = { ...runAttributes(run), style: { fontSize: run.fontSize } };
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
