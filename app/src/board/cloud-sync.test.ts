import assert from "node:assert/strict";
import test from "node:test";
import { BoardServiceError } from "./cloud.ts";
import { cloudSync } from "./cloud-sync.ts";
import { createBoard, type Board } from "./model.ts";
import type { Beat } from "./presence.ts";
import type { Journal } from "./web-board-store.ts";

const settle = () => new Promise(resolve => setTimeout(resolve, 5));
const base = createBoard("Synthetic");
const edit = (title: string, revision: number): Board => ({ ...base, title, revision });

function setup(service: Record<string, unknown>, journal?: Journal, failing = false) {
  const seen = { calls: 0, journal: journal as Journal | undefined, deleted: [] as string[] };
  const count = Object.fromEntries(Object.entries(service).map(([name, run]) =>
    [name, (...args: unknown[]) => { seen.calls++; return (run as (...args: unknown[]) => unknown)(...args); }]));
  const sync = cloudSync({ board: journal?.board ?? base, journal, online: () => true, loadImage: async () => new Blob(), service: count as never,
    persist: entry => { if (failing) throw new Error("full"); seen.journal = entry && structuredClone(entry); }, onDeleted: id => seen.deleted.push(id) });
  return { sync, seen };
}
const gone = async () => { throw new BoardServiceError(410, "This drawing was deleted."); };

test("410 is terminal for a save and a create: nothing is retried and unsynced edits stay in the journal", async () => {
  for (const [service, baseRevision] of [[{ save: gone }, 0], [{ create: gone }, null]] as const) {
    const { sync, seen } = setup(service, { board: edit("Unsynced", 1), baseRevision, ...(baseRevision === null && { createTitle: "Synthetic" }) });
    sync.start();
    await settle();
    assert.equal(sync.snapshot().status, "Deleted");
    assert.match(sync.snapshot().message!, /recovery copy/);
    assert.equal(seen.calls, 1);
    assert.deepEqual(seen.deleted, [base.id]);
    await sync.retry();
    sync.start();
    sync.stage(edit("Typed late", 2));
    await settle();
    assert.equal(seen.calls, 1);
    assert.equal(sync.snapshot().status, "Deleted");
    assert.equal(seen.journal?.board.title, "Typed late");
    assert.deepEqual(seen.deleted, [base.id]);
    sync.stop();
  }
});

test("deleting the open drawing ends sync at once, and a save still in flight can't undo that", async () => {
  let finish!: (board: Board) => void;
  const { sync, seen } = setup({ save: () => new Promise(resolve => { finish = resolve; }) }, { board: edit("Saving", 1), baseRevision: 0 });
  sync.start();
  await settle();
  assert.equal(sync.snapshot().status, "Saving…");
  sync.markDeleted();
  finish(edit("Saving", 1));
  await settle();
  assert.equal(sync.snapshot().status, "Deleted");
  assert.equal(seen.journal?.board.title, "Saving");
  assert.equal(seen.calls, 1);
});

test("a deleted board with nothing unsynced claims no recovery copy, and a full profile is still reported as unsafe", () => {
  const clean = setup({});
  clean.sync.markDeleted();
  assert.doesNotMatch(clean.sync.snapshot().message!, /recovery copy/);
  assert.ok(!clean.sync.snapshot().unsafe);
  const full = setup({}, { board: edit("Unsynced", 1), baseRevision: 0 }, true);
  full.sync.markDeleted();
  assert.equal(full.sync.snapshot().status, "Deleted");
  assert.equal(full.sync.snapshot().unsafe, true);
});

const here: Beat = { client: crypto.randomUUID(), kind: "web", name: "Bodie", visible: true, editing: false, cursor: null, trail: [] };
/** A room whose saved board another session can change. */
function shared(extra: Record<string, unknown> = {}) {
  const room = { board: base, reads: 0 };
  const service = {
    presence: async () => ({ revision: room.board.revision, peers: [] }),
    read: async () => { room.reads++; return room.board; },
    save: async (board: Board, baseRevision: number) => {
      if (baseRevision !== room.board.revision) throw new BoardServiceError(409, "changed");
      return room.board = board;
    }, ...extra,
  };
  return { room, ...setup(service) };
}
async function beat(sync: ReturnType<typeof cloudSync>) {
  await sync.presence!(here).catch(() => {});
  await settle();
}

