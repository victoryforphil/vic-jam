import { useSyncExternalStore } from "react";

export type LabelMode = "fixed" | "movable";
const key = "vic-jam:shape-labels";
const listeners = new Set<() => void>();

function read(): LabelMode {
  try {
    return localStorage.getItem(key) === "movable" ? "movable" : "fixed";
  } catch {
    return "fixed";
  }
}

let current = read();
function change(next: LabelMode) {
  current = next;
  listeners.forEach(listener => listener());
}
window.addEventListener("storage", event => {
  if (event.key === null || event.key === key) change(read());
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setLabelMode(mode: LabelMode) {
  try {
    localStorage.setItem(key, mode);
  } catch {
    // Keep the choice for this visit even without storage.
  }
  change(mode);
}

/** How a shape that has no label yet takes its first one. A preference of this device, never part of a board. */
export function useLabelMode() {
  return useSyncExternalStore(subscribe, () => current);
}
