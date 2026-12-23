import { useSyncExternalStore } from "react";
import { codeLanguages, type CodeLanguage } from "./code";

const remembered = "vic-jam:code-language";

/** A new panel starts in the last language picked, so smart indent works from the first line. */
export function preferredLanguage(): CodeLanguage {
  try {
    const value = localStorage.getItem(remembered);
    return codeLanguages.find(language => language === value) ?? "typescript";
  } catch {
    return "typescript";
  }
}

export function preferLanguage(language: CodeLanguage) {
  try {
    localStorage.setItem(remembered, language);
  } catch {
    // Storage can be disabled. The panel still keeps its own language.
  }
}

export const codeIndents = [2, 4, 8] as const;
export type CodeIndent = typeof codeIndents[number];
const indentKey = "vic-jam:code-indent";
const listeners = new Set<() => void>();

function storedIndent(): CodeIndent {
  try {
    const value = localStorage.getItem(indentKey);
    return codeIndents.find(width => String(width) === value) ?? 2;
  } catch {
    return 2;
  }
}

let indent = storedIndent();
function changeIndent(width: CodeIndent) {
  indent = width;
  listeners.forEach(listener => listener());
}
window.addEventListener("storage", event => {
  if (event.key === indentKey || event.key === null) changeIndent(storedIndent());
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setCodeIndent(width: CodeIndent) {
  try {
    localStorage.setItem(indentKey, String(width));
  } catch {
    // Keep the choice for this visit even without storage.
  }
  changeIndent(width);
}

/** A preference for this device. It never enters a board. */
export function useCodeIndent() {
  return useSyncExternalStore(subscribe, () => indent);
}