test("another session's save appears by itself, and the document is read only when the revision is newer", async () => {
  const { room, sync } = shared();
  sync.start();
  await beat(sync);
  assert.equal(room.reads, 0);
  room.board = edit("Theirs", 1);
  await beat(sync);
  await beat(sync);
  assert.equal(room.reads, 1);
  assert.deepEqual(sync.snapshot(), { board: room.board, status: "Saved to cloud", message: undefined, unsafe: undefined, remote: 1, waiting: undefined });
  // The next edit is based on their version, so it saves.
  sync.stage(edit("Mine after", 2));
  await sync.retry();
  assert.equal(sync.snapshot().status, "Saved to cloud");
  assert.equal(room.board.title, "Mine after");
  assert.equal(sync.snapshot().remote, 1);
  sync.stop();
});

test("a newer save waits for the edit in progress, then appears without another read", async () => {
  const { room, sync } = shared();
  let busy = true;
  sync.hold(() => busy);
  sync.start();
  room.board = edit("Theirs", 1);
  await beat(sync);
  await beat(sync);
  assert.equal(sync.snapshot().board, base);
  assert.equal(sync.snapshot().waiting, true);
  busy = false;
  sync.settle();
  assert.equal(sync.snapshot().board.title, "Theirs");
  assert.equal(sync.snapshot().waiting, undefined);
  assert.equal(room.reads, 1);
  sync.stop();
});

test("an edit made over a newer save is never sent over it: both versions survive", async () => {
  const { room, sync, seen } = shared();
  sync.hold(() => true);
  sync.start();
  room.board = edit("Theirs", 1);
  await beat(sync);
  sync.stage(edit("Mine", 1));
  assert.equal(sync.snapshot().waiting, undefined);
  await beat(sync);
  await sync.retry();
  assert.equal(sync.snapshot().status, "Conflict");
  assert.equal(room.board.title, "Theirs");
  assert.equal(seen.journal?.board.title, "Mine");
  assert.equal(seen.journal?.conflict, true);
  // Later beats don't replace the conflicted board or read it again.
  room.board = edit("Theirs again", 2);
  const { reads } = room;
  await beat(sync);
  assert.equal(room.reads, reads);
  assert.equal(sync.snapshot().board.title, "Mine");
  sync.stop();
});

test("an edit started while the newer version is being read keeps its place", async () => {
  let finish!: (board: Board) => void;
  const { room, sync } = shared({ read: () => new Promise(resolve => { finish = resolve; }) });
  sync.start();
  room.board = edit("Theirs", 1);
  await beat(sync);
  sync.stage(edit("Mine", 1));
  finish(room.board);
  await settle();
  assert.equal(sync.snapshot().board.title, "Mine");
  assert.equal(sync.snapshot().remote, 0);
  sync.stop();
});

test("a retry that learns someone saved since keeps its own save, then shows theirs when free", async () => {
  const theirs = edit("Theirs", 2);
  let busy = true;
  const { sync } = setup({ save: async () => theirs }, { board: edit("Mine", 1), baseRevision: 0 });
  sync.hold(() => busy);
  sync.start();
  await settle();
  assert.equal(sync.snapshot().board.title, "Mine");
  assert.equal(sync.snapshot().waiting, true);
  busy = false;
  sync.settle();
  assert.equal(sync.snapshot().board.title, "Theirs");
  assert.equal(sync.snapshot().remote, 1);
  sync.stop();
});

test("a failed beat never disturbs saving, and a deletion found by a beat waits for typed text", async () => {
  let status = 503, busy = false;
  const { sync, seen } = shared({ presence: async () => { throw new BoardServiceError(status, "down"); } });
  sync.hold(() => busy);
  sync.start();
  await beat(sync);
  sync.stage(edit("Mine", 1));
  await sync.retry();
  assert.equal(sync.snapshot().status, "Saved to cloud");
  status = 410;
  busy = true;
  await beat(sync);
  assert.equal(sync.snapshot().status, "Saved to cloud");
  busy = false;
  await beat(sync);
  assert.equal(sync.snapshot().status, "Deleted");
  assert.deepEqual(seen.deleted, [base.id]);
});
