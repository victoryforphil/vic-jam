import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../components/instrument/button";
import type { NotesEditorProps } from "./notes-editor";

const normalized = (source: string) => source.replace(/\r\n?/g, "\n");

// Textareas normalize newlines. Splice the edit into the original Markdown so untouched lines keep theirs.
function editMarkdown(source: string, next: string) {
  const before = normalized(source);
  let start = 0, end = before.length, nextEnd = next.length;
  while (start < end && before[start] === next[start]) start++;
  while (end > start && nextEnd > start && before[end - 1] === next[nextEnd - 1]) {
    end--;
    nextEnd--;
  }
  const offset = (at: number) => {
    for (const match of source.matchAll(/\r\n/g)) {
      if (match.index >= at) break;
      at++;
    }
    return at;
  };
  const newline = source.match(/\r\n?|\n/)?.[0] ?? "\n";
  return source.slice(0, offset(start)) + next.slice(start, nextEnd).replace(/\n/g, newline) + source.slice(offset(end));
}

type Props = Pick<NotesEditorProps, "id" | "label" | "source" | "readOnly" | "takeFocus" | "onChange" | "onBlur" | "onSave"> & {
  saved: boolean;
};

export function NotesSourceFallback({ id, label, source, readOnly, takeFocus, onChange, onBlur, onSave, saved }: Props) {
  const [draft, setDraft] = useState({ source, text: source });
  const text = draft.source === source ? draft.text : source;
  if (draft.source !== source) setDraft({ source, text: source });
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!takeFocus.current) return;
    takeFocus.current = false;
    field.current?.focus();
  });
  const canRetry = readOnly || (saved && text === source);
  return <>
    <div className="notes-recovery">
      <p role="status">The full editor didn’t load. {readOnly ? "You can read the Markdown below." : "You can keep editing in Markdown."}
        {!canRetry && " Reload is available after your changes save."}</p>
      <Button disabled={!canRetry} onClick={() => window.location.reload()}>Reload to retry</Button>
    </div>
    <textarea ref={field} className="notes-doc notes-fallback" aria-label={`Markdown for ${label}`} readOnly={readOnly}
      value={normalized(text)} onChange={event => {
        const next = editMarkdown(text, event.currentTarget.value);
        setDraft({ source, text: next });
        onChange(id, next);
      }} onBlur={onBlur} onKeyDown={event => {
        if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        if (!readOnly) onSave();
      }} />
  </>;
}
