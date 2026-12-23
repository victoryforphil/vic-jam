import type { Extension } from "@codemirror/state";
import type { CodeLanguage } from "./code.ts";

const javascript = (options?: { jsx?: boolean; typescript?: boolean }) =>
  import("@codemirror/lang-javascript").then(module => module.javascript(options));

// Each grammar is its own chunk, fetched when a panel first uses it.
const loaders: Record<CodeLanguage, () => Promise<Extension>> = {
  plain: async () => [],
  javascript: () => javascript(),
  typescript: () => javascript({ typescript: true }),
  jsx: () => javascript({ jsx: true }),
  tsx: () => javascript({ jsx: true, typescript: true }),
  json: () => import("@codemirror/lang-json").then(module => module.json()),
  html: () => import("@codemirror/lang-html").then(module => module.html()),
  css: () => import("@codemirror/lang-css").then(module => module.css()),
  markdown: () => import("@codemirror/lang-markdown").then(module => module.markdown()),
  python: () => import("@codemirror/lang-python").then(module => module.python()),
  rust: () => import("@codemirror/lang-rust").then(module => module.rust()),
  sql: () => import("@codemirror/lang-sql").then(module => module.sql()),
  yaml: () => import("@codemirror/lang-yaml").then(module => module.yaml()),
  shell: () => Promise.all([import("@codemirror/language"), import("@codemirror/legacy-modes/mode/shell")])
    .then(([{ StreamLanguage }, { shell }]) => StreamLanguage.define(shell)),
  protobuf: () => Promise.all([import("@codemirror/language"), import("@codemirror/legacy-modes/mode/protobuf")])
    .then(([{ StreamLanguage }, { protobuf }]) => StreamLanguage.define(protobuf)),
  toml: () => Promise.all([import("@codemirror/language"), import("@codemirror/legacy-modes/mode/toml")])
    .then(([{ StreamLanguage }, { toml }]) => StreamLanguage.define(toml)),
};

const loaded = new Map<CodeLanguage, Promise<Extension>>();

export function loadLanguage(language: CodeLanguage) {
  let grammar = loaded.get(language);
  if (!grammar) {
    loaded.set(language, grammar = loaders[language]().catch(error => {
      loaded.delete(language);
      throw error;
    }));
  }
  return grammar;
}
