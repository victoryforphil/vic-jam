import assert from "node:assert/strict";
import test from "node:test";
import { BoardServiceError } from "./cloud.ts";
import { cloudSync } from "./cloud-sync.ts";
import { createBoard, type Board } from "./model.ts";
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
