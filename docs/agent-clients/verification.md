# Client setup verification (#103)

One Linux workstation, isolated client profiles, one fresh local Worker and `rfc-18` fixture per run. No actual user boards, browser, deployment, policy changes or global default changes. Node 25.9.0 and Bun 1.4.4 were used for verification.

| Route | Command/check | Result |
| --- | --- | --- |
| Pi 1.11.0 built-in | `pi --agent-dir <scratch> mcp list` against local Wrangler | Connected; `board_graph`, `board_preview`, `board_commit`. |
| Pi 1.11.0 + pi-mcp-adapter 2.5.1 | Adapter's `loadMcpConfig()` and `McpServerManager.connect()` with the example in `<scratch>/.pi/mcp.json` | Connected; listed all three tools and read `inner` at revision 42 with `gateway` as an outside endpoint, without inference. The separate Luna attempt loaded the plugin and gateway but did **not** read a graph: its config was placed only in the overridden Pi agent directory, which this adapter version did not search. Use the documented project path. |
| OMP 19.8.9 | `OMP_MCP_STARTUP_TIMEOUT_MS=5000 omp render-system --print --tool-prompts`, isolated HOME with `mcp.shared: false` | Listed `mcp__vicjam_board_graph`, `mcp__vicjam_board_preview` and `mcp__vicjam_board_commit`. No inference. |
| Codex 0.174.0-alpha.17 | `codex mcp list --json`; `codex app-server --listen stdio://`, then app-server `initialize` and `mcpServerStatus/list` | Parsed Streamable HTTP config and listed all three live tools. The **app-server control channel** was stdio; Vic Jam itself was HTTP. No model turn. |
| Claude Code 2.1.352 | `claude mcp list`; then `claude mcp add-json --scope local vicjam -` fed the placeholder entry from `.mcp.json`, followed by `claude mcp list` | Project entry initially pending approval. Isolated local entry reported `Connected`. No Claude session. |
| OpenCode2 2.6.6 | `opencode2 debug config --standalone`; `opencode2 serve --hostname 127.0.0.1 --port 48766` in an isolated profile and authenticated `GET /api/mcp` on that private server with `location[directory]` set to the scratch project | Parsed `mcp.servers` and reported `vicjam` connected to the Worker. Cold `mcp list --standalone` printed `No MCP servers configured`; don't count that as a connection test. No model turn. |

Two throwaway Pi `openai-codex/gpt-6-luna` runs in Orca used `--no-session`, synthetic data, and only the tested MCP tool surface. The board-operations skill was explicitly loaded as context. The built-in writer read `inner` at revision 42, previewed `Validate RFC` at revision 43, reread 42 with no change, committed the explicitly authorized batch, then reread the saved 43 and the new label. A direct Worker read confirmed the stored revision. The adapter attempt's limitation is in the table. Both Orca smoke terminals were closed. No other model sessions ran.

The focused CLI and Worker checks passed (5 tests). They cover save → reopen through the editor's file importer, no clobber, graph/preview/commit/replay, stale and revoked grants, Access/board header separation, redirect refusal in the CLI, and local MCP error categorization. No browser was needed to reopen the fixture.

```sh
npm --prefix app ci --prefer-offline --no-audit --no-fund
npm --prefix worker ci --prefer-offline --no-audit --no-fund
mkdir -p app/dist cli/dist
bun build --compile --no-compile-autoload-dotenv --no-compile-autoload-bunfig ./cli/vicjam.mts --outfile ./cli/dist/vicjam
(cd worker && WRANGLER_SEND_METRICS=false VICJAM_TEST_BIN="$PWD/../cli/dist/vicjam" \
  node --test --test-concurrency=1 --test-reporter=spec ../cli/vicjam.test.mts test/mcp.test.ts)
```

## Hosted Access boundary probe

The [#103 run](https://github.com/victoryforphil/vic-jam/pull/123) saw 403 `application/json` on MCP initialize both with and without a cached Access token, with neither Vic Jam denial code. Its authenticated root rerun saw 403 `text/plain`, not the 200 reported after the original login. Those generic denials did not identify the rejecting layer.

[#120](https://github.com/victoryforphil/vic-jam/issues/120) repeated the comparison on 2026-12-22 from the approved Linux workstation using Node 25.9.0 and cloudflared 2026.12.2. No proxy or debug options were detected in the process environment. The same nonexistent board ID and fake-format grants were used for every MCP request:

| Request | Anonymous | Approved cached session (`Cf-Access-Token`) |
| --- | --- | --- |
| `GET /` | 302 `text/html` `REDIRECT_REFUSED` | 200 `text/html` |
| `POST /mcp` `initialize` | 302 `text/html` `REDIRECT_REFUSED` | 403 `application/json` `BOARD_ACCESS_DENIED` |
| `POST /mcp` `tools/list` | 302 `text/html` `REDIRECT_REFUSED` | 403 `application/json` `BOARD_ACCESS_DENIED` |

The anonymous redirects are consistent with Access challenging before the Worker. `BOARD_ACCESS_DENIED` shows the cached session passed the Worker's site Access check, then failed board authorization as intended. The probe did not reproduce #103's generic 403, and there is no evidence of a client configuration bug. It did not verify an MCP handshake, tool discovery, or a graph read. `tools/list` here is an independent denial check, not a discovery test. Valid-board verification requires separate authorization and a dedicated synthetic board with a viewer grant.

### Repeat on an approved workstation

Run from the repository root in a trusted Linux shell with tracing and request debugging off, Node and `bwrap` installed, and cloudflared 2026.12.2 with an already approved cached session:

```sh
node --check scripts/probe-hosted-mcp-access.mjs
(ulimit -c 0 && node scripts/probe-hosted-mcp-access.mjs /absolute/path/to/cloudflared)
```

The [probe](../../scripts/probe-hosted-mcp-access.mjs) captures `cloudflared access token --app https://jam.victoryfor.dev/` via a private stdout pipe. Do not run the token command on its own. This cloudflared version discovers the app at the site and checks signed metadata against the Access team's public keys, without following redirects or opening a login. The read-only mount preserves the cache even if cloudflared tries to remove a stale entry. If no usable session is returned, the probe skips authenticated requests and stops; it never tries to log in. If proxy or runtime options are present, it stops rather than altering routing.

The probe sends the session token only as `Cf-Access-Token` to the exact HTTPS site. It refuses all redirects and reports only status, allowlisted media type, and a fixed error category. It makes no tool calls and never prints raw headers or bodies. Exit 0 means both MCP methods showed a site challenge or `ACCESS_REQUIRED` anonymously and `BOARD_ACCESS_DENIED` with the cached session. A generic 403 still does not identify a policy. If it recurs, ask the Access owner to correlate the existing Access and edge security events with Worker arrival for `/` and `/mcp`; the Worker is configured to handle `/mcp` before static assets and independently verifies the Access assertion. Do not change policies, use a public fallback, or attach request contents or credentials to a report.
