---
title: Portable board files and local recovery
tags: [board, persistence, tauri]
status: active
---

# Portable board files and local recovery

## Context

[Issue #25](https://github.com/victoryforphil/vic-jam/issues/25) gives authors an editable file to keep, share or check into a repo before cloud sharing is available. **Save** writes a point-in-time copy. Subsequent edits only update the local draft until the next Save. Anyone holding a file can read it.

## Architecture

The adapter in `app/src/board/files.ts` uses the validator supplied by the editor. Portable files contain one versioned JSON board, never local backup metadata. Browser Save starts a download. Desktop Save asks for a destination, writes a temporary file beside it, syncs and renames it. Neither native command accepts a filesystem path from the webview. Both clients limit files to 16 MiB.

Local drafts live in the browser or WebView's origin-specific storage on this device. Clearing site data or switching browser profiles, preview hostnames or ports can make drafts unavailable. The desktop and browser stores are separate. Use Save to move a board between clients or keep independent backups. Full offline sync is later work.

## Interfaces

Create one `createBoardFiles(validateBoard)` per editor session.

- `load(id?)` returns a validated draft or null. Without an ID it reads the last saved board. If the current draft is corrupt, offer `recover(id?)` and save that previous revision under a fresh board ID.
- Await `save(board)` after committing an edit. Show failures and keep the unsaved board available for manual export. Never acknowledge an autosave before its promise resolves.
- Await `download(board)` on a user action. A canceled native dialog returns false. The browser can only report that it initiated a download.
- Await `pick()` or `open(file)` and only change the displayed board on success. Cancellation returns null from `pick()`. Parse and validation errors leave the current board untouched. Opening a file whose board ID already exists locally creates a new board ID and preserves object and connector IDs.

### Agents and future MCP tools

Parse the UTF-8 JSON and reject unsupported `formatVersion` values. For version 1, select nodes by ID and traverse edges through `from` and `to`. Retain endpoint sides, route, parent links, dimensions, positions and other fields. Increment the revision when editing and validate the whole document before writing a new copy. For example, inspect a diagram without rendering it.

```sh
jq -e 'select(.formatVersion == 1) | {title, revision, nodes, edges}' diagram.vicjam.json
```

An MCP adapter can pass this same document through validation. Files carry no authorization to update a shared board.

## Trade-offs

Each successful change keeps the prior snapshot under a separate key. A tab compares the stored bytes to its last read before replacing anything. Web Locks serialize competing saves where available. Without Web Locks, sequential stale writes are detected but simultaneous writes can race. A quota failure may prevent autosave for a board smaller than the file size limit. Export a copy before reloading.

## Current status

The adapter and native commands are available for [canvas integration](https://github.com/victoryforphil/vic-jam/issues/3). [Chromium test harness after reopening a file](../verification/portable-files.png) shows the synthetic fixture with its original nodes, geometry and connector. The harness also verified competing writers and reload. Tauri file I/O has Rust tests. Verify the native dialogs on each shipping platform.
