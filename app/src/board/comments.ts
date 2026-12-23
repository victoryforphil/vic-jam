import { cleanName, type Attribution } from "./display-name.ts";
import type { BoardNode, Point } from "./model.ts";

// Pinned conversations on a cloud board. They live beside the drawing, never in it: no revision, undo step or export
// holds one. The Worker decides who may read and write, and who an author is, from the signed-in identity.

/** Where a thread sits. It follows `target` at `spot`, a fraction of its size. `at` is its place on the board without it. */
export type Anchor = { at: Point; target?: string; spot?: Point };
/** `author` numbers the people of one board in the order they first wrote. It says nothing else about them. */
export type Author = Attribution & { author: number };
export type Comment = Author & { id: string; thread: string; body: string; time: number };
export type Thread = Anchor & { id: string; version: number; resolved?: Author & { time: number } };
export type Conversation = Thread & { comments: Comment[] };
/** Everything that changed after the version a client already has. With `more`, it asks again from `version`. */
export type Delta = { version: number; more: boolean; threads: Thread[]; comments: Comment[] };

export type Change =
  | { op: "start"; thread: string; id: string; name: string; body: string } & Anchor
  | { op: "reply"; thread: string; id: string; name: string; body: string }
  | { op: "resolve"; thread: string; name: string }
  | { op: "reopen"; thread: string; name: string };
export type CommentRequest = ({ op: "read" } | Change) & { since: number };

export const bodyLimit = 2000;
export const threadLimit = 500;
export const replyLimit = 200;
export const pageSize = 200;
export const maxCommentBytes = 16 * 1024;
const targetLimit = 200;
const farthest = 1e7;

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const isId = (value: unknown): value is string => typeof value === "string" && uuid.test(value);
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && value as number >= 0;
const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

/** Plain text with its line breaks, or undefined. Emoji stay whole. Control and text-direction characters go. */
export function cleanBody(input: unknown): string | undefined {
  if (typeof input !== "string" || input.length > bodyLimit * 4) return;
  const text = input.normalize("NFC").replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n\t]|[\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/\n{3,}/g, "\n\n").trim();
  return /[\p{L}\p{N}\p{S}\p{P}]/u.test(text) && [...text].length <= bodyLimit ? text : undefined;
}

function readPoint(value: unknown, low = -farthest, high = farthest): Point | undefined {
  const { x, y } = record(value) ?? {};
  const inside = (n: unknown): n is number => typeof n === "number" && n >= low && n <= high;
  return inside(x) && inside(y) ? { x, y } : undefined;
}

function readAnchor(value: Record<string, unknown>): Anchor | undefined {
  const at = readPoint(value.at), { target } = value;
  if (!at) return;
  if (target === undefined && value.spot === undefined) return { at };
  const spot = readPoint(value.spot, 0, 1);
  return spot && typeof target === "string" && target.trim() && target.length <= targetLimit ? { at, target, spot } : undefined;
}

const fields = {
  read: [], start: ["thread", "id", "name", "body", "at", "target", "spot"], reply: ["thread", "id", "name", "body"],
  resolve: ["thread", "name"], reopen: ["thread", "name"],
};

/** Unknown operations and fields are refused, so nobody can send an account or a time and expect it to count. */
export function readCommentRequest(input: unknown): CommentRequest | undefined {
  const value = record(input), op = value?.op;
  if (!value || typeof op !== "string" || !Object.hasOwn(fields, op) || !isCount(value.since)) return;
  const known = op as keyof typeof fields, { since, thread, id } = value;
  if (Object.keys(value).some(key => key !== "op" && key !== "since" && !(fields[known] as string[]).includes(key))) return;
  if (known === "read") return { op: known, since };
  const name = cleanName(value.name);
  if (!isId(thread) || !name) return;
  if (known === "resolve" || known === "reopen") return { op: known, since, thread, name };
  const body = cleanBody(value.body);
  if (!isId(id) || !body) return;
  if (known === "reply") return { op: known, since, thread, id, name, body };
  const anchor = readAnchor(value);
  return anchor && { op: known, since, thread, id, name, body, ...anchor };
}

function readAuthor(value: Record<string, unknown> | undefined): Author & { time: number } | undefined {
  const name = cleanName(value?.name);
  return value && name && isCount(value.author) && isCount(value.time)
    ? { author: value.author, name, mine: value.mine === true, time: value.time } : undefined;
}

export function readDelta(input: unknown): Delta {
  const { version, more, threads, comments } = record(input) ?? {};
  if (!isCount(version) || !Array.isArray(threads) || !Array.isArray(comments)) throw new Error("Invalid comments response.");
  return {
    version, more: more === true,
    threads: threads.flatMap(item => {
      const value = record(item), anchor = value && readAnchor(value), resolved = readAuthor(record(value?.resolved));
      return anchor && isId(value.id) && isCount(value.version) ? [{ id: value.id, version: value.version, ...anchor, ...(resolved && { resolved }) }] : [];
    }),
    comments: comments.flatMap(item => {
      const value = record(item), author = readAuthor(value), body = cleanBody(value?.body);
      return value && author && body && isId(value.id) && isId(value.thread) ? [{ id: value.id, thread: value.thread, body, ...author }] : [];
    }),
  };
}

type Box = Pick<BoardNode, "x" | "y" | "width" | "height">;
const fraction = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1e4) / 1e4;
const tenth = (value: number) => Math.round(value * 10) / 10;

export const pointOn = ({ x, y, width, height }: Box, spot: Point): Point => ({ x: x + width * spot.x, y: y + height * spot.y });

export function anchorTo({ x, y }: Point, node?: Box & { id: string }): Anchor {
  const at = { x: tenth(x), y: tenth(y) };
  if (!node || node.id.length > targetLimit) return { at };
  return { at, target: node.id, spot: { x: fraction((x - node.x) / node.width), y: fraction((y - node.y) / node.height) } };
}

/** `lost` means the item it was pinned to is not on the board, so it waits at its last place. */
export function placeOf({ at, target, spot }: Anchor, nodes: ReadonlyMap<string, Box>): { point: Point; lost: boolean } {
  const node = target === undefined ? undefined : nodes.get(target);
  return { point: node && spot ? pointOn(node, spot) : at, lost: target !== undefined && !node };
}

/** "You", or a name. Two people who chose one name are told apart by a number. */
export function authorNames(authors: Iterable<Author>) {
  const people = new Map<string, Set<number>>();
  for (const { name, author, mine } of authors) if (!mine) people.set(name, (people.get(name) ?? new Set()).add(author));
  return ({ name, author, mine }: Author) => {
    if (mine) return "You";
    const index = [...people.get(name) ?? []].sort((a, b) => a - b).indexOf(author);
    return index > 0 ? `${name} (${index + 1})` : name;
  };
}
