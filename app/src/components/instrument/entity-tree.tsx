"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

export interface TreeNode {
  id: string;
  label: string;
  children?: readonly TreeNode[];
  icon?: ReactNode;
  meta?: ReactNode;
  disabled?: boolean;
}

export interface EntityTreeProps {
  label: string;
  nodes: readonly TreeNode[];
  selected?: string;
  onSelect: (id: string) => void;
  selectable?: "leaves" | "all";
  expanded?: readonly string[];
  defaultExpanded?: readonly string[] | "all";
  onExpandedChange?: (ids: string[]) => void;
  emptyMessage?: string;
}

type TreeEntry = {
  node: TreeNode;
  parent?: TreeEntry;
  children: TreeEntry[];
  depth: number;
  position: number;
  size: number;
  index: number;
};

function buildTree(nodes: readonly TreeNode[]) {
  const entries = new Map<string, TreeEntry>();
  function build(items: readonly TreeNode[], parent?: TreeEntry): TreeEntry[] {
    return items.map((node, index) => {
      const item: TreeEntry = { node, parent, children: [], depth: parent ? parent.depth + 1 : 0,
        position: index + 1, size: items.length, index: entries.size };
      entries.set(node.id, item);
      if (node.children?.length) item.children = build(node.children, item);
      return item;
    });
  }
  return { roots: build(nodes), entries };
}

function visibleItems(roots: readonly TreeEntry[], expanded: ReadonlySet<string>) {
  const visible: TreeEntry[] = [];
  function visit(items: readonly TreeEntry[]) {
    for (const item of items) {
      visible.push(item);
      if (expanded.has(item.node.id)) visit(item.children);
    }
  }
  visit(roots);
  return visible;
}

