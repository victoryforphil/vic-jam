import { cleanName, type Attribution } from "./display-name.ts";
import type { Point } from "./model.ts";

// Who has a cloud board open right now. Nothing here is saved, and nothing here grants access: the Worker decides that
// from the signed-in identity on every request. A client says only which window it is and what it is doing.

export type ClientKind = "web" | "desktop";
/** The room also lists an MCP agent after it uses a board tool. An agent never beats, so a beat can't claim to be one. */
export type PeerKind = ClientKind | "agent";
export type Here = {
  visible: boolean; editing: boolean; cursor: Point | null;
  /** Where the pointer passed since the last beat, oldest first, so its path can be replayed smoothly. */
  trail: Point[];
};
/** The room gives every window a color of its own, so two windows of one person differ everywhere they show. */
export type Seat = { color: number };
export type Beat = Here & { client: string; kind: ClientKind; name: string; leave?: true };
/** Another open editor. `mine` means the same signed-in account. No address or account ID is ever sent. */
export type Peer = Here & Seat & Attribution & { id: string; kind: PeerKind };
/** `self` is missing only if the room is too full to list this window. */
export type Company = { self?: Seat; peers: Peer[] };
/** `comments` is the newest version of the board's conversations, or 0. */
export type Presence = Company & { revision: number; comments: number };

export const maxBeatBytes = 2048;
export const presenceLimit = 32;
/** Longer than the slowest beat, so a window in the background stays listed. */
export const presenceTtl = 30_000;
export const trailLimit = 8;
const farthest = 1e7;

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const isKind = (value: unknown): value is ClientKind => value === "web" || value === "desktop";
const isPeerKind = (value: unknown): value is PeerKind => value === "agent" || isKind(value);

function readCursor(value: unknown): Point | null | undefined {
  if (value === null) return null;
  const { x, y } = record(value) ?? {};
  const inside = (n: unknown): n is number => typeof n === "number" && Math.abs(n) <= farthest;
  return inside(x) && inside(y) ? { x, y } : undefined;
}

function readHere(value: Record<string, unknown>): Here | undefined {
  const { visible, editing, trail: path } = value, cursor = readCursor(value.cursor);
  if (typeof visible !== "boolean" || typeof editing !== "boolean" || cursor === undefined || !Array.isArray(path) || path.length > trailLimit) return;
  const trail = path.flatMap(item => readCursor(item) ?? []);
  return trail.length === path.length ? { visible, editing, cursor, trail } : undefined;
}

function readSeat(input: unknown): Seat | undefined {
  const color = record(input)?.color;
  return typeof color === "number" && Number.isInteger(color) && color >= 0 && color < presenceLimit ? { color } : undefined;
}

const beatFields = new Set(["client", "kind", "name", "visible", "editing", "cursor", "trail", "leave"]);

/** Unknown fields are refused, so nobody can send an account and expect it to count. */
export function readBeat(input: unknown): Beat | undefined {
  const value = record(input), here = value && readHere(value);
  if (!value || !here || Object.keys(value).some(key => !beatFields.has(key))) return;
  const { client, kind, leave } = value, name = cleanName(value.name);
  if (!name || typeof client !== "string" || !uuid.test(client) || !isKind(kind) || (leave !== undefined && leave !== true)) return;
  return { client, kind, name, ...here, ...(leave && { leave }) };
}

export function readPresence(input: unknown): Presence {
  const { revision, comments, peers, self } = record(input) ?? {};
  if (!Number.isSafeInteger(revision) || !Array.isArray(peers)) throw new Error("Invalid presence response.");
  return { revision: revision as number, comments: Number.isSafeInteger(comments) ? comments as number : 0, self: readSeat(self), peers: peers.slice(0, presenceLimit).flatMap(item => {
    const value = record(item), here = value && readHere(value), seat = readSeat(item), name = cleanName(value?.name);
    if (!value || !here || !seat || !name || typeof value.id !== "string" || !isPeerKind(value.kind)) return [];
    // An agent has no window or pointer, so none is ever drawn for it, whatever the response says.
    const doing: Here = value.kind === "agent" ? { visible: true, editing: false, cursor: null, trail: [] } : here;
    return [{ id: value.id, kind: value.kind, name, mine: value.mine === true, ...seat, ...doing }];
  }) };
}

const kinds: Record<PeerKind, string> = { web: "Web", desktop: "Desktop", agent: "Agent" };

/** "You · Desktop", "Point Reyes · Web 2" or "MCP · Agent". This window counts first, so a second one like it is numbered. */
export function presenceNames(self: ClientKind, peers: readonly Pick<Peer, "kind" | "mine" | "name">[]) {
  const counts = new Map<string, number>();
  return [{ kind: self, mine: true, name: "" }, ...peers].map(({ kind, mine, name }) => {
    // Your agent works for your account, but it is not you.
    const who = mine && kind !== "agent" ? "You" : name, where = kinds[kind];
    const count = (counts.get(who + where) ?? 0) + 1;
    counts.set(who + where, count);
    return { who, where: count > 1 ? `${where} ${count}` : where };
  });
}
