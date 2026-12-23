import type { webBoardStore } from "./web-board-store.ts";

type StorageAccess = NonNullable<Parameters<typeof webBoardStore>[0]>;

const PREFIX = "vic-jam:account:";
// Only work that would otherwise be lost reaches the disk: unsynced edits, and the IDs of deleted drawings.
const kept = (name: string) => name.startsWith("vic-jam:web-outbox:") || name === "vic-jam:web-deleted";
const memory = new Map<string, Map<string, string>>();

function diskNames(disk: StorageAccess, prefix: string) {
  const names: string[] = [];
  for (let i = 0; i < disk.length; i++) {
    const name = disk.key(i);
    if (name?.startsWith(prefix)) names.push(name.slice(prefix.length));
  }
  return names;
}

/**
 * Storage for one signed-in account on the desktop. Titles, lists and recents live in memory and go when that person
 * signs out. Unsynced edits stay on disk under their account, so nobody else's session can list, open or send them.
 */
export function accountStorage(account: string, disk: StorageAccess = localStorage): StorageAccess {
  const prefix = PREFIX + account + ":";
  const held = () => memory.get(account) ?? memory.set(account, new Map()).get(account)!;
  const names = () => [...held().keys(), ...diskNames(disk, prefix)];
  return {
    getItem: name => kept(name) ? disk.getItem(prefix + name) : held().get(name) ?? null,
    setItem(name, value) {
      if (kept(name)) disk.setItem(prefix + name, value);
      else held().set(name, value);
    },
    removeItem(name) {
      if (kept(name)) disk.removeItem(prefix + name);
      else held().delete(name);
    },
    get length() { return names().length; },
    key: index => names()[index] ?? null,
  };
}

export function forgetAccount(account: string) {
  memory.delete(account);
}

/** Accounts with anything on this computer's disk. */
export function storedAccounts(disk: StorageAccess = localStorage) {
  return [...new Set(diskNames(disk, PREFIX).map(name => name.split(":", 1)[0]))];
}
