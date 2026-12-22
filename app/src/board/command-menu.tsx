import { useState, type RefObject } from "react";
import { CommandPalette, type Command } from "../components/instrument/command-palette";
import { rankCommands } from "./command-search";

/** `build` is replaced on every editor render, so a command is checked again when it runs. */
export function CommandMenu({ build, close }: { build: RefObject<() => Command[]>; close: () => void }) {
  const [query, setQuery] = useState("");
  // Without a match the list stays whole, so the palette can say that nothing matches.
  const commands = rankCommands(build.current(), query).map(command => ({
    ...command,
    // Let the palette close and return focus before a command moves it on.
    run: () => {
      setTimeout(() => {
        const current = build.current().find(item => item.id === command.id);
        if (current && !current.disabled) current.run();
      });
    },
  }));
  return (
    <div onChange={event => setQuery((event.target as HTMLInputElement).value)}>
      <CommandPalette open onClose={close} commands={commands} placeholder="Search actions and shapes" />
    </div>
  );
}
