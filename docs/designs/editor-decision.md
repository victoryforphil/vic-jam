---
title: Integrated RFC diagram editor
tags: [editor, decision, web, tauri]
status: active
---
# Integrated RFC diagram editor

## Context

[Issue #1](https://github.com/victoryforphil/vic-jam/issues/1) asks whether a library improves the core interaction. **Use original React controls, HTML label editors and SVG geometry inside Vic Jam.** The deciding factor was managing creation, focus and undo in one transaction. Both measured renderers handled this small diagram comfortably.

See the [comparison](../learning/editor-options.md) for licensing and the [FigJam study](../learning/figjam/README.md) for gestures. React Flow's MIT core remains a viable fallback. tldraw's production and downstream license-key requirements need separate review for this GPL repository, so it was evaluated from documentation only. No SDK or restricted examples are shipped.

## Architecture

The [board document](board-format.md) owns positions, labels, identities and endpoint sides. The editor owns camera and active gesture. Preview mouse motion locally, commit an edit batch on release and save the resulting board with the [file adapter](portable-files.md). Use the same model for later cloud and agent commands. Preserve a single user-visible action when adding a connected node. Keep transient highlights out of file output.

## Interfaces

On 2026-12-21 two disposable production builds ran in headless Chromium on Linux, Intel i9-10850K, 1340 × 820. In each, position three 168 × 96 nodes from x=246 at 264-unit intervals at y=272. Connect Gateway to Worker to Storage. Drag Worker with 80 pointer moves at each zoom. Sample elapsed time from event timestamp to the second animation-frame callback. Count consecutive frame intervals above 25 ms. This bounds presentation timing approximately. It does not measure display scanout or predict large-board performance.

| Trial | 100% p95 | 50% p95 | Intervals over 25 ms |
| --- | ---: | ---: | ---: |
| Integrated prototype | 31.6 ms | 31.7 ms | 0 of 158 |
| React Flow 13.1.0, controlled nodes, step edges | 32.7 ms | 32.5 ms | 0 of 158 |

The small differences do not establish a performance winner. The React Flow trial used a drop handler to add a fourth [node and edge](../verification/drop.png). Its default node had no focused text input. Inline editing, keyboard extension, history, file mapping and section membership require extra integration. These are trial gaps, not limits on the library.

The custom trial used R, click, type Gateway, Ctrl+Enter, type Worker, then a handle drag and [decision choice](../verification/decision.png). Ten more keyboard extensions produced ten distinct labels and ten additional edges with no missing characters or accidental self-loops. Undo removed the label and then its connected creation. A separate run moved Worker, labeled the line POST, downloaded JSON, reloaded and [opened the file](../verification/reopened.png). A hidden Linux Tauri WebView with an isolated profile created Gateway → Worker using the same editor and reported one edge and a successful local save via a temporary test command.

## Trade-offs

Owning pointer capture, zoom transforms, hit targets, accessible keyboard navigation, snapping and routing adds work. Test reconnect and cancellation at multiple zooms before calling the connectors complete. Nested movement, image paste, graph export, SVG, sharing, multiplayer and agent access remain unmeasured in both trials. Compare the completed workflows with the same fixture as they land. macOS runtime, native file dialogs and large-board latency were not measured.

## Current Status

[The shipping canvas](https://github.com/victoryforphil/vic-jam/pull/41) uses the original editor with the shared model. [The Instrument UI migration](https://github.com/victoryforphil/vic-jam/pull/43) applies the approved comparison to the editor. Instrument Button, Toolbar, StatusBar, icons and type tokens cover the file bar, formatting, drawing, zoom, history and status. Custom SVG paths and pointer targets preserve direct manipulation. The diagram keeps native text inputs for selection, input methods and platform editing. Secondary tool icons use Lucide where the installed set lacks a matching symbol. No changes to installed registry files are required.

Controls follow the local appearance: light mode uses light toolbars, menus, dialogs and sidebars, while night mode retains dark controls. This supersedes the original dark-control comparison ([controls follow the appearance](../feedback.md#2026-12-21--f16-controls-follow-the-appearance)). Keep the grid aligned to board coordinates, skipping alternate lines at small scales. Keep dot size in screen pixels. Determine label contrast from the authored fill. Never serialize the local theme. The [visual checks](../../README.md) use the same synthetic fixture across Chrome and Tauri. A repeat of the three-node drag trial measured 31.3 ms and 31.4 ms p95 at 100% and 50% zoom, respectively, with zero of 158 intervals above 25 ms. This measures a small fixture only.

Revisit React Flow if repeated tests on a 500-node board exceed 50 ms p95 after profiling, if focus or input loss persists, or if correct routing and accessible traversal prove costly. Reproduce with the same fixture and editor features before switching.
