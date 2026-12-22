export const densityOptions = [
  { value: "compact", label: "Compact" },
  { value: "default", label: "Default" },
  { value: "comfortable", label: "Comfortable" },
] as const;
export const typefaceOptions = [
  { value: "martian", label: "Martian" },
  { value: "plex", label: "Plex" },
  { value: "cockpit", label: "Cockpit" },
] as const;

export type Theme = "light" | "dark";
export type Density = typeof densityOptions[number]["value"];
export type Typeface = typeof typefaceOptions[number]["value"];
export type Preferences = { theme: Theme; density: Density; typeface: Typeface };
export type ChangePreference = <K extends keyof Preferences>(name: K, value: Preferences[K]) => void;

function saved<T extends string>(name: keyof Preferences, values: readonly T[]): T | undefined {
  try {
    const value = localStorage.getItem("vic-jam:" + name);
    return values.find(choice => choice === value);
  } catch {
    return undefined;
  }
}

export function startingPreferences(): Preferences {
  return {
    theme: saved("theme", ["light", "dark"]) ??
      (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    density: saved("density", densityOptions.map(option => option.value)) ?? "default",
    typeface: saved("typeface", typefaceOptions.map(option => option.value)) ?? "martian",
  };
}

export function applyPreferences({ theme, density, typeface }: Preferences) {
  Object.assign(document.documentElement.dataset, { iuTheme: theme, iuDensity: density, iuTypeface: typeface });
}

export function savePreference<K extends keyof Preferences>(name: K, value: Preferences[K]) {
  try { localStorage.setItem("vic-jam:" + name, value); }
  catch { /* The choice still applies for this visit. */ }
}
