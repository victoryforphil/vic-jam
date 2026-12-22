type RecentKind = "local" | "cloud";
export type RecentStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// Separate keys keep list preferences independent of board data and background writes.
function key(kind: RecentKind, id: string) {
  return `vic-jam:recent-removed:${kind}:${id}`;
}

export function isRecentRemoved(storage: RecentStorage, kind: RecentKind, id: string) {
  return storage.getItem(key(kind, id)) === "1";
}

export function setRecentRemoved(storage: RecentStorage, kind: RecentKind, id: string, removed: boolean) {
  if (removed) storage.setItem(key(kind, id), "1");
  else storage.removeItem(key(kind, id));
}
