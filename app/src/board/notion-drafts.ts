import { privateNotesSession } from "./notion-client.ts";

const encoder = new TextEncoder();
const prefix = (board: string, section: string) => `vic-jam:notion-draft:v1:${JSON.stringify([board, section])}:`;

export function hasPrivateNotes(board: string, section: string) {
  try {
    const start = prefix(board, section);
    return Object.keys(localStorage).some(name => name.startsWith(start));
  } catch { return false; }
}

export async function privateNotes(board: string, section: string, signal?: AbortSignal) {
  return privateNotesStore(board, section, await privateNotesSession(signal), localStorage);
}

export async function privateNotesStore(board: string, section: string, { owner, draftKey }: { owner: string; draftKey: string },
  storage: Pick<Storage, "getItem" | "setItem">) {
  if (!/^[0-9a-f]{64}$/.test(owner) || !/^[0-9a-f]{64}$/.test(draftKey)) throw new Error("Private notes unavailable.");
  const slot = prefix(board, section) + owner;
  const additionalData = encoder.encode(slot);
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(draftKey.match(/../g)!, hex => parseInt(hex, 16)), "AES-GCM", false, ["encrypt", "decrypt"]);
  return {
    async read() {
      const stored = storage.getItem(slot);
      if (stored === null) return undefined;
      const binary = Uint8Array.from(atob(stored), char => char.charCodeAt(0));
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: binary.slice(0, 12), additionalData }, key, binary.slice(12));
      // JSON preserves exact source, including unusual line endings and surrogate pairs.
      return JSON.parse(new TextDecoder().decode(plain)) as string;
    },
    async write(source: string) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, encoder.encode(JSON.stringify(source))));
      let binary = String.fromCharCode(...iv);
      for (let offset = 0; offset < encrypted.length; offset += 8192) binary += String.fromCharCode(...encrypted.subarray(offset, offset + 8192));
      storage.setItem(slot, btoa(binary));
    },
  };
}
