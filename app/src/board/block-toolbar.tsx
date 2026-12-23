import { Heading1, Heading2, Heading3, IndentDecrease, IndentIncrease, List, ListOrdered, ListTodo, Quote } from "lucide-react";
import { Button } from "../components/instrument/button";
import { Toolbar } from "../components/instrument/toolbar";
import "./text-blocks.css";
import { isList, type BlockType, type LineKind } from "./text-blocks";

export type BlockChange = { type: BlockType; level?: number } | "indent" | "outdent";

const controls = [
  { name: "Heading 1", icon: Heading1, change: { type: "heading", level: 1 }, keys: "Control+Alt+1 Meta+Alt+1", hint: "Ctrl/⌘+Alt+1", markdown: "#" },
  { name: "Heading 2", icon: Heading2, change: { type: "heading", level: 2 }, keys: "Control+Alt+2 Meta+Alt+2", hint: "Ctrl/⌘+Alt+2", markdown: "##" },
  { name: "Heading 3", icon: Heading3, change: { type: "heading", level: 3 }, keys: "Control+Alt+3 Meta+Alt+3", hint: "Ctrl/⌘+Alt+3", markdown: "###" },
  { name: "Bulleted list", icon: List, change: { type: "bullet" }, keys: "Control+Shift+8 Meta+Shift+8", hint: "Ctrl/⌘+Shift+8", markdown: "-" },
  { name: "Numbered list", icon: ListOrdered, change: { type: "number" }, keys: "Control+Shift+7 Meta+Shift+7", hint: "Ctrl/⌘+Shift+7", markdown: "1." },
  { name: "Task list", icon: ListTodo, change: { type: "task" }, keys: undefined, hint: undefined, markdown: "- [ ]" },
  { name: "Quote", icon: Quote, change: { type: "quote" }, keys: "Control+Shift+9 Meta+Shift+9", hint: "Ctrl/⌘+Shift+9", markdown: ">" },
] as const;

export function blockShortcut(event: KeyboardEvent): BlockChange | undefined {
  if (!(event.metaKey || event.ctrlKey)) return;
  if (event.altKey && !event.shiftKey) {
    const level = ["Digit1", "Digit2", "Digit3"].indexOf(event.code) + 1;
    return level ? { type: "heading", level } : undefined;
  }
  if (!event.shiftKey || event.altKey) return;
  return { Digit7: { type: "number" }, Digit8: { type: "bullet" }, Digit9: { type: "quote" } }[event.code] as BlockChange | undefined;
}

function active(kind: LineKind | null | undefined, change: BlockChange) {
  if (kind === null || typeof change === "string") return false;
  return kind?.type === change.type && (change.type !== "heading" || kind.level === change.level);
}

// Structure for the lines of a text box. The same structures are available by typing Markdown shortcuts.
export function BlockToolbar({ kind, onBlock }: { kind: LineKind | null | undefined; onBlock: (change: BlockChange) => void }) {
  const list = !!kind && isList(kind);
  return (
    <Toolbar label="Text structure" className="surface formatting structure"
      onPointerDown={event => event.preventDefault()}>
      {controls.map(({ name, icon: Icon, change, keys, hint, markdown }) => (
        <Button key={name} variant="ghost" iconOnly icon={<Icon />} aria-label={name} aria-keyshortcuts={keys}
          title={[name, `type “${markdown} ”`, hint].filter(Boolean).join(" · ")} aria-pressed={active(kind, change)} onClick={() => onBlock(change)} />
      ))}
      <Button variant="ghost" iconOnly icon={<IndentDecrease />} aria-label="Outdent list item" title="Outdent list item (Shift+Tab)"
        disabled={!list || !kind!.level} onClick={() => onBlock("outdent")} />
      <Button variant="ghost" iconOnly icon={<IndentIncrease />} aria-label="Indent list item" title="Indent list item (Tab)"
        disabled={!list || kind!.level! >= 3} onClick={() => onBlock("indent")} />
    </Toolbar>
  );
}
