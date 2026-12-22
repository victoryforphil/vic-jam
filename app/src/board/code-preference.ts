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
