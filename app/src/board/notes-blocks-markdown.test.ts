import assert from "node:assert/strict";
import { test } from "node:test";
import { blockMarkdown } from "./notes-blocks-markdown.ts";

test("BlockNote accepts delimiter changes but detects changes to Markdown content", () => {
  assert.equal(blockMarkdown("- Parent\n  - Child\n"), blockMarkdown("* Parent\n  * Child\n"));
  assert.equal(blockMarkdown("| A | B |\n| --- | --- |\n| a | b |\n"), blockMarkdown("| A   | B   |\n| ----- | ----- |\n| a   | b   |\n"));
  assert.notEqual(blockMarkdown("- Parent\n  - Child\n"), blockMarkdown("- Parent\n- Child\n"));
  assert.notEqual(blockMarkdown("```ts\nline();\n\nnext();\n```\n"), blockMarkdown("```ts\nline();\nnext();\n```\n"));
  assert.notEqual(blockMarkdown("one  \ntwo\n"), blockMarkdown("one\ntwo\n"));
});

test("HTML, image embeds, and unsupported links stay in Markdown source", () => {
  assert.equal(blockMarkdown("<!-- private note -->"), undefined);
  assert.equal(blockMarkdown("![diagram](./diagram.png)"), undefined);
  assert.equal(blockMarkdown("[read more](./related.md)"), undefined);
  assert.notEqual(blockMarkdown("[read more](https://example.org/rfc)"), undefined);
  assert.notEqual(blockMarkdown("```html\n<section>Literal code</section>\n```"), undefined);
});
