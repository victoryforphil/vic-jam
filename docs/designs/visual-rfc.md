---
title: Visual RFC implementation plan
tags: [diagramming, collaboration, cloudflare]
status: draft
---
# Visual RFC implementation plan

## Context

The [Human Requests](../human-requests.md) set product scope. [FigJam observations](../learning/figjam/README.md), [keyboard mapping](../learning/figjam/shortcuts.md) and [candidate research](../learning/editor-options.md) inform the design. The defaults below are proposals unless the baseline says otherwise.

### Rapid stages

1. **Share a simple design.** In either shell, draw Gateway → Worker → Valid?, label POST, move Worker, save a portable JSON file and reopen it. A local file gets an author working immediately. To pass the stage, persist a board in the cloud, copy a revocable link, open it in an independent browser with no editor install and deny writes. No socket or comments required.
2. **Edit together.** Two editors in different shells can move, connect and relabel concurrently. Reconnect and compare resulting revisions. Repeat the Stage 1 viewer test with sockets disabled.
3. **Discuss the design.** Reviewers can ask a question on a shape or section, reply, resolve and revisit it after a move. Preserve the authored rationale independently of the discussion.

Run the authoring work alongside these stages as dependencies allow. Keep the MVP small. High-value follow-up: nest Validation inside the RFC, collect an image and web reference, click Validation to write dense notes, share the precise section, and export image plus rationale for a repository. No fixed release number or stage commitment for cards, symbols, agents or notes.

## Architecture

- Use one React editor and one board format in web and Tauri. Isolate camera, focus, selection, drag previews and presence from durable content. Record an entire user action as one transaction. Reuse shape geometry for hit tests, arrows and exports. The [starter](scaffold.md) exercises a demo bridge. Replace the sample surface as the board arrives.
- Persist versioned, human-readable JSON with stable IDs, section parents, world positions, labeled edges and anchors. Validate before replacing state. Preserve a previous good save. Files are a portable, editable exchange and recovery path. Full offline reconciliation is later.
- Serve both clients from a common Worker API. Check the principal and board grant before reading data. Route by opaque board ID to a SQLite-backed Durable Object. Check revision, validate operations, commit state and idempotency receipts atomically, then acknowledge. Show conflicts instead of overwriting. Keep binary assets behind the same authorization and out of socket messages. Consider private R2 for bytes when needed.
- Stage 1 read links target the latest durable revision under a revocable grant. Use a stable section ID for navigation. Fit it after load, with an authorized fallback when deleted. A section target does not restrict the board's visibility. Decide whether anonymous links are allowed before enabling them.
- Stage 2 adds [hibernatable WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), ordered deltas and snapshot recovery on gaps. Drop expired presence. Test simultaneous edits, duplicates, eviction and revoke while connected. Start with stale-write rejection and explicit rebase. Evaluate a CRDT for simultaneous rich-text editing if necessary.
- Stage 3 threads have author, anchor, replies and resolution state. For missing targets, preserve discussion and show that the anchor disappeared. Comments never gate saves, sharing or live edits.

## Interfaces

| Surface | Proposed behavior and verification |
| --- | --- |
| Board service | Create board, fetch snapshot and conditionally commit a batch with base revision and request ID. Separate viewer grants from editor grants. Validate access on every operation, asset request and socket upgrade. Test isolation, expired credentials, retry and stale revision. |
| Agents | Start with a documented read/write API and examples. Read a section with its edges, dry-run a labeled addition, commit it once and return IDs and review link. Pick CLI for scripting or MCP for agent discovery after checking client needs. Require scoped access and audit attribution. Keep JSON useful without a service. |
| Clipboard | Paste an image as a movable object and a standalone website URL as a card. Text editors keep their own clipboard behavior. Canvas object copy puts an opaque marker on the system clipboard. The source editor keeps the same-board snapshot; a validated allowlisted subset stays in the current tab or desktop window's memory for cross-board paste. Nothing reads or fetches source assets. An exact marker match is required, and destination edits use fresh IDs in one undo step. See the [user-facing limits](../../README.md). |
| Section output | Traverse the subtree once, include internal paths and title, omit incoming edges and outer objects, and render logical bounds independent of zoom. Provide PNG copy/download, standalone SVG and a deterministic graph projection with external endpoint references. |
| Notes | Select a section to open its document on the right. Persist lossless content by section ID. Keep editing focus out of canvas shortcuts. Optionally reuse the same sidebar for cards and connectors with a small nonempty indicator. Ordinary shapes remain open. |
| Repo handoff | Export one revision from the sidebar. Proposed ZIP contains `validation.md` starting with `![Validation](./validation.png)`, a blank line, then notes, plus sibling `validation.png`. Sanitize names, handle collisions and verify both files before download. Clipboard text alone cannot deliver a sibling file. Offer complete download when paste cannot supply both. No CDN. |

