---
title: Local Vic Jam CLI
tags: [cli, portable-files, agents]
status: active
---
# Local Vic Jam CLI

[#102](https://github.com/victoryforphil/vic-jam/issues/102) uses TypeScript instead of Rust/clap so the CLI, editor and Worker share the authoritative board model and batch semantics. The CLI is a separate process, not a server. It neither publishes a local file nor changes sharing grants.

## Run or install

From the checkout, `./cli/vicjam.mts --help` runs directly with Node ≥22.19 and no npm dependencies. To build a standalone `vicjam` for the current platform with Bun:

```sh
mkdir -p cli/dist
bun build --compile --no-compile-autoload-dotenv --no-compile-autoload-bunfig ./cli/vicjam.mts --outfile ./cli/dist/vicjam
./cli/dist/vicjam --help
```

Place `cli/dist/vicjam` on your `PATH` to use the `vicjam` command anywhere. The executable does not need Bun, Node or the checkout at runtime.

## Portable files

```sh
scratch=$(mktemp -d)
cp app/test/graph-board.json "$scratch/request.vicjam.json"
./cli/dist/vicjam inspect "$scratch/request.vicjam.json"
./cli/dist/vicjam validate "$scratch/request.vicjam.json"
printf '%s\n' '{"baseRevision":42,"edits":[{"type":"label","id":"worker","label":"Validate RFC"}]}' > "$scratch/batch.json"
./cli/dist/vicjam edit "$scratch/request.vicjam.json" --batch "$scratch/batch.json" --out "$scratch/revised.vicjam.json"
./cli/dist/vicjam read "$scratch/revised.vicjam.json"
```

`read` returns the full validated board. To reopen the copy in Vic Jam, choose it with **Open**. Files must be UTF-8, format v1 and at most 16 MiB. Files retain the editor's canonical fields, including image references and inline link previews; separate image bytes do not travel inside the board JSON. Open may assign a fresh **board** ID if the original is already in local drafts. Object IDs are unchanged.

A batch includes `baseRevision` and 1–256 [model edits](../../app/src/board/model.ts). Like the editor, the CLI applies all edits privately and validates the resulting document before incremented revision is saved. Output must be a new `.vicjam.json` path; there is no force or in-place option. The CLI stages and syncs the completed file in the output directory, then links it to the unused name. An existing name (including symlinks), a validation error or a failed write does not alter the source or an existing destination. Saving requires a filesystem that supports hard links.

## Private cloud API

| Command | Required board scope |
| --- | --- |
| `vicjam graph <board-id> --origin <origin> [--section <section-id>]` | Owner or active viewer. A section is a view, not a permission boundary. |
| `vicjam preview <board-id> --origin <origin> --batch <batch.json>` | Owner plus independent active review grant. Does not save or reserve IDs. |
| `vicjam commit <board-id> --origin <origin> --batch <batch.json>` | Same grants. Explicitly saves through the [agent API](agent-interface.md). |

Cloud batches contain `baseRevision`, `edits`, `actor` and `requestId`, never credentials or `preview`. The server supports its existing edit subset (no `reorderNodes`). Assign IDs before previewing. For a lost response, repeat the identical commit with the same batch file, request ID and grants; `replayed: true` is the retained receipt, not the latest graph. On stale revisions, read the latest graph, reconcile and preview a new request. The CLI never retries or changes the base revision automatically.

Inject secrets into the child process from an approved secret store or an already-authorized session. Set `VICJAM_ACCESS_ORIGIN` to the exact trusted HTTPS origin (for example `https://jam.victoryfor.dev`) and use the same origin in `--origin`.

| Environment variable | Sent as |
| --- | --- |
| `VICJAM_ACCESS_TOKEN` | `Cf-Access-Token`: a valid application JWT from an already-authorized `cloudflared` Access session. Capture it privately outside the CLI. The CLI never runs `cloudflared` or opens a sign-in. |
| `VICJAM_ACCESS_CLIENT_ID` and `VICJAM_ACCESS_CLIENT_SECRET` | `CF-Access-Client-Id` / `CF-Access-Client-Secret`, instead of the session JWT, only if the site already authorizes that service token. |
| `VICJAM_BOARD_GRANT` | Independent Vic Jam `Authorization: Bearer …` grant. Site Access does not grant board permission. |
| `VICJAM_REVIEW_GRANT` | Existing viewer grant as `reviewToken` in the JSON POST body for both preview and commit. |

Never put grants or JWTs in arguments, URLs, batch files, `.env` files, transcripts or shell history. Keep shell tracing off when injecting them. The CLI refuses all redirects and does not print response bodies on HTTP errors or the server's bearer review URL on success. Plain HTTP is only for a loopback rehearsal using synthetic board grants; site Access headers are not sent over HTTP. There is no policy change or bypass. Clients that can launch `vicjam` with private child-process environment injection do not need a local stdio adapter. An MCP-only client without that capability is out of scope.

## Output and focused verification

Successful commands write one JSON object followed by a newline (`--help` is text). `inspect` returns `formatVersion`, `id`, `revision`, `title` and `nodeCount`, `edgeCount`, `assetCount`. `validate` returns `valid: true`, `formatVersion`, `id`, `revision`; `read` returns the board directly. `edit` reports `formatVersion`, `id` and the saved `revision`. Cloud reads return `{ "graph": … }` (graph v1). Preview and commit return `boardId`, `revision`, `requestId`, `actor`, `preview`, `createdIds`, `replayed` and `graph`.

Failures leave stdout empty and write a diagnostic to stderr. Exit codes: `0` success, `2` bad usage/input or API rejection of the batch or section, `3` local file I/O or existing output, `4` missing/denied auth or redirect, `5` revision or API conflict, `6` network/service/unexpected response. A failed or lost commit acknowledgment does not establish whether the server wrote; retry with the same request ID.

After building the executable above, run the synthetic test from the checkout:

```sh
npm --prefix app ci --no-audit --no-fund
npm --prefix worker ci --no-audit --no-fund
(cd worker && VICJAM_TEST_BIN="$PWD/../cli/dist/vicjam" node --test --test-reporter=spec ../cli/vicjam.test.mts)
```

The test reopens the saved board with the editor's file importer without launching the UI, verifies no clobber, exercises graph/preview/commit/replay plus denied/revoked/stale grants against local Wrangler, and checks Access header separation and redirect handling with a synthetic HTTPS response. It does not use the live site, real credentials, or Access policies.
