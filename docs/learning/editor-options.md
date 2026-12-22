# Editor and notes options

Research snapshot, 2026-12-21. These are capability findings and proposed tests. See [#1](https://github.com/victoryforphil/vic-jam/issues/1) for the measured decision.

**First trial** — Try an integrated React/SVG interaction layer for the compact box-and-arrow loop against React Flow. Prefer React Flow if its existing hit testing and edge gestures match the reference without fighting focus, keyboard or export semantics. A custom solution must earn the extra work of selection, accessibility, coordinate transforms and routing. Use tldraw as a canvas reference pending licensing review.

| Workflow | React Flow | tldraw | Original integrated approach |
| --- | --- | --- | --- |
| Quick chain and labeling | [Drop-to-create example](https://reactflow.dev/examples/nodes/add-node-on-edge-drop) supplies a starting gesture. Add click extension, chooser, focus and atomic undo. | [Shape tools](https://tldraw.dev/sdk-features/default-shapes) and arrows provide a canvas. Adapt shortcuts, handles and focus. | Explicit pointer and text states, SVG paths, editable HTML overlay. Own hit testing, snapping, cancellation, undo and IME. |
| Symbols and sections | Custom nodes plus [parent-relative subflows](https://reactflow.dev/learn/layouting/sub-flows). Define reparent, cross-edge and clipping rules. | [Frames](https://tldraw.dev/sdk-features/frame-shape) and custom shapes. Verify nested motion and clipping. | Stable IDs and geometry make it possible to move descendants once. Implement spatial queries and cycle checks. |
| Images and URLs | Supply paste handlers, nodes and asset storage. | [Clipboard](https://tldraw.dev/sdk-features/clipboard) and [assets](https://tldraw.dev/sdk-features/assets) give a head start. | Implement safe clipboard routing, durable references, thumbnail decoding and metadata policy. All paths need authorized storage. |
| SVG, PNG and data | [Image download](https://reactflow.dev/examples/misc/download-image) and [serialization](https://reactflow.dev/examples/interaction/save-and-restore) are useful starting points. DOM capture alone does not guarantee portable vector text. | [Image export](https://tldraw.dev/sdk-features/image-export) supports vector and raster output. Verify fonts and custom shapes. Map records to the portable graph. | Reuse geometry for SVG and rasterize a sanitized snapshot for PNG. Own text measurement, fonts and asset fidelity. |
| Sharing and multiplayer | [Multiplayer guidance](https://reactflow.dev/learn/advanced-use/multiplayer) shows integration choices. Supply persistence, grants and a transport. | [Sync](https://tldraw.dev/docs/sync) documents a Durable Object per room with SQLite and WebSockets. Still need viewer links, auth and revocation. | Build conditional writes first, sequenced operations later. Highest conflict and recovery burden. |
| Agents | Adapt nodes and edges, leave viewport local. | Translate shape records and bindings, exclude session state. | Native board records match agent operations directly. All approaches need validation, IDs and revision checks. |
| Licensing | [MIT core](https://github.com/xyflow/xyflow). Check individual Pro examples before reuse. | [Production key and separate terms](https://tldraw.dev/community/license) apply, including downstream production use. Confirm compatibility before adopting. | Write original code under repo terms. Track icon and font rights separately. |

Use one synthetic RFC at 50% and 100% on web and Tauri. Count dropped frames and p95 input-to-paint, lost first characters, unintended edges and actions per new node. Repeat ten keyboard extensions and cancel a dragged endpoint. Reconnect across a nested boundary, paste an image and compare exported geometry and reloaded IDs. Revisit the implementation if interaction delays exceed a proposed 50 ms p95, accessible traversal fails or new shapes lose focus. Record hardware and any tests skipped.

## Section notes

Decided in [Section notes](../designs/section-notes.md) after running the fixture through BlockNote. The original research follows.

[BlockNote](https://www.blocknotejs.org/) is a candidate. Its [format guide](https://www.blocknotejs.org/docs/foundations/supported-formats) distinguishes lossless block JSON from lossy Markdown import and export. Keep the source document and imported Markdown intact. Serialize a copy for export. Compare a Markdown-first editor with preview if source fidelity or bundle cost wins. Review the licenses of actual dependencies before adoption.

Use a fixture with headings, nested ordered and unordered lists, an escaped link, fenced code with a language and a table with escaped pipes. Reopen and switch sections, export twice and inspect actual GitHub-rendered Markdown and the relative image in a clean checkout. Report unsupported constructs before export. No rendering fidelity result is claimed here.
