// Code panel rules shared by the app and the Worker. Source is inert text and is never run.
export const codeLanguages = [
  "plain", "javascript", "typescript", "jsx", "tsx", "json", "html", "css", "markdown",
  "python", "rust", "sql", "yaml", "shell",
] as const;
export type CodeLanguage = typeof codeLanguages[number];

export const languageNames: Record<CodeLanguage, string> = {
  plain: "Plain text", javascript: "JavaScript", typescript: "TypeScript", jsx: "JSX", tsx: "TSX", json: "JSON",
  html: "HTML", css: "CSS", markdown: "Markdown", python: "Python", rust: "Rust", sql: "SQL", yaml: "YAML", shell: "Shell",
};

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

export const maxCodeBytes = 128 * 1024;
export const maxBoardCodeBytes = 512 * 1024;
/** The hosted service takes one board per request. Leave room for the request around it. */
export const maxCloudBoardBytes = 1024 * 1024 - 4096;

const encoder = new TextEncoder();
export const utf8Bytes = (text: string) => encoder.encode(text).length;
/** What a source costs inside a saved board, where newlines, tabs and quotes are escaped. */
export const codeBytes = (source: string) => utf8Bytes(JSON.stringify(source));

type CodeItem = { id: string; source?: string };

/**
 * The most one panel's source may cost. Pass `cloud` for a hosted board, which shares its
 * whole 1 MiB document with everything else on it.
 */
export function codeAllowance(board: { nodes: CodeItem[] }, id: string, cloud: boolean) {
  let others = 0, own = 0;
  for (const node of board.nodes) {
    if (node.source === undefined) continue;
    if (node.id === id) own = codeBytes(node.source);
    else others += codeBytes(node.source);
  }
  const allowed = Math.min(maxCodeBytes, maxBoardCodeBytes - others);
  return cloud ? Math.min(allowed, maxCloudBoardBytes - utf8Bytes(JSON.stringify(board)) + own) : allowed;
}

export const codeLimitMessage =
  "That would pass the code size limit (128 KiB per panel, 512 KiB per board, within a 1 MiB cloud board). Nothing was changed.";

/** CRLF only when every line break is one, so any other mix survives byte for byte. */
export function lineSeparator(source: string) {
  return source.includes("\r\n") && !/(^|[^\r])\n/.test(source) ? "\r\n" : "\n";
}

/** Follow the indentation already in the source. New files take the language's usual width. */
export function indentation(source: string, language: CodeLanguage) {
  const match = /^(\t| {2,})(?=\S)/m.exec(source);
  if (match?.[1] === "\t") return "\t";
  if (match) return " ".repeat(match[1].length >= 4 ? 4 : 2);
  return " ".repeat(language === "python" || language === "rust" ? 4 : 2);
}
