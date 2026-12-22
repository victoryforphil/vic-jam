import assert from "node:assert/strict";
import test from "node:test";
import { californiaCities } from "./california-cities.ts";
import { drawingAnimals } from "./drawing-title.ts";
import { createBoardFiles } from "./files.ts";
import { applyBatch, createBoard, validateBoard } from "./model.ts";

test("ships 483 unique California municipalities and 30 unique animals", () => {
  assert.equal(californiaCities.length, 483);
  assert.equal(new Set(californiaCities).size, 483);
  for (const city of ["Mountain House", "La Cañada Flintridge", "Carmel-by-the-Sea", "St. Helena"]) {
    assert.ok(californiaCities.includes(city), city);
  }
  assert.equal(drawingAnimals.length, 30);
  assert.equal(new Set(drawingAnimals).size, 30);
});

test("a new drawing chooses its title only on creation and saves it as ordinary board data", async t => {
  const draws = [
    (californiaCities.indexOf("Santa Cruz") + 0.5) / californiaCities.length,
    (drawingAnimals.indexOf("Heron") + 0.5) / drawingAnimals.length,
  ];
  t.mock.method(Math, "random", () => {
    const draw = draws.shift();
    assert.notEqual(draw, undefined, "Unexpected title selection");
    return draw;
  });
  const board = createBoard();
  assert.equal(board.title, "Santa Cruz Heron");
  assert.equal(draws.length, 0);

  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: data.set.bind(data), removeItem: data.delete.bind(data) };
  const files = createBoardFiles(validateBoard, storage);
  await files.save(board);
  const reopened = createBoardFiles(validateBoard, storage);
  assert.deepEqual(reopened.load(), board);
  const reopenPortably = (original: typeof board) => reopened.open(new File([files.serialize(original)], "copy.vicjam.json"));
  assert.equal((await reopenPortably(board)).title, "Santa Cruz Heron");

  const renamed = applyBatch(board, { baseRevision: 0, edits: [{ type: "title", title: "Revisión / ideas" }] });
  await reopened.save(renamed);
  assert.deepEqual(createBoardFiles(validateBoard, storage).load(), renamed);
  assert.equal((await reopenPortably(renamed)).title, renamed.title);

  for (const title of ["Untitled", "User-authored title"]) {
    const existing = createBoard(title);
    await files.save(existing);
    assert.deepEqual(await reopened.activate(existing.id), existing);
    assert.equal((await reopenPortably(existing)).title, title);
  }
});
