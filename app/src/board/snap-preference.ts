import { useSyncExternalStore } from "react";
import type { SnapOptions } from "./move-snap";

const defaults: SnapOptions = { objects: true, grid: false };
const keys = { objects: "vic-jam:snap-objects", grid: "vic-jam:snap-grid" };
const listeners = new Set<() => void>();

function read(option: keyof SnapOptions) {
  try {
    const saved = localStorage.getItem(keys[option]);
    return saved ? saved === "on" : defaults[option];
  } catch {
    return defaults[option];
  }
}

let current: SnapOptions = { objects: read("objects"), grid: read("grid") };
function change(next: SnapOptions) {
  current = next;
  listeners.forEach(listener => listener());
}
window.addEventListener("storage", event => {
  if (event.key === null || Object.values(keys).includes(event.key)) change({ objects: read("objects"), grid: read("grid") });
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setSnap(option: keyof SnapOptions, value: boolean) {
  try {
    localStorage.setItem(keys[option], value ? "on" : "off");
  } catch {
    // Keep the choice for this visit even without storage.
  }
  change({ ...current, [option]: value });
}

/** Preferences for this device. They never enter a board. */
export function useSnapOptions() {
  return useSyncExternalStore(subscribe, () => current);
}
