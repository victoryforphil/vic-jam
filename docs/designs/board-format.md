---
title: Portable board format
tags: [board, json, agents]
status: active
---
# Portable board format

## Context

The desktop app, browser, and future agents need one editable graph. A file contains the full board at a revision. The viewer supplies its own camera, zoom, selection, cursors, and undo history. The [TypeScript model](../../app/src/board/model.ts) has no editor or storage dependency.

## Architecture

Version 1 uses UTF-8 JSON. This complete synthetic example is equivalent to the round-trip fixture in the [model tests](../../app/src/board/model.test.ts).

```json
{
  "formatVersion": 1,
  "id": "request-path",
  "title": "RFC",
  "revision": 1,
  "nodes": [
    { "id": "gateway", "type": "box", "x": -64, "y": 50, "width": 120, "height": 90, "label": "Gateway" },
    { "id": "worker", "type": "box", "x": 180, "y": 50, "width": 120, "height": 90, "label": "Worker", "fill": "#d8f6ef" }
  ],
  "edges": [
    { "id": "post", "from": "gateway", "to": "worker", "fromSide": "right", "toSide": "left", "route": "bent", "label": "POST" }
  ]
}
```

- Board IDs are stable nonblank strings. Node and edge IDs share one namespace within the board. Array order survives save, reopen and publish. The editor paints nodes back to front in array order within each band: section backgrounds (by depth) and foreground shapes. Layer commands permute sibling node slots within the same band without changing section ownership. Arrows remain between those bands and yarn remains pinned on top; connectors retain their own order.
- Coordinates are finite, absolute board units measured from each object's top left. Width and height must be positive. A node can be a `box`, `diamond`, `ellipse`, `image`, `link`, `section`, [`symbol`](#symbols), [`path`](#pen-paths), `drawing`, [`code`](#code-panels), [`table`](#tables), [`note`](#floating-notes) or [`text`](#standalone-text). Only an `image` requires and accepts `assetId`, the 64 lowercase hex characters of the stored PNG’s SHA-256 digest. Image nodes embed no bytes, URLs or grants. Local images live in IndexedDB so undo, previous drafts and same-profile copies can resolve the same bytes. Use a [review link](board-service.md#images) for another profile. An `image` may set `framed` to `true` to appear on a card. Optional fields are a `fill` color string and a `parentId` naming an existing section. Section ancestry must be acyclic.
- A `link` keeps its HTTP(S) URL without credentials in `label`. Optional `preview` holds plain `title` (160 characters), `description` (320) and a base64 JPEG `image` data URL (up to 65,536 characters). Never load remote images on open. Older strict readers reject link nodes. A [Notion card](notion.md) uses the same `link` type but carries `label: "Notion page"`, a `notion` object with `mode` (`title`, `subtitle`, `excerpt` or `full`) and optional opaque `ref`, and no `preview`.
- Each directed edge has two endpoints. A string in `from` or `to` names an existing node and requires the matching `fromSide` or `toSide` (`top`, `right`, `bottom` or `left`). The two ends cannot name the same node. An endpoint can instead be a finite `{ "x": 120, "y": -35 }` board-space point, without a side or pin. It stays there when an object moves or resizes, unless its line, section or group [travels with it](#free-line-ends). Node-to-node edges are unchanged; older strict readers reject point endpoints. The route is `straight`, `bent` or [`yarn`](#yarn). Derive the path from current bounds so edits keep node endpoints attached. Multi-node feedback paths are valid.
- Labels and title are plain text. Treat imported text and fill values as untrusted when rendering or exporting. Preserve Unicode, whitespace and empty labels.

Node and edge labels may also have a `marks` array, for example `["Bold", "Italic"]`. Use unique values from `Bold`, `Italic`, `Underline`, `Strikethrough` and `Uppercase`. These affect the whole label. Uppercase changes display only. Remove all styles with an empty array. Writers omit empty marks and read existing unstyled version 1 documents unchanged. Older strict readers reject files containing this optional field. Keep the original text intact for search, agents and exports. Theme preferences are local and never enter the document.

## Interfaces

Call `validateBoard(JSON.parse(source))` before changing the active document. The result is a normalized, independent object. Report errors and retain the current board on failure. Unknown versions or fields fail explicitly to avoid losing content during a save. Generate new boards with `createBoard(title?, id?)`.

An agent can read the document, locate an edge by endpoint ID, and propose one conditional batch. Given the fixture above, this batch moves Worker and updates the label on its incoming arrow.

```json
{
  "baseRevision": 1,
  "edits": [
    { "type": "move", "id": "worker", "x": 200, "y": 120 },
    { "type": "label", "id": "post", "label": "POST /jobs" }
  ]
}
```

Use `applyBatch(board, batch)` in a trusted caller. The typed edit union also supports `create` with a node, `connect` with an edge, `updateNode` and `updateEdge` with an ID and patch, `title` with a string, and `delete` with an ID. Deleting a node removes its incident edges. Deleting a section promotes its direct children to the enclosing section or root. Move a section and its descendants with one absolute move per affected node in one batch.

### Section membership

`parentId` names the immediate container. Never infer membership on load. Drawing, dropping or resizing uses the full rectangle, including shared boundaries. A partial overlap is outside. Prefer the deepest enclosing section, then the last in array order at the same depth. A section cannot drop into its own subtree.

Drawing a frame encloses fully covered siblings. Resizing within the same parent captures covered siblings and promotes children that no longer fit. Moving changes only the moving roots' membership, not objects along the path. Selected descendants of a moving section move once with that section, retaining their offsets and IDs. Logical section bounds include descendants and internal route bends, not crossing edges or camera state. A free endpoint is inside the section if its world position lies within the frame, including its boundary.

### Free line ends

A line is inside a section when both ends are inside: attached to the section or its contents, or free within the frame. Copy, **Delete Section + Content**, the item count in the menu, and PNG and SVG export use this rule. The graph export also lists lines that cross the frame.

A move works on each end. A selected line takes its own free ends. A moving section takes the free ends inside its frame, and an attached end stays with its node. A move writes the new points with `updateEdge` in the same batch as the nodes, so it is one undo step.

### Section notes

A `section` may carry `notes`, a nonempty Markdown string. Preserve it byte for byte, including CRLF and trailing spaces. Writers omit the field when notes are empty. Edit with `updateNode` and a `notes` patch, or an empty string to clear. A [floating note](#floating-notes) follows the same rules. Other node types reject the field. Treat the content as untrusted: never render its HTML or fetch its images without asking. Older strict readers reject files with notes. See [Section notes](section-notes.md). A section can carry `notion: { ref }` instead, never alongside `notes`. The reference does not grant access and does not include the document or the device-private Markdown draft.

### Floating notes

A `note` node is one Markdown document that stands on the board. Its `notes` string is the only copy of the text and follows the rules above. The title is the first line that has words, so `label` stays empty and the node rejects fill and label formatting.

- **View.** `view` is `icon`, `title` or `document`. An absent `view` reads as `title`, and writers always store it. An icon is 40 × 40 units. A title is 40 units high and at least 96 wide. A document is at least 200 × 120. The validator corrects other sizes.
- **Document size.** While an icon or title shows, `document: { width, height }` keeps the size of the document. A switch back restores it. The field is not legal in the document view.
- **Pin.** `pinnedTo` names the node that the note moves with. It cannot name a missing node, another note or a [movable label](#movable-shape-labels). It never changes `parentId` or `groupId`.
- **Host removal.** A `delete` edit on the host clears `pinnedTo` and keeps the note, its text and its place. Undo restores the pin.
- **Moves.** A `move` edit changes one node. The editor sends one batch that moves the host and its pinned notes. Other clients must do the same.
- **Older builds** reject a whole board that contains a note, so they cannot drop one silently. Deploy the Worker before a new client saves notes to the cloud.

## Trade-offs

Every successful batch advances the nonnegative safe integer revision once. The caller keeps the old document until the entire batch passes. A stale retry fails without adding duplicates. Read the latest revision before deciding whether to reapply intent. `undoBatch(current, previous)` restores a trusted immediate predecessor as a new revision, leaving stale writes invalid. For example, grouping a new node and arrow into one batch makes them one undo step.

## Current status

Version 1 validates documents and applies typed local edits. Storage and user interface work are separate. Any future network or MCP adapter must authorize the board and validate incoming commands before calling the model. The service must compare revisions and persist atomically. No public agent endpoint is introduced here.

## Symbols

A `symbol` node requires `symbol`, the permanent ID of an asset in the [shape library](../../assets/shapes/README.md). Other types reject the field.

```json
{ "id": "orders", "type": "symbol", "symbol": "cylinder", "label": "Orders", "fill": "#d8f3dc",
  "x": 0, "y": 0, "width": 168, "height": 96 }
```

An ID is up to 64 lowercase letters, digits and hyphens. Readers must accept and keep IDs they do not know. Vic Jam draws those as a dashed box holding the label, or the ID when the label is empty. Symbol nodes reference bundled artwork rather than embedding it.

Connectors meet the asset's own anchor on each side, or the side midpoint for an unknown ID. Yarn pins stay fractions of the node's box. Rectangle, ellipse and decision remain `box`, `ellipse` and `diamond`. Older strict readers reject symbol nodes.

## Pen paths

A `path` node requires `path.points`: 2–2,000 ordered anchors with finite `x` and `y` and optional `in` and `out` handles of the same shape. Positions are fractions of the node box, measured from its top left. Handles can extend outside that box. `path.closed: true` joins the last anchor to the first; omit `closed` for an open path. A segment is straight when both its outgoing and incoming handles are absent. Otherwise use a cubic Bézier with either missing handle at its anchor. See [paths.ts](../../app/src/board/paths.ts) for conversion to board units and SVG.

Optional `stroke` is a six-digit hex color; omit it for the default outline. The stroke is 2.5 board units wide. Only closed paths use `fill`; an omitted fill is transparent. Geometry travels as numbers, never imported SVG markup.

## Shape appearance

An optional `appearance` record contains only authored overrides. Older files keep their fill, stroke and defaults without a rewrite. `opacity` (0–100, default 100) composites the whole object including its label; it does not move or hide handles or connectors. `background` is `none`, `solid` or `hatch`; `backgroundColor` is `#RRGGBB`, falling back to the prior fill. `backgroundAlpha` is a separate 0–100 percentage. Open Pen paths do not accept background fields. `frame` is `none`, `solid`, `dashed` or `dotted`; `frameColor` is `#RRGGBB` and `frameWidth` is 1–16 board units. None hides the paint but keeps its color, alpha and weight for later. These fields are available on native shapes, text, Pen outlines and compatible library artwork. Icons, unknown symbols and custom drawing instances support object opacity only. Compatible vector parts keep their overrides when captured into a custom drawing.

## Standalone text

A `text` node uses `label`, the existing canvas typography and rich runs, and optional line `blocks`. It never stores or interprets HTML. It needs a nonblank label of at most 16,384 UTF-16 code units and positive geometry. `width` controls wrapping and `height` stores the measured layout. New placements without committed text are never saved. Text has no background or frame by default and uses `appearance` for paint rather than the legacy `fill` field. Eligible cross-board clipboard copies retain the text, geometry, structure and safe formatting; the existing policy removes link destinations and omits standalone text boxes containing raw references or access codes.

### Text structure

The editor is a rich editor with Markdown typing shortcuts, not a Markdown document. `label` stays the exact visible text, one line per `\n`, with no `#`, `-` or `>` markers in it, so agents, the CLI, MCP and the graph read ordinary text. A line is a paragraph unless the optional `blocks` array names it:

```json
{ "label": "Plan\nfirst\nnested", "blocks": [
  { "line": 0, "type": "heading", "level": 1 },
  { "line": 1, "type": "bullet", "level": 0 },
  { "line": 2, "type": "bullet", "level": 1 } ] }
```

`type` is `heading` (`level` 1–3), `bullet`, `number` or `task` (`level` is the nesting depth, 0–3, and numbers are counted on display) or `quote` (no `level`). A finished task also has `"checked": true`. A task without `checked` is unchecked, and no other type takes it. Entries have unique, increasing `line` values that exist in the label, and each text box takes at most 1,000 lines. Inline emphasis stays in `runs` (bold, italic, strikethrough, code and safe links). A heading scales default and explicit run sizes by 1.6, 1.3 and 1.12. Only standalone `text` nodes may have `blocks`; boxes, cards, connector labels and section titles stay compact and take inline formatting and the typeface only. Malformed records reject the whole file or edit batch.

A plain `label` edit replaces text and clears `runs` and `blocks` together. To keep structure while changing text, send `updateNode` with `label`, `runs` and `blocks` in one patch. Old boards and boxes without `blocks` render exactly as before. Older strict readers reject a file containing `blocks`, as they do other new fields; keep the original file when moving between generations. Graph v1 nodes carry `blocks` for text boxes so an agent sees the same structure.

Typing `# `, `## `, `### `, `- `, `* `, `1. ` or `> ` at the start of a line converts it. Typing `[ ] ` or `[x] ` at the start of a bullet, so `- [ ] ` in full, makes it a task. A checkbox toggles on the board with one undo step, and with **Ctrl/⌘+Alt+Enter** for the selected lines while editing. Read-only views show the state and cannot change it. Cloud boards need a service built from this format before they accept tasks. `Tab` and `Shift+Tab` nest list items and `Enter` continues a list; an empty item ends it. Typing the closing mark of `**bold**`, `*italic*`, `_italic_`, `~~strike~~`, `` `code` `` or `[text](https://url)` formats the text, and undo restores the characters. Pasted Markdown with the same syntax converts; **Ctrl/⌘+Shift+V** pastes it literally. A backslash keeps a marker literal. A new task from `Enter` is unchecked, and Markdown writes tasks as `- [ ]` and `- [x]`. Copying a selection inside the box writes Markdown when it has structure or formatting, and plain text otherwise. Copying whole text boxes on the canvas keeps the opaque editable canvas payload as `text/plain` and adds the words as `text/markdown`. Raw HTML, images, tables, fenced code and reference links are not interpreted. They stay as literal text.

Shading uses `appearance`: `background` `solid` with `backgroundColor` and a low `backgroundAlpha` is the subtle shade, `hatch` is available, and `none` removes it while keeping the authored color. The **Shade** button applies a slate tint at 18 % that reads on both papers. The tint is authored, never rewritten when the theme changes.

Both additions keep `formatVersion: 1`. Strict older clients reject documents with an `appearance` field or a `text` node instead of silently dropping the content. Use a current app and Worker to read and edit those documents. Existing files without the new fields still open unchanged.

## Groups

Nodes with the same optional `groupId` are selected and moved together. Membership is flat and independent of `parentId` and paint order. Group and ungroup change only `groupId`, not the nodes or their connectors. Edges are not group members. When a whole group moves, is copied or is deleted, it takes each line whose ends are all on its members or free inside its bounds. If a member is deleted, the remaining nodes keep their IDs and membership. Older strict readers reject `groupId` and Pen paths.

A corner drag scales two or more selected nodes about the opposite corner, which never moves. Free ends that travel with the selection scale too. The first item to reach its minimum size, or the room that its label needs, stops that axis for the whole selection. Text keeps its font size, so its height stops the drag only where it would meet the next item. A selection with an image, a drawing or a square symbol keeps its proportions.

### Movable shape labels

A shape label lives in one of two places. A fixed label is the `label` of the shape itself. This is the default. A movable label is a `text` node that names its shape in `labelFor` and shares its `groupId`. The shape then has no `label` or `runs` of its own.

```json
[ { "id": "api", "type": "box", "label": "", "groupId": "g", "x": 0, "y": 0, "width": 180, "height": 100 },
  { "id": "words", "type": "text", "labelFor": "api", "groupId": "g", "label": "Gateway", "x": 12, "y": 37, "width": 156, "height": 26 } ]
```

The shared validator rejects a file or edit batch that breaks one of these rules:

- `labelFor` is only on a `text` node, and it names a `box`, `diamond`, `ellipse` or `symbol` that exists.
- A shape has at most one movable label.
- The label and its shape have the same `groupId`.
- A shape with a movable label has no label of its own.
- A connector cannot attach to a label.

To change the words, edit the `text` node. The validator rejects an edit that sets a label on the shape.

A shape and its label act as one object. A press or drag on either one moves both. A double-click on the label selects the label alone, and then a drag moves only the label. A second double-click edits it. **Escape** returns to the pair. A double-click on the shape, or **Enter** on the selected pair, edits the label.

A label over its shape uses the ink of the shape. A label moved off its shape uses the ink of the canvas, so that you can still read it.

A movable label uses the keys of a text box. **Enter** adds a line, **Ctrl/⌘ + Enter** finishes and **Esc** cancels. After the editor closes, **Ctrl/⌘ + Enter** adds a connected shape.

**Make label movable** and **Fix label** are one undo step each. A fixed label cannot hold a background, a frame, headings, lists or quotes. If the label has one of these, **Fix label** is disabled and names the reason. **Re-center label** puts a moved label back.

A resize of the shape keeps the label at the same relative place and wraps it to the new width. The font size does not change. The label stays in the section of its shape. **Ungroup** keeps a shape and its label together. Delete, copy and paste treat the shape and its label as one object. Copy of a label alone gives a standalone text box.

The **New shape labels** setting chooses **Fixed** or **Movable** for the first label of an empty shape. The setting is stored on the device, not in the board file. Older strict readers reject a file with `labelFor`. Use a current app and Worker for these boards.

## Custom drawings and picker state

A `drawing` node references `drawingId` in the board’s optional `customDrawings` array. Each definition has a stable `id`, a `name`, a local frame (`width`, `height`), ordered vector `parts`, and a self-contained `svg`. Saving snapshots the artwork, not the source node IDs. Instances can move and resize independently; renaming the definition does not change their IDs or links. Groups capture paths and other vector shapes in paint order, not attached connectors, sections, images, or link cards. Shape labels become plain SVG text with no styling or link targets carried from the board.

The shared board validator checks the numeric boxes, Pen geometry and paint values, then regenerates the SVG and requires an exact match. Never treat that field as a generic SVG import. The renderer emits only fixed SVG elements, validated geometry and paint, escaped text and bundled artwork. Changing the generator or referenced bundled art requires preserving or migrating existing snapshots. Invalid files leave the active board untouched. The same validation applies to browser, desktop and hosted snapshots.

Optional `shapePicker` stores `recents` and `faves` as unique keys within this document. Built-ins use library IDs, custom drawings use `drawing:<id>`. Canvas placement adds or promotes an entry in `recents` in the same edit as the node; the list is capped at 20. Both the picker and the canvas menu read that order. Opening or arming a picker item, renaming a drawing, and toggling a star do not affect recency. Older files omit both optional fields and open unchanged.

### Route adjustments and line style

Straight and bent connectors may add optional, saved looks. An edge with none of these fields draws, exports and serializes exactly as before. Writers store only what differs from the default: a reader that finds a default value drops it.

```json
{ "id": "flow", "from": "a", "to": "b", "fromSide": "right", "toSide": "left", "route": "bent", "label": "",
  "bendAt": 0.3, "color": "#3d6896", "lineWidth": 4, "lineStyle": "dashed", "startMarker": "arrow", "endMarker": "none" }
```

- `bend` (straight only) is a number from -1 to 1. The curve is a quadratic Bézier whose midpoint sits `bend` times the chord length off the chord’s midpoint, to the right-hand side when facing from `from` to `to`. Zero or absent is a straight line. Because it is a fraction of the span, moving, resizing or reparenting either end keeps the shape in proportion. The arrowhead follows the curve’s tangent at each end and the label sits on the curve’s midpoint.
- `bendAt` (bent only) is a number from 0 to 1: where the middle segment of a two-corner elbow sits between the two ends, measured along the axis that segment slides on. Absent or `0.5` is halfway. It applies only when the ports face opposite sides and leave at least 16 board units to slide in; otherwise the route stays automatic and the stored value is kept for when the geometry recovers. A drawn elbow keeps 8 units of stub at each port, so the route never crosses its own port. L-shaped and same-side routes have no adjustable segment.
- `fromAt` and `toAt` (straight and bent, on an end with a side) are numbers from 0 to 1: where that end sits along its side, from the top of a left or right side, or from the left of a top or bottom side. Absent or `0.5` is the side’s ordinary anchor. The place follows moves and resizes without edits. For a framed image, the side is the edge of the card. Ellipse sides are quarter arcs around each anchor, and diamond sides run from each corner to the middle of the two edges that meet there, so the end stays on the outline. Icons use their box. Other library artwork without straight sides ignores the value and uses its own anchor.
- `color` is a six-digit hex color on any route. Straight and bent lines draw in the theme’s wire color when it is absent.
- `lineWidth` is a number from 1 to 16 board units. Absent means 2.
- `lineStyle` is `solid`, `dashed` or `dotted`. Absent means solid. Dashes and dots scale with the width.
- `startMarker` and `endMarker` are `none` or `arrow`. Absent means no marker at the start and an arrow at the end. Arrowheads take the line color and grow with its width.

Yarn rejects `bend`, `bendAt`, `fromAt`, `toAt`, `lineWidth`, `lineStyle`, `startMarker` and `endMarker`, and the straight and bent routes reject pins, so clear the incompatible fields when changing a connector’s route. Changing between straight and bent keeps the style and the end positions and drops the route adjustment. Changing to yarn in the editor turns each end position into a pin at the same place. Reconnecting an end keeps the adjustment only when the route remains adjustable in the same way. Older strict readers reject all of these optional fields.

### Yarn

A `yarn` edge may add three optional fields. Other routes reject the pins, so clear them when changing a yarn edge to an ordinary route; `color` is shared with the other routes.

```json
{ "id": "saw", "from": "keeper", "to": "boat", "fromSide": "top", "toSide": "left", "route": "yarn",
  "label": "Saw at 01:50", "color": "#3d6896", "fromPin": { "x": 0.82, "y": 0.16 } }
```

- `color` is a six-digit hex color. Absent means the default red, `#a82f36`.
- `fromPin` and `toPin` are free pins: fractions from 0 to 1 of the element's width and height, from its top left. For a framed image, measure the card, not the photo inside it. They follow moves and resizes without edits. Without a pin, a node endpoint docks to its side; a canvas endpoint draws its pin at its absolute coordinates.
- A free pin still stores its nearest side. Readers without pins, and the ordinary routes, dock there.

Sag comes from the two end positions alone. See `hang` in [yarn.ts](../../app/src/board/yarn.ts). Swing is a local effect and is never saved. The motion preference stays on the device. Static renderers call `yarnSvg(from, to, color)` for the resting thread and pins, as SVG export does. Older strict readers reject the new route and fields.

### Canvas typography

Node and edge labels accept optional `typeface` and `fontSize` values. Families are `Simple` (IBM Plex Sans), `Bookish` (IBM Plex Serif), `Technical` (IBM Plex Mono) `Scribbled` (Caveat) and `Handwritten` (Patrick Hand). The app bundles Latin fonts under the SIL Open Font License. Unsupported glyphs use system fallback. The font menu includes license text. `Handwritten` is a new additive value for the larger glyphs and clearer digits and `Il1` of Patrick Hand; `Scribbled` keeps its name and metrics, so existing boards render exactly as before. Older strict readers (an older app, Worker, CLI or MCP) reject the unknown `Handwritten` value, like other new fields, and the board needs a current app and Worker. Other renderers should map these names explicitly and keep the stored values unchanged. Patrick Hand has a regular weight only, so bold is synthesized by the renderer. SVG and PNG exports name the family without embedding it, as for the other faces, so a machine without Patrick Hand shows the system cursive face; lines, structure and shading are drawn the same. Use whole pixels from 8 through 256. Absent fields retain the original appearance, 16 px on shapes and 14 px on connectors. Older strict readers reject new optional fields. Keep the original file when moving between generations.

Larger labels can grow a shape around its center in the same edit. Endpoints remain attached. The editor leaves neighbor placement alone, so inspect spacing when using display sizes. Section titles support the same runs but wrap within the frame instead of resizing it or moving its contents.

### Mixed labels

Keep `label` as the exact plain text. For mixed styles, code or links, replace whole-label `marks`, `typeface` and `fontSize` with `runs`. Each run has nonempty Unicode `text` and may use the same three style fields, `code: true` and an absolute HTTP(S) `href` without credentials. Code displays in monospace without discarding the chosen face. Concatenating the runs must reproduce `label` exactly, including newlines. Never interpret text as HTML.

```json
{
  "label": "Send\nPOST /jobs",
  "runs": [
    { "text": "Send\n", "marks": ["Bold"], "typeface": "Bookish", "fontSize": 24 },
    { "text": "POST", "code": true },
    { "text": " /jobs", "href": "https://example.org/jobs" }
  ]
}
```

The plain `label` edit replaces text and clears runs. To retain rich content, update `label` and `runs` together. Readers without styling can display `label`; older strict validators reject the new field. Board names stay plain for file and draft lists. Connector labels use the same styles with a smaller default size and wrap on the canvas.

For future PNG (#16), SVG (#17) and Markdown (#23) exports, use this fixture. Raster output can show link styling but is not interactive. Preserve text, link destinations and supported styles in vector and Markdown output; fall back to escaped plain text for unsupported styles and leave the original notes unchanged.

### Image frames

`framed: true` is a presentation choice. `x`, `y`, `width`, `height` and `assetId` always describe the image itself, so adding or removing a frame never changes them or the stored bytes. The card extends outside that rectangle by 5.5% of the image's shorter side. Renderers and exporters should size the visible object, connector endpoints and crop from `bounds(node)` in the [geometry helpers](../../app/src/board/geometry.ts), then draw the card surface, outline and lightly rounded corners in their own theme. [SVG export](../../app/src/board/svg-export.ts) draws the light card without its shadow. Section membership uses the image rectangle. Writers omit the field when there is no frame. Older documents stay valid, and older strict readers reject files that use it.

### Code panels

A `code` node holds inert `source` text and a `language` (`plain`, `javascript`, `typescript`, `jsx`, `tsx`, `json`, `html`, `css`, `markdown`, `python`, `rust`, `sql`, `yaml`, `shell`, `protobuf`, `toml`). The optional `label` is its title. It takes no fill, typeface or label formatting. Source is stored exactly and never executed or rendered as markup. CRLF is kept when a document uses it throughout. Protocol Buffers (`protobuf`) and TOML (`toml`) add syntax highlighting only; switching languages leaves the source unchanged.

- **Limits.** 128 KiB per panel and 512 KiB per board, counted as the JSON-encoded bytes. A hosted board must also fit in 1 MiB. An edit or paste past a limit is refused whole, never truncated.
- **Saving.** Each edit goes to the local draft save, or the cloud recovery journal, from the keystroke itself. It has no typing delay, unlike a local draft's section notes.
- **Undo.** Typing is not a board undo step, like section notes. The panel has its own undo, and board undo or redo never changes the source of a panel. Changing the language, moving and resizing are board steps.
- **Older builds** that do not recognize code panels or a saved language key reject the whole board rather than dropping content. Update the app and Worker before saving cloud boards with a new language.
- **Outputs.** Saved files and graph JSON carry the full source. Section Markdown appends it as fenced blocks. SVG and PNG draw the lines that fit, say how much is left out and redact URLs. Cross-board paste copies the source, but skips a panel whose source holds a review link.
- **Presentation.** A panel can hide its controls or fold to its title bar. See [Clean and collapsed panels](#clean-and-collapsed-panels).

### Tables

A `table` node has two views of the same cells. A **Sheet** (no `view` field) is the spreadsheet panel with column letters, row numbers and scrolling. A **Table** (`view: "table"`) is a document table that fits its text. The view never changes `cells` or `header`.

A `table` node holds `cells`, an array of rows of plain text, and may set `header` to `true` so the first row is a header. Every row has the same number of cells, at least 1 row and 1 column. The optional `label` is its title. It takes no fill, typeface or label formatting, and its colors come from the theme. Cells are stored exactly and are never evaluated as formulas, rendered as markup or fetched. In a Sheet, columns are 128 board units wide and rows 32 tall, and the panel's own `width` and `height` only set how much shows before it scrolls. A new table is 3 × 3 with a header row.

- **Limits.** 200 rows, 40 columns, 4,096 UTF-16 code units per cell, 256 KiB per table and 512 KiB of tables per board, counted as the JSON-encoded bytes of `cells`. A hosted board must also fit in 1 MiB. An edit or paste past a limit is refused whole and says so, never truncated. A cell cannot hold control characters other than tab and line breaks.
- **Undo.** Unlike code and notes, table edits are board steps. A cell commit (Enter, Tab, leaving the cell or anything that flushes the board), a paste, a clear, a row or column insert or delete, and the header toggle are each one step with redo. Text still being typed is committed first when undo, redo, save, a board switch or leaving the page asks, so undo never discards newer typing. Escape drops the draft instead. A commit changes only its own cell, so another person's change to a different cell stays.
- **Paste and copy.** Spreadsheet text is tab separated, with rows split at line breaks and a field that opens with a double quote holding tabs, line breaks and `""` inside. Pasting fills from the active cell, grows rows and columns up to the limits, and fills a multi-cell selection when the text is one value. Copy writes the same text for the selected cells. Only `text/plain` is read; HTML, formulas and URLs are kept as text. A value that starts with `=` is therefore text here, but a spreadsheet may evaluate it when it is pasted there.
- **Keys.** Inside the grid no board shortcut fires. Arrows move, Shift extends, Enter or F2 edits, typing replaces, Tab and Enter commit and move, Alt+Enter adds a line, Escape cancels the edit and then leaves the table, Delete clears, Ctrl/⌘+Z and Ctrl/⌘+Shift+Z undo and redo, and Alt+Shift+Arrows insert a row or column.
- **Older builds** reject a whole board that contains a table, so they cannot silently drop or overwrite one. Deploy the Worker before a new client saves tables to the cloud. Desktop installs need this version to open such boards. The same holds for boards that use `view`, `tableStyle`, `sheet`, `clean` or `collapsed`: a build without them reports an unknown field. A Sheet that uses none of these fields is saved exactly as before.
- **Outputs.** Saved files and graph JSON carry every cell. Section Markdown appends each table as a pipe table (escaped, with `<br>` for line breaks, and an empty header line when `header` is off). For a Sheet, SVG and PNG draw the rows and columns that fit whole, cut long cell text with an ellipsis, and print how many rows and columns are left out. For a Table, they draw every cell from the stored layout with nothing cut. Cross-board paste copies the cells, but skips a table whose cells hold a review link. Viewers can scroll, select and copy but see no editing controls, and the Worker rejects their writes.

#### Table view

- **Fields.** `view: "table"` selects the view. `tableStyle` holds up to three choices: `look` (`grid`, `rows`, `minimal` or `banded`), `density` (`compact`) and `align` (an array of `left`, `center` or `right`, one per column from the left). An absent choice means Grid, roomy spacing and left. `sheet` holds the `width` and `height` the Sheet had, so a switch back restores that size.
- **Fit.** `fitTable` in [table-layout.ts](../../app/src/board/table-layout.ts) is the only layout rule. It uses a fixed character-width table and no DOM, so the app, SVG, PNG, graph JSON, the CLI, MCP and the Worker agree. Text wraps between words. Short columns get their full width before a long column takes more. The height always follows the text.
- **Size.** You set the width from any corner. A column is never narrower than 56 board units, and its longest word can ask for up to 96 units before that word breaks between characters. If the columns do not fit the chosen width, then the Table grows wider. Nothing is cut or hidden.
- **Stored size.** Readers compute `width` and `height` from the cells again, so a hand-written file does not need the exact size. An edit stores its new size in the same undo step.

#### Clean and collapsed panels

- **`clean: true`** on a `code` or `table` node hides the editing controls and shows the content alone. The content stays editable with Enter or a double-click. **Show controls** appears on hover, on keyboard focus and in the bar of a selected item, and it is also in the context menu and the command palette.
- **`collapsed`** on a `code` node or a Sheet folds the panel to its 36-unit title bar. Its value is the height to restore. Connectors attach to the folded panel. A Table has no title bar, so it cannot collapse, and a switch to Table expands the panel first.
- **Undo.** The view, each style choice, the clean toggle and the collapse toggle are each one board step.
- **Outputs.** SVG and PNG draw a clean item without its title bar, and a collapsed item as its title bar with a note of what is folded. They always use the light colors. Graph JSON carries `view`, `tableStyle`, `clean` and `collapsed: true`. Section Markdown ignores all four and writes the full content. Cross-board paste keeps them. Viewers see the saved state and cannot change it.
