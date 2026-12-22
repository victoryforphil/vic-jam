"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface Command {
  id: string;
  label: string;
  detail?: string;
  group?: string;
  keywords?: string;
  shortcut?: readonly string[];
  icon?: ReactNode;
  disabled?: boolean;
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  commands: readonly Command[];
  label?: string;
  placeholder?: string;
}

function matchingCommands(commands: readonly Command[], query: string) {
  const groups = new Map<string, { command: Command; index: number }[]>();
  const ungrouped: { command: Command; index: number }[] = [];
  for (const [index, command] of commands.entries()) {
    let group = ungrouped;
    if (command.group) {
      if (!groups.has(command.group)) groups.set(command.group, []);
      group = groups.get(command.group)!;
    }
    if ([command.label, command.detail, command.group, command.keywords].some(text => text?.toLowerCase().includes(query))) {
      group.push({ command, index });
    }
  }
  return { ungrouped, groups: [...groups].filter(([, options]) => options.length > 0) };
}

function markedLabel(label: string, query: string) {
  const start = query ? label.toLowerCase().indexOf(query) : -1;
  if (start < 0) return label;
  const end = start + query.length;
  return <>{label.slice(0, start)}<mark>{label.slice(start, end)}</mark>{label.slice(end)}</>;
}

export function CommandPalette({
  open, onClose, commands, label = "Command palette", placeholder = "Search commands",
}: CommandPaletteProps) {
  const id = useId();
  const listId = `${id}-list`;
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const filter = query.trim().toLowerCase();
  const { ungrouped, groups } = useMemo(() => matchingCommands(commands, filter), [commands, filter]);
  const hits = [...ungrouped, ...groups.flatMap(([, options]) => options)];
  const enabled = hits.filter(({ command }) => !command.disabled);
  const active = enabled.find(({ command }) => command.id === activeId) ?? enabled[0];
  const optionId = (index: number) => `${id}-option-${index}`;

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!open || !modal) return;
    const opener = document.activeElement;
    setQuery("");
    setActiveId(null);
    modal.showModal();
    input.current?.focus();
    return () => {
      if (modal.open) modal.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || active?.index === undefined) return;
    const option = document.getElementById(`${id}-option-${active.index}`);
    option?.scrollIntoView({ block: "nearest" });
  }, [active?.index, filter, id, open]);

  function run(command: Command) {
    if (command.disabled) return;
    onClose();
    command.run();
  }

  function move(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !active) return;
    const current = enabled.indexOf(active);
    let next: number;
    switch (event.key) {
      case "Enter":
        event.preventDefault();
        run(active.command);
        return;
      case "ArrowDown": next = (current + 1) % enabled.length; break;
      case "ArrowUp": next = (current + enabled.length - 1) % enabled.length; break;
      case "PageDown": next = Math.min(enabled.length - 1, current + 8); break;
      case "PageUp": next = Math.max(0, current - 8); break;
      default: return;
    }
    event.preventDefault();
    setActiveId(enabled[next].command.id);
  }

  function option({ command, index }: { command: Command; index: number }) {
    return <div key={command.id} id={optionId(index)} className="iu-command-option" role="option"
      aria-selected={active?.index === index} aria-disabled={command.disabled ?? false}
      onPointerMove={() => { if (!command.disabled) setActiveId(command.id); }}
      onPointerDown={event => { if (event.pointerType === "mouse") event.preventDefault(); }}
      onClick={() => run(command)}>
      <span className="iu-command-icon" aria-hidden="true">{command.icon}</span>
      <span className="iu-command-label">{markedLabel(command.label, filter)}</span>
      {command.detail && <span className="iu-command-detail">{command.detail}</span>}
      {command.shortcut?.length ? <span className="iu-command-keys" aria-hidden="true">
        {command.shortcut.map((key, keyIndex) => <kbd key={keyIndex}>{key}</kbd>)}
      </span> : null}
    </div>;
  }

  return <dialog ref={dialog} className="iu-command" aria-label={label}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="iu-command-input">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4 4" /></svg>
      <input ref={input} className="iu-command-query" role="combobox" aria-expanded="true" aria-controls={listId}
        aria-autocomplete="list" aria-activedescendant={active && optionId(active.index)}
        aria-label="Search commands" value={query} placeholder={placeholder} onKeyDown={move}
        onChange={event => { setQuery(event.target.value); setActiveId(null); }} />
      <button className="iu-command-close" type="button" aria-label="Close command palette" onClick={onClose}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </div>
    <div className="iu-command-list" role="listbox" id={listId} aria-label="Commands">
      {ungrouped.map(option)}
      {groups.map(([group, options], index) => {
        const groupId = `${id}-group-${index}`;
        return <div key={group} role="group" aria-labelledby={groupId}>
          <div className="iu-command-group-label" id={groupId}>{group}</div>
          {options.map(option)}
        </div>;
      })}
    </div>
    {!hits.length && <div className="iu-command-empty">
      <strong>{commands.length ? "No matching commands" : "No commands"}</strong>
      <p>{commands.length ? `Nothing matches "${query.trim()}".` : "This workspace has no commands yet."}</p>
      {commands.length > 0 && <button className="iu-command-clear" type="button" onClick={() => {
        setQuery("");
        setActiveId(null);
        input.current?.focus();
      }}>Clear search</button>}
    </div>}
    <footer className="iu-command-footer">
      <span><kbd>↑</kbd> <kbd>↓</kbd> Move</span><span><kbd>↵</kbd> Run</span><span><kbd>Esc</kbd> Close</span>
      <span className="iu-command-count" aria-live="polite">{hits.length} {hits.length === 1 ? "result" : "results"}</span>
    </footer>
  </dialog>;
}
