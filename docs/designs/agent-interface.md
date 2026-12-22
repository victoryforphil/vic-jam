---
title: Scoped agent HTTP interface
tags: [agents, graph, permissions]
status: active
---
# Agent board API

## Decision

Use the existing private HTTP board service first. A CLI would add packaging and secret handling without improving the JSON automation contract; MCP would add a discovery/session adapter before we have a second consumer. HTTP works from scripts and agents, uses the same grants as the UI, and returns graph v1 plus an existing authorized review link. No public gateway, new identity provider or production fixture is needed. See [graph v1](graph-export.md), [board permissions](board-service.md) and [the executable example](../../worker/test/agent-example.ts).

## Permissions and scope

Send grants only in `Authorization: Bearer …` over HTTPS (loopback HTTP for rehearsal). The independent viewer grant reads the board graph; the owner grant reads and writes. A section is a projection, **not an authorization boundary**. Only delegate a viewer grant if the agent may read the whole board. Only delegate the owner grant if the agent may edit the whole board and manage its existing review permission. This first interface does not promise section-only access or independent per-agent write revocation. Existing viewer replacement/revocation blocks subsequent graph reads. Never put real tokens in command arguments, shell history, examples, logs or screenshots.

| Operation on `/api/boards/:id` | Grant | Result |
| --- | --- | --- |
| GET `/graph` | Owner or current viewer | `{ graph }`, latest graph v1 |
| GET `/graph?section=:sectionId` | Owner or current viewer | Descendants and incident edges; outside IDs, not outside labels |
| POST `/agent` | Owner plus active independent `reviewToken` in JSON | Preview or atomic commit; stable IDs, attributed receipt, graph and `reviewUrl` |
| GET `/agent` | Owner only | `{ records }`, last 64 committed agent acknowledgments without grants |

All operations retain site Access protection and `no-store` responses. The Worker never accepts a client-supplied service origin. The review URL uses the request's service origin and the supplied active viewer grant in a fragment, exactly like UI sharing. It targets the latest published board, not an immutable revision or private section. Keep the returned URL private. Revocation also prevents replay from issuing a revoked review link.

## Change contract

POST JSON contains `baseRevision`, stable `requestId` (1–128 ASCII letters, digits, `_`, `-`), nonempty `actor` (up to 128 characters), `preview` boolean, `reviewToken` and `edits`. `actor` is owner-declared attribution, not an independently verified person or agent identity. Attribution lives in the board's private durable receipts, not portable files or the graph schema.

Use 1–256 [UI edits](../../app/src/board/model.ts): `create {node}`, `connect {edge}`, `move {id,x,y}`, `label {id,label}`, `delete {id,withContents?}` (false/omitted keeps section contents, true deletes descendants), `updateNode {id,patch}`, `updateEdge {id,patch}`, or `title {title}`. Each object includes its `type`. Assign IDs before preview; retain them through commit and retries. IDs cannot be patched. The shared `applyBatch` and `validateBoard` enforce geometry, labels, unique IDs, parents, endpoints and rich formatting. Missing image bytes must be uploaded with existing owner permissions first. Requests and resulting boards are limited to 1 MiB.

- `preview: true` returns the proposed graph and next revision without changing the document, creating a receipt or reserving IDs. Preview is not a lock. Commit the same batch with `preview: false`; human changes between preview and commit cause 409.
- Commit checks the current revision and applies the batch synchronously, then commits document and attributed receipt in one [SQLite transaction](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#transactionsync). No await separates the revision check and commit.
- After timeout or a lost response, resend the same batch with the same request ID. Retained receipts return the original graph/revision with `replayed: true`, even after a later human edit. This acknowledgment is **not the latest snapshot**: GET the graph again before another proposal. A changed batch under the same ID gives 409. Preview/commit mode is excluded from the fingerprint; a preview of an already committed request reports that retained result, not a new proposal.
- The latest 64 agent receipts survive restart. An evicted retry fails its stale revision check rather than recreating shapes. UI-save receipt IDs occupy a separate namespace.
- Existing link cards and their validated preview fields survive unrelated edits; graph v1 omits their source URLs and previews. Yarn routes, colors and free/docked pins use the shared model and graph geometry without conversion. Unknown edits, fields and node types give actionable 400 errors, never silent dropping or replacement of a human snapshot. This API must not introduce an alternate board format.
- Section Markdown notes use `updateNode {id,patch:{notes:"exact source"}}`. Unrelated batches preserve CRLF and trailing spaces; notes changes share the same board revision guard. Notes on non-sections or non-string values fail atomically. Empty text clears notes. Graph v1 omits note source, so a notes-only preview returns the proposed revision, not a Markdown diff. Read an authorized full snapshot with the existing board service when note source is needed. Deploy the UI and shared Worker validator together before publishing notes-bearing boards.

Errors: 401 missing/malformed grant; 403 insufficient or revoked grant; 404 section absent/not a section; 409 stale revision, reused ID or missing images; 413 oversized request/result; 400 malformed/unsupported edit; 503 unavailable service. On 409, read the latest graph and reconcile; do not blindly update `baseRevision`. Unknown and inaccessible boards share the same denial.

## Reproduce offline with synthetic data

From the repository root, build the web app and run only the local service in a reusable console:

```sh
npm --prefix app ci
npm --prefix worker ci
npm --prefix app run build
npm --prefix worker run dev
```

In a second shell, generate fresh in-memory fixture grants and a private result file (choose a nonexistent path):

```sh
cd worker
VIC_JAM_AGENT_RESULT=/tmp/vic-jam-agent-result.json \
  node --experimental-strip-types test/agent-example.ts
```

The script refuses non-loopback origins. `VIC_JAM_LOCAL_ORIGIN` can select a different local port. It creates only a fresh synthetic board with an existing link card and a pinned yarn connection, reads section `inner`, follows the `gateway → worker` POST edge, proposes **Validate RFC**, dry-runs it, checks the stored revision is unchanged, then expands the containing sections and commits that shape and the labeled `checks` connector in one batch. The existing source card survives unchanged. It saves stable IDs, graph, revision and an authorized review link in the mode-0600 result file; it does not print credentials. Open that file's `reviewUrl` in your own preview tab on the same local service and inspect the connected shape. No production board is touched. Remove the private result file after review.

For existing private boards, load owner/viewer grants from your approved secret store inside the client process, use `fetch` as shown in the executable example, and keep the same request ID across uncertain outcomes. Do not copy grants into a `curl` command.

Focused regression checks (from repository root after build):

```sh
npm --prefix worker run check
(cd worker && node --experimental-strip-types --test test/agent.test.ts test/boards.test.ts)
node --experimental-strip-types --test app/src/board/graph-export.test.ts app/src/board/model.test.ts
```
