import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { CommandPalette } from "../components/instrument/command-palette";
import { rankCommands, type Entry } from "./command-search";

/** `build` is replaced on every editor render, so a command is checked again when it runs. */
export function CommandMenu({ build, close }: { build: RefObject<() => Entry[]>; close: () => void }) {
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
  const root = useRef<HTMLDivElement>(null);
  const paths = useRef<string[]>([]);
  paths.current = commands.map(command => command.label.slice(0, -command.name.length));

  // The palette takes a plain string label, so the category is muted by highlighting its text, where supported.
  useLayoutEffect(() => {
    if (!CSS.highlights) return;
    function paint() {
      const ranges = Array.from(root.current!.querySelectorAll('[role=option]:not([aria-disabled=true]) .iu-command-label'), label => {
        const text = label.textContent!;
        let left = Math.max(0, ...paths.current.filter(path => text.startsWith(path)).map(path => path.length));
        const range = document.createRange();
        range.setStart(label, 0);
        const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const size = node.textContent!.length;
          if (left <= size) {
            range.setEnd(node, left);
            break;
          }
          left -= size;
        }
        return range;
      });
      CSS.highlights.set("command-path", new Highlight(...ranges));
    }
    const observer = new MutationObserver(paint);
    observer.observe(root.current!, { childList: true, characterData: true, subtree: true });
    paint();
    return () => {
      observer.disconnect();
      CSS.highlights.delete("command-path");
    };
  }, []);

  return (
    <div ref={root} onChange={event => setQuery((event.target as HTMLInputElement).value)}>
      <CommandPalette open onClose={close} commands={commands} placeholder="Search actions and shapes" />
    </div>
  );
}
