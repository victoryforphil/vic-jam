import { useSyncExternalStore } from "react";

export type ToolPlacement = "near" | "dock";
const key = "vic-jam:selection-tools";
const listeners = new Set<() => void>();

function read(): ToolPlacement {
  try {
    return localStorage.getItem(key) === "dock" ? "dock" : "near";
  } catch {
    return "near";
  }
}

let current = read();
function change(next: ToolPlacement) {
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

export function setToolPlacement(placement: ToolPlacement) {
  try {
    localStorage.setItem(key, placement);
  } catch {
    // Keep the choice for this visit even without storage.
  }
  change(placement);
}

/** Where the tools for a selection sit. A preference of this device, never part of a board. */
export function useToolPlacement() {
  return useSyncExternalStore(subscribe, () => current);
}
