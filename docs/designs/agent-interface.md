---
title: Scoped agent HTTP interface
tags: [agents, graph, permissions]
status: active
---
# Agent board API

## Decision

The private HTTP board service is the source of truth. HTTP works from scripts and agents, uses the same grants as the UI, and returns graph v1 plus an existing authorized review link. [MCP](#mcp-client-contract) adds discovery and calls on the same Worker, not a new board service. No CLI install, public gateway, new identity provider or production fixture is needed. See [graph v1](graph-export.md), [board permissions](board-service.md) and [the executable example](../../worker/test/agent-example.ts).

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
- Existing link cards and their validated preview fields survive unrelated edits; graph v1 omits their source URLs and previews. Yarn routes, colors and free/docked pins use the shared model and graph geometry without conversion. So do the optional curve and elbow adjustments (`bend`, `bendAt`), end positions (`fromAt`, `toAt`) and line style (`lineWidth`, `lineStyle`, `startMarker`, `endMarker`, `color`) on straight and bent connectors; the shared validator rejects out-of-range values and fields on the wrong route. Unknown edits, fields and node types give actionable 400 errors, never silent dropping or replacement of a human snapshot. This API must not introduce an alternate board format.
- Section Markdown notes use `updateNode {id,patch:{notes:"exact source"}}`. Unrelated batches preserve CRLF and trailing spaces; notes changes share the same board revision guard. A [floating note](board-format.md#floating-notes) uses the same patch. Notes on other node types or non-string values fail atomically. Empty text clears notes. Graph v1 omits note source, so a notes-only preview returns the proposed revision, not a Markdown diff. Read an authorized full snapshot with the existing board service when note source is needed. Deploy the UI and shared Worker validator together before publishing notes-bearing boards.

Errors: 401 missing/malformed grant; 403 insufficient or revoked grant; 404 section absent/not a section; 409 stale revision, reused ID or missing images; 413 oversized request/result; 400 malformed/unsupported edit; 503 unavailable service. On 409, read the latest graph and reconcile; do not blindly update `baseRevision`. Unknown and inaccessible boards share the same denial.

## MCP client contract

Use **Streamable HTTP** at `https://jam.victoryfor.dev/mcp` (exact path; no query string). The [Cloudflare Agents handler](https://developers.cloudflare.com/agents/model-context-protocol/apis/handler-api/) is stateless: POST for initialization, discovery and calls; no `Mcp-Session-Id`, standalone SSE endpoint, or session resumption. Clients must accept `application/json` and `text/event-stream` for POST responses. The SDK negotiates the MCP version; `2025-11-25` was tested. Cross-origin browser clients are not supported.

Supply headers from trusted client configuration or a secret store **on every request**, including `initialize` and `tools/list`. Do not follow redirects with private headers. Do not include credentials in arguments, prompts, URLs, or logs.

| Header | Value |
| --- | --- |
| `Cf-Access-Token` | Application JWT from an already approved `cloudflared` session, injected privately into the HTTPS client. An existing browser session instead uses `CF_Authorization` in `Cookie`. If the site's policy already allows a service identity, use `CF-Access-Client-Id` and `CF-Access-Client-Secret` instead. Access supplies the assertion that the Worker verifies; clients should not set `Cf-Access-Jwt-Assertion`. No MCP OAuth flow is enabled. |
| `X-Vic-Jam-Board-ID` | ID of one published board. Switch both this value and its grants together to use another board. |
| `Authorization` | `Bearer <board-grant>` (64 lowercase hex characters): active viewer for read-only, owner for writes. Distinct from Access. |
| `X-Vic-Jam-Review-Grant` | Active independent viewer grant for the same board (raw 64 lowercase hex characters), needed for preview and commit. Omit for read-only use. |

These headers are for a private board. A cloud drawing uses [signed-in access](#signed-in-drawings) instead. All three tools target the single board configured in those headers:

| Tool | Arguments and result |
| --- | --- |
| `board_graph` | `{}` for the full graph, or `{ "sectionId": "…" }` for a projection, not a narrower permission. Returns `{ graph }`. |
| `board_preview` | `{ baseRevision, requestId, actor, edits }` from the [change contract](#change-contract). Returns the proposed graph and acknowledgment without saving. |
| `board_commit` | The same argument shape; explicitly submit the reviewed proposal. Returns `{ boardId, revision, requestId, actor, preview, createdIds, graph, replayed }`. An identical retry replays the retained receipt even if the board has moved on, provided both grants are still active. |

All tools are listed for an authorized board reader, but discovery doesn't grant write permission. Neither batch tool accepts a `preview` flag, board ID or grant in its arguments. Results include JSON in `structuredContent` and a text fallback. MCP does not return `reviewUrl`; get it out of band from the board owner or in **Share → Copy review link** on a published board. A review link points to the latest published board. Keep the link private, and give the agent only the access it actually needs. As with the HTTP API, ordinary graph text is board content; don't write secrets on the board.

Tool failures set `isError` and return a stable `{ code, message }`, with `revision` on `STALE_REVISION`. Read the latest graph and reconcile on stale revisions; don't blindly rebase. `CONFLICT` can mean the request ID was reused for different edits or images need uploading. For a lost response or `SERVICE_UNAVAILABLE` on commit, retry the exact same batch. Auth and transport failures are HTTP errors with `{ code, message }` when returned by the Worker, not tool results; an Access challenge can occur before the Worker.

### Signed-in drawings

A cloud drawing at `/b/<uuid>` has no grants. Its user [turns on MCP access](board-service.md#allow-mcp-on-a-drawing) for their own account, and the connector sends that account's Access token with:

| Header | Value |
| --- | --- |
| `X-Vic-Jam-Board-ID` | The drawing's UUID, or exactly `https://jam.victoryfor.dev/b/<uuid>`. |
| `X-Vic-Jam-Agent` | A random lowercase UUIDv4 for this agent session. It names the session for presence and gives no access. |

Send no `Authorization` header. Any value there selects the private grant route, which never falls back to signed-in access. The three board tools keep their arguments and results. `board_guide({})` also returns a short guide as text. No review grant is needed.

| Code | Where | Meaning |
| --- | --- | --- |
| `ACCESS_REQUIRED` | HTTP 403 | No verified person. A service identity can't use this route. |
| `AGENT_ID_REQUIRED`, `BOARD_ID_REQUIRED` | HTTP 400 | The named header is missing or malformed. |
| `BOARD_ACCESS_DENIED` | HTTP 403 | There is no such cloud drawing, or the board is private. |
| `MCP_ACCESS_REQUIRED` | HTTP 403, or a tool error if it ends during a call | Access is off or expired for this account and drawing. |
| `EDIT_ACCESS_REQUIRED` | Tool error | Access is read only, so preview and commit are refused. |

The focused test starts local Wrangler with isolated Durable Object storage and loops through a real SDK client against a synthetic board. No credentials or test data from the hosted app are needed. From the repo root:

```sh
npm --prefix app ci
npm --prefix app run build
npm --prefix worker ci
npm --prefix worker run check
(cd worker && node --experimental-strip-types --test --test-reporter=spec test/mcp.test.ts test/mcp-access.test.ts)
```

Local verification covers negotiation, tool discovery/calls, API parity and shared receipts, auth/origin denial, preview isolation, commit/replay, stale revisions, board isolation, redaction and revocation. The local missing-Access check runs with the loopback override off. For install recipes and the separate hosted probe result, see [MCP client setup](../agent-clients/README.md).

## Reproduce HTTP offline with synthetic data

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
