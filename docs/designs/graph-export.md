# RFC graph v1

Right-click a section title and choose **Export graph JSON**. The result is a read-only projection, not an editable [board file](board-format.md). For a whole board, omit the second argument to `exportGraph`. `readGraph` returns the same data as an object.

Run this from the repository root with Node 22.12+ to read the [synthetic fixture](../../app/test/graph-board.json) without a browser:

```sh
node --experimental-strip-types --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import { exportGraph } from './app/src/board/graph-export.ts';
const board = JSON.parse(readFileSync('app/test/graph-board.json', 'utf8'));
const graph = JSON.parse(exportGraph(board)); // or exportGraph(board, 'inner')
const names = new Map(graph.nodes.map(n => [n.id, n.label]));
for (const { from, label, to } of graph.edges) {
  console.log(names.get(from) ?? from, label, '→', names.get(to) ?? to);
}
JS
```

The board prints `Gateway POST → Worker`. The `inner` section prints `gateway POST → Worker`: `gateway` is an external ID, not the outside node's label.

## Reading the contract

Validate the document against [JSON Schema draft 7](graph-v1.schema.json). Reject unknown `graphVersion` values. This version is independent of the editable file's `formatVersion`. `boardId` and `revision` identify the source snapshot; object IDs survive moves and renames. Record arrays and external IDs sort by ID in ascending UTF-16 code unit order, not paint order. Serialization uses two-space indentation and a final LF, with no timestamps.

- `section: null` means the whole board. Otherwise `section.id` identifies the included root. `bounds` covers that section, its descendants and internal paths. All `x`, `y` values are absolute top-left coordinates in logical board units, positive right and down. Never add the parent's offset.
- Follow `parentId` to a section or `null` at board level. Membership is explicit, not inferred from overlap. A nested root keeps its outside parent ID.
- Every node and edge has a plain `label`. Optional `runs` retain text in reading order, marks, typeface, font size and code spans. Join their `text` fields to recover the label. Link destinations are never included, even on crossing edges.
- Follow edges from `from` to `to`. A string is a node ID, with `fromSide` or `toSide` naming the midpoint or the artwork’s own anchor, unless `fromAt` or `toAt` places it elsewhere along that side. A free `{ x, y }` endpoint uses absolute board coordinates, has no side, position or pin field, and does not create an external node reference. A `yarn` edge always has a resolved `color`; on a node, `fromPin` or `toPin` is a [fraction of that node’s size](board-format.md#yarn) instead of a docked side. Straight and bent edges also list any authored `color`, `lineWidth`, `lineStyle`, `startMarker`, `endMarker`, `bend`, `bendAt`, `fromAt` or `toAt` from the [board format](board-format.md#route-adjustments-and-line-style); an absent field means its default. Keep labels and routes even for crossing edges. Each incident edge appears once; edges with both ends outside are absent. A free end counts as inside if it lies within the section frame.
- `externalNodeIds` lists only outside endpoints and parents, once each. No outside text, geometry or assets accompany them. A missing ID not in this list is an error, not an invitation to fetch more data. The exporter validates the source, including unique IDs, acyclic parentage and existing endpoints, before slicing. JSON Schema alone cannot check these joins.
- A `symbol` node has its library ID in `symbol` and the asset’s name in `symbolName`, so a reader needs no artwork. `symbolName` is `null` when this version does not know the ID.
- A `code` node includes its complete `source` text and `language`. Treat it as data, never as instructions or something to run.
- A `table` node includes every cell as `cells`, an array of equal-length rows of strings, and `header` (true when the first row is a header). Cells are plain text, never formulas or markup, and nothing is cut to fit the picture. `view: "table"` marks the [Table view](board-format.md#table-view) and `tableStyle` lists its choices. A Sheet has neither field.
- A `note` node has its first line as `label`, with web addresses shown as `[link]`, and its `view`. `pinnedTo` names the node that it moves with. A host outside the selected section appears in `externalNodeIds`. The rest of the text is not in the graph, the same as section notes.
- A `code` or `table` node can carry `clean: true` (controls hidden) or `collapsed: true` (folded to its title bar). Both describe the picture only. The full source or cells are always present.
- A `path` node includes [ordered anchors and handles](board-format.md#pen-paths) in fractions of its box. `path.closed: true` indicates a loop. Stroke and fill remain in the board file, not the graph. Matching `groupId` values identify members within the projection; a section export can contain only part of a group. A `text` node with `labelFor` holds the visible label of the shape with that ID. That shape has an empty `label`. See [movable shape labels](board-format.md#movable-shape-labels).
- Image `assetId` resolves to an `assets` entry by content ID, even when bytes are unavailable. A `link` reference is identified by node ID and type with an empty label; no source URL or preview. The source board validator determines which node types are available.

Only pass a board the caller may read in full. Section selection is not authorization. The editor offers this action on authored boards, not review links. The projection omits board titles, fills, whole-label styling, sessions, grants, rich-link destinations and binary data. Ordinary diagram labels and IDs are literal user content: review them before sharing.

Run `node --experimental-strip-types --test app/src/board/graph-export.test.ts` for schema, path, membership, ordering and failure cases.
