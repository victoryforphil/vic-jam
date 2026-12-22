import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { Button } from "../components/instrument/button";
import { resolveAppearance, type Appearance } from "./theme";
import "./appearance.css";

export type AppearanceSettings = ReturnType<typeof useAppearance>;

const preference = "vic-jam:appearance";
const darkQuery = "(prefers-color-scheme: dark)";
export const appearanceOptions = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

function initialChoice(): Appearance {
  try {
    const value = localStorage.getItem(preference);
    if (value === "light" || value === "dark") return value;
  } catch {
    // Site storage can be disabled. The OS preference still works.
  }
  return "system";
}

// One choice for the settings, the appearance menu and the command palette.
let chosen: Appearance | undefined;
const listeners = new Set<() => void>();
const current = () => chosen ??= initialChoice();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function chooseAppearance(value: Appearance) {
  chosen = value;
  try {
    localStorage.setItem(preference, value);
  } catch {
    // Keep the selected appearance for this visit even without storage.
  }
  listeners.forEach(listener => listener());
}

export function useAppearance() {
  const choice = useSyncExternalStore(subscribe, current);
  const [prefersDark, setPrefersDark] = useState(() => window.matchMedia(darkQuery).matches);
  const resolved = resolveAppearance(choice, prefersDark);

  useLayoutEffect(() => {
    const media = window.matchMedia(darkQuery);
    const update = () => setPrefersDark(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    // Controls follow the canvas. "instrument" is the framework's dark theme.
    Object.assign(document.documentElement.dataset, {
      appearance: resolved, iuTheme: resolved === "light" ? "light" : "instrument",
    });
  }, [resolved]);

  return { choice, choose: chooseAppearance, resolved };
}

export function AppearanceButton({ choice, choose }: AppearanceSettings) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = appearanceOptions.find(option => option.value === choice) ?? appearanceOptions[0];
  const Icon = current.icon;

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    function dismiss(event: PointerEvent) {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.key === "Tab") {
      close();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll("button"));
    const index = items.findIndex(item => item === event.target);
    let next: number;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = items.length - 1; break;
      case "ArrowDown": next = (index + 1) % items.length; break;
      case "ArrowUp": next = (index + items.length - 1) % items.length; break;
      default: return;
    }
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    <div className="appearance-control" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <Button ref={trigger} variant="ghost" iconOnly icon={<Icon />} title={"Appearance · " + current.label}
        aria-label="Appearance" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={event => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }} />
      {open && (
        <div ref={menu} id={id} className="appearance-menu" role="menu" aria-label="Appearance"
          onMouseDown={event => event.preventDefault()} onKeyDown={navigate}>
          {appearanceOptions.map(({ value, label, icon: OptionIcon }) => (
            <Button key={value} variant="ghost" role="menuitemradio" aria-checked={choice === value}
              tabIndex={-1} icon={<OptionIcon />} onClick={() => { choose(value); close(); }}>
              {label}
              {choice === value && <Check aria-hidden="true" />}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
