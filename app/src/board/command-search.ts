import type { Command } from "../components/instrument/command-palette";

const plain = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

function subsequence(word: string, text: string) {
  let at = -1;
  return [...word].every(char => (at = text.indexOf(char, at + 1)) >= 0);
}

/** Every word must match the name, an alias or the group. Letters may skip only within one word of the name. */
function score(command: Command, query: string) {
  const label = plain(command.label), aliases = plain(`${command.keywords ?? ""} ${command.group ?? ""}`);
  let total = label === query ? 100 : label.startsWith(query) ? 50 : 0;
  for (const word of query.split(" ")) {
    const points = label.split(" ").some(part => part.startsWith(word)) ? 8 : label.includes(word) ? 5
      : aliases.split(" ").some(part => part.startsWith(word)) ? 3
      : word.length > 1 && label.split(" ").some(part => part[0] === word[0] && subsequence(word, part)) ||
        word.length > 2 && subsequence(word, label.replaceAll(" ", "")) && label[0] === word[0] ? 1 : 0;
    if (!points) return 0;
    total += points;
  }
  return total;
}

/**
 * The installed palette filters by substring. Put fuzzy matches first, ungrouped and in rank order,
 * and give each the query as a keyword so that filter keeps it.
 */
export function rankCommands(commands: Command[], search: string): Command[] {
  const query = plain(search);
  if (!query) return commands;
  const ranked = commands.map(command => ({ command, rank: score(command, query) }))
    .filter(({ rank }) => rank)
    .sort((a, b) => Number(!!a.command.disabled) - Number(!!b.command.disabled) || b.rank - a.rank);
  if (!ranked.length) return commands;
  const keyword = search.trim().toLowerCase();
  return ranked.map(({ command }) => ({ ...command, group: undefined, keywords: keyword, detail: command.detail ?? command.group }));
}

export function paletteShortcut(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing" | "defaultPrevented">, mac: boolean) {
  return !event.defaultPrevented && !event.isComposing && !event.altKey && !event.shiftKey &&
    event.key.toLowerCase() === "k" && (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);
}
