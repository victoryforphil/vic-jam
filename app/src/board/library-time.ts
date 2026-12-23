// Short, absolute-friendly relative times for list rows. The full time is always in the title attribute.
export function whenText(at: number | null | undefined, now: number): string {
  if (at === null || at === undefined) return "unknown";
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return "just now";
  if (seconds < 90) return "1 min ago";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString("en", { month: "short", day: "numeric", ...(!sameYear && { year: "numeric" }) });
}

export const fullTime = (at: number | null | undefined) => at === null || at === undefined ? "" : new Date(at).toLocaleString();
