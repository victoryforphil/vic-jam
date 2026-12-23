import { Check, ChevronsDownUp, ChevronsUpDown, CodeXml, Copy, PanelTopClose } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { Button } from "../components/instrument/button";
import { codeLanguages, languageNames, type CodeLanguage } from "./code";
import type { CodeEditorProps } from "./code-editor";
import type { BoardNode } from "./model";
import { ShowControls } from "./panel-float";
import "./code-panel.css";

// The editor and its grammars load with the first code panel.
let Loaded: ComponentType<CodeEditorProps> | undefined;
let loading: Promise<void> | undefined;
export const loadCodeEditor = () => loading ??= import("./code-editor")
  .then(module => { Loaded = module.default; })
  .catch(error => { loading = undefined; throw error; });

type Props = Omit<CodeEditorProps, "name" | "language" | "onLeave"> & {
  node: BoardNode;
  selected: boolean;
  /** Ends editing. `focus` returns the keyboard to the canvas. */
  onLeave: (focus: boolean) => void;
  /** Focus left the panel, so save what is still waiting. */
  onBlur: () => void;
  onLanguage: (language: CodeLanguage) => void;
  onError: (message: string) => void;
  /** Hide or show the title bar and its controls. */
  onClean: () => void;
  /** Fold to the title bar, or restore. */
  onCollapse: () => void;
};

export function CodePanel({ node, selected, onLeave, onBlur, onLanguage, onError, onClean, onCollapse, ...editor }: Props) {
  const { source, readOnly, active } = editor;
  const [, setReady] = useState(!!Loaded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const picking = useRef(false);
  const language = node.language ?? "plain";
  const name = node.label || "code panel";
  const clean = !!node.clean, collapsed = node.collapsed !== undefined;

  useEffect(() => {
    let current = true;
    setFailed(false);
    loadCodeEditor().then(() => current && setReady(true), () => current && setFailed(true));
    return () => { current = false; };
  }, [attempt]);

  // Keys typed before the editor arrives must not reach canvas shortcuts.
  useEffect(() => {
    if (active && !Loaded) root.current!.focus({ preventScroll: true });
  }, [active]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  function copy() {
    const failed = () => onError("Couldn’t copy the source. Select it in the panel and copy from the keyboard.");
    if (!navigator.clipboard) failed();
    else void navigator.clipboard.writeText(source).then(() => setCopied(true), failed);
  }

  // After a pointer picks something, give the keyboard back. Keyboard users stay on the control.
  function hand() {
    if (active) root.current!.querySelector<HTMLElement>(".cm-content")?.focus({ preventScroll: true });
    else onLeave(true);
  }

  // Hiding or showing controls takes the pressed button with it. A keyboard user lands on its opposite number.
  function toggleClean(keyboard: boolean) {
    const becoming = !clean;
    onClean();
    if (keyboard) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(becoming ? ".panel-show" : "[data-hide-controls]")?.focus());
    else if (active) root.current?.querySelector<HTMLElement>(".cm-content")?.focus({ preventScroll: true });
  }

  // A press on a header control must neither drag the panel nor take the caret.
  const control = {
    onPointerDown: (event: React.PointerEvent) => { event.stopPropagation(); if (active) event.preventDefault(); },
    onDoubleClick: (event: React.MouseEvent) => event.stopPropagation(),
  };

  return <div ref={root} className="code-panel" data-selected={selected || undefined} data-clean={clean || undefined} data-collapsed={collapsed || undefined}
    data-editing={active || undefined} tabIndex={-1}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onLeave(true);
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        editor.onSave();
      }
    }}
    onBlur={event => {
      const panel = event.currentTarget;
      if (panel.contains(event.relatedTarget)) return;
      onBlur();
      // Switching windows blurs without moving focus. Stay in the panel for the way back.
      setTimeout(() => { if (!panel.contains(document.activeElement)) onLeave(false); });
    }}>
    <div className="code-card">
    {(!clean || collapsed) && <div className="code-head">
      <CodeXml aria-hidden="true" />
      <span className="code-title">{node.label || "Code"}</span>
      {active && !collapsed && <span className="code-hint"><kbd>Esc</kbd> to leave</span>}
      {!collapsed && <select aria-label="Code language" value={language} disabled={readOnly} {...control}
        onPointerDown={event => { event.stopPropagation(); picking.current = true; }}
        onKeyDown={() => { picking.current = false; }}
        onChange={event => {
          onLanguage(event.target.value as CodeLanguage);
          if (picking.current) hand();
        }}>
        {codeLanguages.map(id => <option key={id} value={id}>{languageNames[id]}</option>)}
      </select>}
      {!collapsed && <Button variant="ghost" iconOnly icon={copied ? <Check /> : <Copy />} title="Copy source"
        aria-label={copied ? "Source copied" : "Copy source"} {...control}
        onClick={event => { copy(); if (event.detail) hand(); }} />}
      {!readOnly && !collapsed && <Button variant="ghost" iconOnly icon={<PanelTopClose />} title="Hide controls" aria-label="Hide controls"
        data-hide-controls="" {...control} onClick={event => toggleClean(event.detail === 0)} />}
      {!readOnly && <Button variant="ghost" iconOnly icon={collapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
        title={collapsed ? "Expand" : "Collapse to title bar"} aria-label={collapsed ? "Expand" : "Collapse"} aria-expanded={!collapsed}
        {...control} onClick={event => { onCollapse(); if (event.detail) onLeave(true); }} />}
    </div>}
    {!collapsed && <div className="code-body" data-code-scroll={active ? "editing" : selected ? "selected" : undefined}
      onPointerDown={event => { if (active && event.button === 0) event.stopPropagation(); }}
      onDoubleClick={event => { if (active) event.stopPropagation(); }}>
      {Loaded ? <Loaded {...editor} name={name} language={language} onLeave={() => onLeave(true)} /> : <>
        {failed && <div className="code-failed" role="alert">
          The editor didn’t load. Your source is unchanged.
          <Button variant="ghost" {...control} onClick={() => setAttempt(count => count + 1)}>Retry</Button>
          <Button variant="ghost" {...control} onClick={() => location.reload()}>Reload</Button>
        </div>}
        <pre className="code-fallback">{source}</pre>
      </>}
    </div>}
    </div>
    {!readOnly && clean && !collapsed && <ShowControls name={node.label || "Code panel"} onShow={event => toggleClean(event.detail === 0)} />}
  </div>;
}
