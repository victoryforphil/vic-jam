---
title: Section notes
tags: [notes, markdown, editor]
status: active
---

# Section notes

## Context

[Issue #22](https://github.com/victoryforphil/vic-jam/issues/22) keeps dense rationale beside its diagram. Each section owns one Markdown document. Notes are authored content and separate from review threads.

## Architecture

The Markdown source is the document. `notes` on a section holds the exact string, including line endings and trailing spaces. The sidebar edits that string in CodeMirror and paints headings, lists, tasks, tables, links and code over it. Marks reappear at the caret. Nothing parses to another format and writes back, so an edit changes only the characters the author touched.

- [notes-markdown.ts](../../app/src/board/notes-markdown.ts) holds the parser setup and editing commands. It runs without a DOM.
- [notes-preview.ts](../../app/src/board/notes-preview.ts) renders. It creates a fixed set of elements and never inserts author HTML or loads images.
- [notes-editor.tsx](../../app/src/board/notes-editor.tsx) (Markdown source) and [notes-blocks.tsx](../../app/src/board/notes-blocks.tsx) (live Notes) are loaded on demand. If either chunk fails, the sidebar immediately offers a built-in Markdown textarea using the same draft writer, or read-only text for reviewers. **Reload to retry** is manual and requires edits to be saved first; it does not clear local data.

Typing reaches the board in bursts of up to 400 ms and immediately on blur, section switch, Save and close. Canvas undo leaves notes alone. The sidebar keeps undo, caret and scroll for the 12 most recent sections until the page reloads. Restoring a deleted section restores its notes.

A stale tab cannot overwrite newer notes. It shows **Not saved** and offers **Keep mine as a new draft**, which leaves the other version in place. Published notes follow the [board service](board-service.md) rules: only the owner writes, a stale revision returns 409, and a review link opens notes read-only.

Only `http` and `https` links without credentials open. Authors use Ctrl/⌘-click or Ctrl/⌘ + Enter. Reviewers click. Desktop opens the system browser through a command that checks the URL again.

## Trade-offs

[fixtures/notes.md](../../app/test/fixtures/notes.md) went through one import and export in each candidate on 2026-12-21. Sizes are minified JavaScript with gzip in parentheses, excluding React.

| Candidate | Result on the fixture | Size |
| --- | --- | --- |
| BlockNote 0.58 | Dropped column alignment and the link title. Split one link into three. Broke the reference link. Turned `<details>` into a bullet. A second pass changed the text again. | 1,056 kB (330 kB) initial |
| prosemirror-markdown 1.14 | Collapsed the table into one paragraph and escaped task boxes. Rewrote the heading, fence and reference styles. | Not measured |
| CodeMirror source with rendering | Identical bytes, also with CRLF | 339 kB (112 kB), loaded on demand |

Labels already use ProseMirror for short styled runs. That model has no Markdown source to preserve, so the two editors stay separate.

Known gaps: a table shows its source while the caret is inside it. Tables inside quotes or lists, HTML, footnotes and link definitions always show as source. Images show their alt text. Pasted rich text arrives as plain text. Browser storage limits apply to boards with very large notes.

## Notes on other objects

Cards and connectors can use the same model later: an optional `notes` string on the object, the same sidebar keyed by object ID, and a small icon at the card corner or beside the line label when notes exist. The panel needs only an ID, a label and the source. Enabling a type means allowing the field in `validateBoard`, placing its icon and carrying its notes through canvas undo. Older strict readers reject the field on types they don't expect. Ordinary shapes remain undecided.

## Current status

Sections only. [Graph JSON](graph-export.md) and SVG exports leave notes out; **Save** and review links include them.

## Repository export

[Issue #23](https://github.com/victoryforphil/vic-jam/issues/23) adds **Export ZIP**. The click captures the current board, including any buffered notes. The shared section renderer uses the authored frame at 1× against white, with descendants and internal edges only. Both files use a portable basename, with numeric suffixes for same-board title collisions. Repeated exports of one section intentionally use the same names; extract each ZIP separately. Web downloads the ZIP and desktop saves it through the native file dialog.

The Markdown starts with its sibling image, then appends the original notes without reserialization. Export checks GFM destinations before generating the PNG. Links may target public HTTP(S) URLs, a heading in these notes, or a sibling file in the ZIP. Notes images must refer to the bundled PNG. Unbundled paths, unsafe URLs, detected credentials and HTML outside simple disclosure and line-break markup stop the export; nothing is fetched to verify an external URL. Missing board images also stop the whole export. Source notes are never rewritten.
