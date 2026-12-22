export type LinkState = "connecting" | "online" | "paused" | "offline";
export type Quality = "empty" | "live" | "stale";

export const NARROW_QUERY = "(max-width: 720px)";
export const STALE_AFTER_MS = 3000;

type Connection = { hasSnapshot: boolean; error: string; paused: boolean };

export function linkState({ hasSnapshot, error, paused }: Connection): LinkState {
  if (error) return "offline";
  if (!hasSnapshot) return "connecting";
  return paused ? "paused" : "online";
}

export function dataQuality({ hasSnapshot, error, paused, ageMs = 0 }: Connection & { ageMs?: number }): Quality {
  if (!hasSnapshot) return "empty";
  return error || (!paused && ageMs > STALE_AFTER_MS) ? "stale" : "live";
}

export function formatAge(ms?: number): string {
  if (ms === undefined) return "—";
  const seconds = Math.min(359999, Math.floor(Math.max(0, ms) / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
}

export function formatShortAge(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  return `${Math.floor(seconds / 3600)} h`;
}
