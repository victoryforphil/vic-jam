import type { BoardNode } from "./model.ts";

export const layerCommands = [
  { order: "forward", label: "Bring forward", key: "]", step: true },
  { order: "backward", label: "Send backward", key: "[", step: true },
  { order: "front", label: "Bring to front", key: "]", step: false },
  { order: "back", label: "Send to back", key: "[", step: false },
] as const;

type Order = typeof layerCommands[number]["order"];

export function layerShortcut(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">, mac: boolean) {
  if (event.altKey || event.shiftKey || (mac ? event.ctrlKey : event.metaKey)) return;
  const mod = mac ? event.metaKey : event.ctrlKey;
  return layerCommands.find(command => command.key === event.key && command.step === mod);
}

// Keep each sibling band's slots. Sections remain behind shapes and connectors regardless of order.
export function layerOrder(nodes: BoardNode[], selected: ReadonlySet<string>, order: Order) {
  const ids = nodes.map(node => node.id);
  const sections = new Map<string | undefined, number[]>();
  const shapes = new Map<string | undefined, number[]>();
  nodes.forEach((node, i) => {
    const groups = node.type === "section" ? sections : shapes;
    const slots = groups.get(node.parentId);
    if (slots) slots.push(i);
    else groups.set(node.parentId, [i]);
  });

  let changed = false;
  for (const slots of [...sections.values(), ...shapes.values()]) {
    const group = slots.map(i => ids[i]);
    if (order === "front" || order === "back") {
      const moving = group.filter(id => selected.has(id));
      if (!moving.length || moving.length === group.length) continue;
      const rest = group.filter(id => !selected.has(id));
      const sorted = order === "front" ? [...rest, ...moving] : [...moving, ...rest];
      slots.forEach((slot, i) => {
        changed ||= ids[slot] !== sorted[i];
        ids[slot] = sorted[i];
      });
    } else {
      const forward = order === "forward";
      // Work from the destination end so each selected item crosses at most one unselected sibling.
      for (let i = 1; i < slots.length; i++) {
        const from = slots[forward ? slots.length - 1 - i : i];
        const to = slots[forward ? slots.length - i : i - 1];
        if (selected.has(ids[from]) && !selected.has(ids[to])) {
          [ids[from], ids[to]] = [ids[to], ids[from]];
          changed = true;
        }
      }
    }
  }
  return changed ? ids : undefined;
}