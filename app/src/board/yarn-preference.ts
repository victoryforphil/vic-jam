import { useSyncExternalStore } from "react";

const preference = "vic-jam:yarn-physics";
const listeners = new Set<() => void>();
const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

function stored() {
  try {
    return localStorage.getItem(preference) !== "off";
  } catch {
    return true;
  }
}

let enabled = stored();
function notify() {
  listeners.forEach(listener => listener());
}
calm.addEventListener("change", notify);
window.addEventListener("storage", event => {
  if (event.key !== preference && event.key !== null) return;
  enabled = stored();
  notify();
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setYarnPhysics(value: boolean) {
  enabled = value;
  try {
    localStorage.setItem(preference, value ? "on" : "off");
  } catch {
    // Keep the choice for this visit even without storage.
  }
  notify();
}

/** A preference for this device. It never enters a board. */
export function useYarnPhysics() {
  const physics = useSyncExternalStore(subscribe, () => enabled);
  const reduced = useSyncExternalStore(subscribe, () => calm.matches);
  return { physics, reduced, moves: physics && !reduced };
}
