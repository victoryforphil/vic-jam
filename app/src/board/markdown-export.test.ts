import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { bundleStem, sectionMarkdown, sectionMarkdownBundle } from "./markdown-export.ts";
import { createBoard, type Board } from "./model.ts";

const fixture = readFileSync(new URL("../../test/fixtures/notes.md", import.meta.url), "utf8");

test("puts the sibling image first without reserializing GitHub Markdown", () => {
  for (const newline of ["\n", "\r\n"]) {
    const notes = fixture.replaceAll("\n", newline);
    const output = `![Validation](./validation.png)${newline}${newline}${notes}`;
    assert.equal(sectionMarkdown("validation", "Validation", notes), output);
  }
});

test("handles empty notes and escapes untrusted title syntax without changing the path", () => {
  assert.equal(sectionMarkdown("section", " \u202e\n ", ""), "![Section](./section.png)\n");
  assert.equal(sectionMarkdown("plan", "A](/path#x) & **B**\nhttps://example.org/private", ""),
    "![A\\]\\(/path#x\\) \\& \\*\\*B\\*\\* \\[link\\]](./plan.png)\n");
  assert.throws(() => sectionMarkdown("../source", "Plan", ""), /filename/);
});

test("keeps names portable and unique even when suffixed titles already exist", () => {
  const board: Board = { ...createBoard(), nodes: ["../Plán", "PLAN", "Plan 2", "PLAN", "CON", "🌈"].map((label, index) => ({
    type: "section", id: `${index}`, label, x: 0, y: 0, width: 200, height: 100,
  })) };
  assert.deepEqual(board.nodes.map(({ id }) => bundleStem(board, id)), ["plan", "plan-3", "plan-2", "plan-4", "section-con", "section"]);
  assert.throws(() => bundleStem(board, "missing"), /no longer/);
});

test("preserves links to an actual heading and to the two bundled files", () => {
  const notes = "## Résultats\n\n[Heading](#r%C3%A9sultats) · [PNG](./validation.png) · [Markdown](validation.md)";
  assert.ok(sectionMarkdown("validation", "Validation", notes).endsWith(notes));
});

test("rejects missing assets, unsafe links and conversion without echoing their values", () => {
  for (const notes of [
    "![Missing](./other.png)", "![Missing][asset]\n\n[asset]: https://example.org/logo.png",
    "[Path](../validation.png)", "[Path](%2E%2e/validation.png)", "[Missing heading](#absent)",
    "[Local](blob:http://localhost/private)", "[Local](file:///private)", "[Local](//example.org/private)",
    "[Credentials](https://user:pass@example.org/private)", "[Credential][ref]\n\n[ref]: https://example.org/private?access_token=value",
    "[Signed](https://example.org/private?x-amz-signature=value)", "[Unsafe](javascript&#58;alert%281%29)",
    "<img src='./missing.png'>", "<details open>\n\nA detail\n\n</details>",
    `\`https://example.org/#view=private.${"a".repeat(64)}\``, "Broken \0 data", "Broken \ud800 data",
  ]) assert.throws(() => sectionMarkdown("validation", "Validation", notes), error =>
    error instanceof Error && !/private|value|missing\.png/i.test(error.message.replace("private Vic Jam review links", "review links")), notes);
});

test("rejects a PNG allocation outside the existing raster budget", async () => {
  const board: Board = { ...createBoard(), nodes: [
    { type: "section", id: "section", label: "Huge", x: 0, y: 0, width: 10_000, height: 10_000 },
  ] };
  await assert.rejects(() => sectionMarkdownBundle(board, "section"), /too large/);
});
