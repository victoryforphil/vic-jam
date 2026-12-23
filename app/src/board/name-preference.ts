import { useSyncExternalStore } from "react";
import { cleanName, placeName } from "./display-name";

const key = "vic-jam:display-name";
const listeners = new Set<() => void>();
let current: string | undefined;

function change(next: string) {
  current = next;
  listeners.forEach(listener => listener());
}
window.addEventListener("storage", event => {
  if (event.key !== key) return;
  const name = cleanName(event.newValue);
  if (name) change(name);
});

function store(name: string) {
  try {
    localStorage.setItem(key, name);
  } catch {
    // Keep the name for this visit even without storage.
  }
}

/** This browser profile's name on shared boards. The first use picks a California place and keeps it. */
export function displayName(): string {
  if (current) return current;
  try { current = cleanName(localStorage.getItem(key)); } catch { /* A new name is fine. */ }
  if (!current) store(current = placeName());
  return current;
}

/** False if nothing readable is left of the text. */
export function setDisplayName(text: string) {
  const name = cleanName(text);
  if (!name) return false;
  store(name);
  change(name);
  return true;
}

export const useDisplayName = () => useSyncExternalStore(listener => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}, displayName);
