import { useRef } from "react";

type Finish = "blur" | "commit" | "cancel" | "extend";

export function LabelEditor({
  value,
  onFinish,
}: {
  value: string;
  onFinish: (text: string, reason: Finish) => void;
}) {
  const done = useRef(false);
  const composing = useRef(false);
  function finish(text: string, reason: Finish) {
    if (done.current) return;
    done.current = true;
    onFinish(text, reason);
  }
  return (
    <textarea
      aria-label="Edit label"
      autoFocus
      defaultValue={value}
      placeholder="Add text"
      onFocus={(e) => e.target.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget.value, "blur")}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; }}
      onKeyDown={(e) => {
        // WebKit can clear isComposing before the confirming keydown.
        if (composing.current || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
          e.stopPropagation();
          return;
        }
        if (e.key !== "Escape" && (e.key !== "Enter" || e.shiftKey)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (e.key === "Escape") finish(value, "cancel");
        else finish(e.currentTarget.value, e.ctrlKey || e.metaKey ? "extend" : "commit");
      }}
    />
  );
}
