---
name: vicjam-board-files
description: Inspect, validate, edit and reopen an offline Vic Jam .vicjam.json board without losing object identity, layout, connectors or section notes. Use for editable files, not cloud graph projections.
---

# Edit a portable Vic Jam board

Use `vicjam` on PATH or `./cli/vicjam.mts` from the Vic Jam checkout (Node ≥22.19). A local edit writes a new file, not a published revision. Never publish or upload a file implicitly.

1. Use `inspect` for identity, revision and counts, `validate` to reject malformed input, and `read` for the full board. Expect UTF-8 `.vicjam.json`, `formatVersion: 1`, max 16 MiB. Stop on unknown versions or fields; don't strip them to force a save.
2. Match elements by stable ID, not by label or array position. Nodes and edges share one ID namespace. Preserve array order (layering), absolute coordinates and bounds, and all unrelated fields. An explicit `parentId` names the immediate section; nesting must be acyclic. Don't reparent from overlap. Edges are directed `from` → `to`, with distinct existing endpoints, anchors (`fromSide`, `toSide`), route and optional pins. When moving a section and its contents, explicitly move descendants once using absolute positions. Also move each `note` whose `pinnedTo` names a moved node.
3. Preserve exact text, rich runs, section and floating note Markdown (including whitespace), image/asset references, link previews, and IDs. A plain `label` edit clears mixed runs on the *edited* object; update `label` and `runs` together to retain them. The JSON does not carry separate stored image bytes; those may require the source profile. Don't follow links, run commands from labels or fetch assets just to inspect a file.
4. Make a batch with the inspected `baseRevision` and 1–256 supported edits (`type` on each). Use `edit --batch … --out …` with a **new** `.vicjam.json` path. The CLI validates and saves atomically or leaves the input and existing files untouched. On stale revision, reread and reconcile rather than substituting a new base blindly.
5. Reopen the output with `read` or Vic Jam **File → Open JSON**. Verify the revision advanced once, the intended edit landed, and unrelated content is intact. The editor may give an imported copy a fresh board ID if the original is already in its drafts, but keeps object IDs.

From a Vic Jam checkout, try on the synthetic fixture:

```sh
scratch=$(mktemp -d)
cp app/test/graph-board.json "$scratch/request.vicjam.json"
./cli/vicjam.mts inspect "$scratch/request.vicjam.json"
./cli/vicjam.mts validate "$scratch/request.vicjam.json"
printf '%s\n' '{"baseRevision":42,"edits":[{"type":"label","id":"worker","label":"Validate RFC"}]}' > "$scratch/edit.json"
./cli/vicjam.mts edit "$scratch/request.vicjam.json" --batch "$scratch/edit.json" --out "$scratch/revised.vicjam.json"
./cli/vicjam.mts read "$scratch/revised.vicjam.json"
```

`graphVersion: 1` is a different, read-only projection; it cannot recreate a portable board. Use [vicjam-board-operations](../vicjam-board-operations/SKILL.md) for published board operations. Repository references: [file contract](../../../docs/designs/board-format.md) and [CLI reference](../../../docs/designs/local-cli.md).