### Cloudflare iteration and previews

Use the [Wrangler and cf interoperability guide](https://developers.cloudflare.com/cf/wrangler/). Proposed loop: one Wrangler config and local bindings, project-local `wrangler types` and `wrangler dev`, local migration and restart tests, plus `cf cli search` and schema or dry-run inspection for resource operations. Keep remote bindings out of tests. Avoid a second config driving the same service. Check [Durable Object setup](https://developers.cloudflare.com/durable-objects/get-started/) and verify two clients against the same backend.

Build previews without secrets. A trusted default-branch workflow checks repository, head SHA and open state, validates static artifacts and publishes in a restricted environment. Reject untrusted fork heads and stale runs. Use distinct main and PR names, isolated data and a single review comment. On closure or merge, recheck state, delete the matching preview idempotently and verify removal even after races. Keep main stable. Verify access protection and actual revision before sharing any URL. The reference workflows and planning document were reviewed read-only. No private configuration is reproduced.

## Trade-offs

The staged flow prioritizes fast editing and safe sharing. Subscription terms, asset licenses, large-board latency, cross-platform clipboard behavior, identity provider, anonymous access, preview privacy, agent interfaces and concurrency in notes need explicit decisions. Re-evaluate by running the sample across both shells. Use the [delivery skill](../../.agent/skills/vic-jam-loop/SKILL.md) for review, evidence and backlog checks.

## Current Status

Initial audit on 2026-12-21: 26 issues, 38 native blocked-by relationships, zero cycles. Ready at that snapshot: #1, #2, #24 and #25. The wire contract and storage interface can progress independently of the renderer. Re-read GitHub before dispatch. Each issue contains acceptance criteria.

| Issue | Track | Direct blockers |
| --- | --- | --- |
| [#1 Choose the editor through a timed visual RFC interaction spike](https://github.com/victoryforphil/vic-jam/issues/1) | Stage 1 · decision | None |
| [#2 Define the versioned board document and atomic edit commands](https://github.com/victoryforphil/vic-jam/issues/2) | Stage 1 | None |
| [#3 Open a shared whiteboard canvas in Tauri and the browser](https://github.com/victoryforphil/vic-jam/issues/3) | Stage 1 | #1, #2, #25 |
| [#4 Match FigJam shortcuts, toolbar order and focus behavior](https://github.com/victoryforphil/vic-jam/issues/4) | Stage 1 baseline · extend with each tool | #3 |
| [#5 Create and label boxes without a tool switch](https://github.com/victoryforphil/vic-jam/issues/5) | Stage 1 | #3 |
| [#6 Keep labeled arrow endpoints attached through edits](https://github.com/victoryforphil/vic-jam/issues/6) | Stage 1 | #5 |
| [#7 Extend a diagram from a shape handle or the keyboard](https://github.com/victoryforphil/vic-jam/issues/7) | Stage 1 | #6 |
| [#8 Persist boards behind a Cloudflare Worker and board Durable Objects](https://github.com/victoryforphil/vic-jam/issues/8) | Stage 1 | #2 |
| [#9 Share a saved RFC by revocable link without multiplayer](https://github.com/victoryforphil/vic-jam/issues/9) | Stage 1 · collaboration priority 1 | #3, #8 |
| [#10 Prove the minimal author-to-reviewer RFC workflow](https://github.com/victoryforphil/vic-jam/issues/10) | Stage 1 · exit check | #4, #7, #9 |
| [#11 Synchronize live edits and presence across web and Tauri](https://github.com/victoryforphil/vic-jam/issues/11) | Stage 2 · collaboration priority 2 | #10 |
| [#12 Review visual RFCs with anchored comment threads](https://github.com/victoryforphil/vic-jam/issues/12) | Stage 3 · collaboration priority 3 | #11 |
| [#13 Browse and search a broad shape and architecture symbol palette](https://github.com/victoryforphil/vic-jam/issues/13) | Core authoring · stage open | #7 |
| [#14 Organize a diagram with movable nested sections](https://github.com/victoryforphil/vic-jam/issues/14) | Core authoring · stage open | #6 |
| [#15 Copy a stable direct link to any nested section](https://github.com/victoryforphil/vic-jam/issues/15) | Core sharing extension · stage open | #9, #14 |
| [#16 Copy or save a nested section as a PNG in one action](https://github.com/victoryforphil/vic-jam/issues/16) | Core export · stage open | #14 |
| [#17 Export portable SVG for diagrams and sections](https://github.com/victoryforphil/vic-jam/issues/17) | Core export · stage open | #14 |
| [#18 Export a documented, machine-readable RFC graph](https://github.com/victoryforphil/vic-jam/issues/18) | Core data · stage open | #2, #14 |
| [#19 Paste images into boards and preserve them for reviewers](https://github.com/victoryforphil/vic-jam/issues/19) | Core references · stage open | #5, #8, #9 |
| [#20 Turn pasted website URLs into openable preview cards](https://github.com/victoryforphil/vic-jam/issues/20) | Core references · stage open | #5, #8, #9 |
| [#21 Give agents scoped board reads and validated diagram edits](https://github.com/victoryforphil/vic-jam/issues/21) | Core agents · stage open | #8, #9, #18 |
| [#22 Edit each section’s Markdown notes in a rich sidebar](https://github.com/victoryforphil/vic-jam/issues/22) | Core visual RFC · stage open | #8, #14 |
| [#23 Export a section image and notes as repo-ready Markdown in one action](https://github.com/victoryforphil/vic-jam/issues/23) | Core visual RFC · stage open | #16, #22 |
| [#24 Publish stable main and isolated PR previews with reliable cleanup](https://github.com/victoryforphil/vic-jam/issues/24) | Delivery · independent | None |
| [#25 Save local boards safely and exchange portable files](https://github.com/victoryforphil/vic-jam/issues/25) | Stage 1 · local usability | None |
| [#46 Reopen earlier local drafts by identity](https://github.com/victoryforphil/vic-jam/issues/46) | Stage 1 · local usability | #3, #25 |
| [#26 Support full offline editing and later reconciliation](https://github.com/victoryforphil/vic-jam/issues/26) | Later · after shared editing | #11, #25 |

### Field feedback

Consult [Product feedback](../feedback.md) before each generation. After the current batch and #3, prioritize a single Instrument UI migration before resuming unrelated issues. Use Instrument Button, Toolbar, StatusBar, typography and theme tokens throughout the shell. Reserve custom controls for canvas hit targets and geometry. Include #34 in the same migration. Verify the grid during pan and zoom in both appearances. Keep the working board and storage keys intact. Persist formatting in the board model, including on connector labels. Each issue separates the request from proposed verification.

- [#31 Custom colors](https://github.com/victoryforphil/vic-jam/issues/31)
- [#56 Official Instrument UI ColorPicker](https://github.com/victoryforphil/vic-jam/issues/56) builds on #31 and #32. Sync the [fields registry item and form styles](instrument-color-picker.md). Keep previews temporary and commit the chosen color in one undo step.
- [#32 Approved Instrument UI migration](https://github.com/victoryforphil/vic-jam/issues/32)
- [#55 Compact toolbar](https://github.com/victoryforphil/vic-jam/issues/55) builds on #32. Select the [layout](../verification/compact-toolbar.md) in React, not in user preferences. Keep tool options out of the document.
- [#33 Context-sensitive menus](https://github.com/victoryforphil/vic-jam/issues/33)
- [#34 Dark mode](https://github.com/victoryforphil/vic-jam/issues/34)
- [#50 Neutral charcoal and gray](https://github.com/victoryforphil/vic-jam/issues/50) refines #34. Check grid visibility across zoom levels and preserve authored colors.
- [#37 Consistent rich text across canvas elements](https://github.com/victoryforphil/vic-jam/issues/37)
- [#45 Document settings and personal preferences](https://github.com/victoryforphil/vic-jam/issues/45) uses the shared Instrument UI shell and local appearance preference.
- [#48 Font families and sizes](https://github.com/victoryforphil/vic-jam/issues/48) follows #32. Apply the same choices to rich runs in #37. See the [source and evidence limits](../learning/figjam/README.md#typography-reference).
