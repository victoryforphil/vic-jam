import assert from "node:assert/strict";
import { test } from "node:test";
import { webBoardRoute } from "./web-board-path.ts";

const id = "123e4567-e89b-42d3-a456-426614174000";

test("/documents is its own route, with or without a trailing slash", () => {
  assert.deepEqual(webBoardRoute("/documents", ""), { kind: "documents" });
  assert.deepEqual(webBoardRoute("/documents/", ""), { kind: "documents" });
});

test("other paths keep their routes", () => {
  assert.deepEqual(webBoardRoute("/", ""), { kind: "local" });
  assert.deepEqual(webBoardRoute("/documents/extra", ""), { kind: "local" });
  assert.deepEqual(webBoardRoute("/documentsx", ""), { kind: "local" });
  assert.deepEqual(webBoardRoute("/b/" + id, ""), { kind: "cloud", id });
  assert.deepEqual(webBoardRoute("/b/nope", ""), { kind: "cloud", id: undefined });
  assert.deepEqual(webBoardRoute("/documents", "#view=abc"), { kind: "review" });
});
