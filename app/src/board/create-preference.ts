const key = "vic-jam:create-last";

/** The last action used in each Create category. Per browser profile, never part of a board. */
export function lastCreated(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return value && typeof value === "object" ? value as Record<string, string> : {};
  } catch {
    return {};
  }
}

export function rememberCreated(category: string, id: string) {
  try {
    localStorage.setItem(key, JSON.stringify({ ...lastCreated(), [category]: id }));
  } catch {
    // Without storage the defaults stay.
  }
}
