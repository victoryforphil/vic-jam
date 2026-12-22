import { useRef } from "react";

export function LabelEditor({
  value,
  onFinish,
}: {
  value: string;
  onFinish: (text: string, extend?: boolean) => void;
}) {
  const done = useRef(false);
  function finish(text: string, extend = false) {
    if (done.current) return;
    done.current = true;
    onFinish(text, extend);
  }
  return (
    <textarea
      aria-label="Edit label"
      autoFocus
      defaultValue={value}
      placeholder="Add text"
      onFocus={(e) => e.target.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          finish(value);
        }
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          finish(e.currentTarget.value, e.ctrlKey || e.metaKey);
        }
      }}
    />
  );
}
