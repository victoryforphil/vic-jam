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

### New drawing titles

New drawings start with an editable title such as **Santa Cruz Heron**. The shared board factory chooses one municipality and one animal; the title is saved even on a blank local draft. Reloading, opening an existing draft or importing a file uses the stored title, including `Untitled`. Renaming changes the same board field that portable export writes.

The [bundled city list](../../app/src/board/california-cities.ts) has **483 unique incorporated cities and towns**, matching the California Department of Finance’s [2026 E-1 release](https://dof.ca.gov/media/docs/forecasting/Demographics/estimates/E-1_2026_Press_Release.pdf#page=2) (148 gaining population, 333 losing and two unchanged). It comes from the City column of `Table1-CityTotalPop2026` in the official [E-1 city rankings workbook](https://dof.ca.gov/media/docs/forecasting/Demographics/estimates-e1/RankCities_2026.xlsx) (January 1, 2026 estimates, released May 1, 2026, retrieved December 22, 2026). Take the 483 numerically ranked rows and sort by name, retaining the workbook’s spellings, accents and punctuation. Mountain House is included; unincorporated places and CDPs are not ranked in this table. The [Secretary of State’s 2026 roster](https://admin.cdn.sos.ca.gov/ca-roster/2026/cities-towns.pdf) provides a secondary reference. The [30 animals](../../app/src/board/drawing-title.ts) and the municipality list are bundled; generating a title needs no network.

### Reopen a local board

[Drafts](https://github.com/victoryforphil/vic-jam/issues/46) beside Open lists saved boards in this profile. Use Tab to choose a row, Enter to open it or Escape to cancel. A stable local number distinguishes duplicate titles. The current board and unreadable records are disabled. Reopening preserves the original board identity, including the ability to revoke an existing review link from the owner profile.

Earlier versions stored boards without a directory. On first use the adapter checks storage **key names** for the exact `vic-jam:board:` prefix and records just those IDs in `vic-jam:drafts:v1`. Subsequent lists use the index. The list reads only current board records and never reads sharing credentials, backups or unrelated values. Draft numbers reflect index order, so legacy numbers do not imply creation dates.

Listing reads validated titles and revisions without changing the tab’s last-seen bytes. Switching waits for the current save, validates the selected record again and updates the last-board pointer before replacing the editor state. A stale tab, damaged target or failed storage write leaves the current board open. Keep a portable backup before reloading after a conflict.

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