export function EntityTree({
  label, nodes, selected, onSelect, selectable = "leaves", expanded, defaultExpanded = "all",
  onExpandedChange, emptyMessage = "No items",
}: EntityTreeProps) {
  const id = useId();
  const tree = useRef<HTMLUListElement>(null);
  const hasFocus = useRef(false);
  const search = useRef({ value: "", last: -Infinity });
  const [activeId, setActiveId] = useState<string>();
  const [localExpanded, setLocalExpanded] = useState(defaultExpanded);
  const { roots, entries } = useMemo(() => buildTree(nodes), [nodes]);
  const branches = [...entries.values()].filter(item => item.children.length > 0).map(item => item.node.id);
  const expansion = expanded ?? localExpanded;
  const open = new Set(expansion === "all" ? branches : expansion);
  const visible = visibleItems(roots, open);
  const visibleIds = new Set(visible.map(item => item.node.id));

  let active = activeId !== undefined ? entries.get(activeId) : undefined;
  while (active && !visibleIds.has(active.node.id)) active = active.parent;
  const focused = active ?? (selected !== undefined && visibleIds.has(selected) ? entries.get(selected) : undefined) ?? visible[0];
  const focusedId = focused?.node.id;
  const itemId = (item: TreeEntry) => `${id}-item-${item.index}`;

  useLayoutEffect(() => {
    if (focusedId === undefined || activeId === undefined || focusedId === activeId) return;
    setActiveId(focusedId);
    if (hasFocus.current) {
      const item = entries.get(focusedId)!;
      document.getElementById(`${id}-item-${item.index}`)?.focus();
    }
  }, [activeId, entries, focusedId, id]);

  function focusItem(item?: TreeEntry) {
    if (!item) return;
    setActiveId(item.node.id);
    document.getElementById(itemId(item))?.focus();
  }

  function changeExpanded(next: Set<string>) {
    const ids = branches.filter(branch => next.has(branch));
    if (expanded === undefined) setLocalExpanded(ids);
    onExpandedChange?.(ids);
  }

  function toggle(item: TreeEntry) {
    const next = new Set(open);
    if (next.has(item.node.id)) next.delete(item.node.id);
    else next.add(item.node.id);
    changeExpanded(next);
  }

  function canSelect(item: TreeEntry) {
    return selectable === "all" || item.children.length === 0;
  }

  function activate(item: TreeEntry) {
    if (!canSelect(item)) toggle(item);
    else if (!item.node.disabled) onSelect(item.node.id);
  }

  function onKey(event: KeyboardEvent<HTMLLIElement>, item: TreeEntry) {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const index = visible.indexOf(item);
    const branch = item.children.length > 0;
    const isOpen = open.has(item.node.id);
    switch (event.key) {
      case "ArrowDown": focusItem(visible[index + 1]); break;
      case "ArrowUp": focusItem(visible[index - 1]); break;
      case "ArrowRight":
        if (branch && !isOpen) toggle(item);
        else if (isOpen) focusItem(item.children[0]);
        break;
      case "ArrowLeft":
        if (branch && isOpen) toggle(item);
        else focusItem(item.parent);
        break;
      case "Home": focusItem(visible[0]); break;
      case "End": focusItem(visible.at(-1)); break;
      case "Enter":
      case " ": activate(item); break;
      case "*": {
        const next = new Set(open);
        for (const sibling of item.parent?.children ?? roots) {
          if (sibling.children.length) next.add(sibling.node.id);
        }
        changeExpanded(next);
        break;
      }
      default: {
        if (event.key.length !== 1) return;
        const char = event.key.toLowerCase();
        const buffer = event.timeStamp - search.current.last > 500 ? char : search.current.value + char;
        search.current = { value: buffer, last: event.timeStamp };
        const ordered = [...visible.slice(index + 1), ...visible.slice(0, index + 1)];
        focusItem(ordered.find(candidate => candidate.node.label.toLowerCase().startsWith(buffer)));
      }
    }
    event.preventDefault();
  }

  function renderItem(item: TreeEntry) {
    const { node, depth, position, size, children } = item;
    const itemDomId = itemId(item);
    const labelId = `${itemDomId}-label`;
    const branch = children.length > 0;
    const isOpen = branch && open.has(node.id);
    return <li key={node.id} id={itemDomId} className="iu-tree-item" role="treeitem"
      aria-level={depth + 1} aria-setsize={size} aria-posinset={position} aria-labelledby={labelId}
      aria-expanded={branch ? isOpen : undefined} aria-selected={canSelect(item) ? node.id === selected : undefined}
      aria-disabled={node.disabled || undefined} tabIndex={node.id === focusedId ? 0 : -1}
      onFocus={event => {
        if (event.target !== event.currentTarget) return;
        hasFocus.current = true;
        setActiveId(node.id);
      }}
      onKeyDown={event => onKey(event, item)}>
      <div className="iu-tree-row" style={{ "--iu-tree-depth": depth } as CSSProperties} onClick={() => {
        focusItem(item);
        activate(item);
      }}>
        {Array.from({ length: depth }, (_, index) => <span key={index} className="iu-tree-guide"
          style={{ "--iu-guide-level": index } as CSSProperties} aria-hidden="true" />)}
        <span className="iu-tree-twisty" aria-hidden="true" onClick={branch ? event => {
          event.stopPropagation();
          focusItem(item);
          toggle(item);
        } : undefined}>
          {branch && <svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" /></svg>}
        </span>
        {node.icon != null && <span className="iu-tree-icon" aria-hidden="true">{node.icon}</span>}
        <span className="iu-tree-label" id={labelId}>{node.label}</span>
        {node.meta != null && <span className="iu-tree-meta">{node.meta}</span>}
      </div>
      {isOpen && <ul className="iu-tree-group" role="group">{children.map(renderItem)}</ul>}
    </li>;
  }

  return <>
    <ul ref={tree} className="iu-tree" role="tree" aria-label={label} onBlur={event => {
      if (!tree.current?.contains(event.relatedTarget) && (event.relatedTarget || event.target.isConnected)) hasFocus.current = false;
    }}>{roots.map(renderItem)}</ul>
    {!roots.length && <p className="iu-tree-empty">{emptyMessage}</p>}
  </>;
}
