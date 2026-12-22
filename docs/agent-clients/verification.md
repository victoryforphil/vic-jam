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

## Hosted read-only probe

A private subprocess pipe captured the approved Access session token from `cloudflared`; the probe sent `Cf-Access-Token` only to `https://jam.victoryfor.dev` and refused redirects. With a fake board grant and a synthetic board ID, `POST /mcp` initialize returned 403 `application/json` both with and without the Access token. Both responses were generic denials, not Vic Jam's `BOARD_ACCESS_DENIED` or `ACCESS_REQUIRED`. The earlier reported authenticated root 200 was not reproduced: the rerun returned 403 `text/plain`. This run could not distinguish successful site Access followed by board denial from a request denied before the Worker. No hosted tool discovery, board reads, or changes were verified. [#120 tracks the missing hosted check](https://github.com/victoryforphil/vic-jam/issues/120).
