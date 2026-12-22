# Set up Vic Jam for an agent

Start offline with the [board-files skill](../../.agents/skills/vicjam-board-files/SKILL.md) and `./cli/vicjam.mts --help` (Node ≥22.19, no install). The skill walks through inspecting, validating, editing and reopening a synthetic `.vicjam.json`. See the [CLI reference](../designs/local-cli.md#run-or-install) for the standalone Bun build. For a published board or a synthetic MCP rehearsal, load [board operations](../../.agents/skills/vicjam-board-operations/SKILL.md).

## Local Streamable HTTP first

From the Vic Jam checkout:

```sh
npm --prefix worker ci --prefer-offline --no-audit --no-fund
repo=$PWD
sandbox=$(mktemp -d)
cp "$repo/docs/agent-clients/pi-builtin.mcp.json" "$sandbox/mcp.json"
(cd "$repo/worker" && WRANGLER_SEND_METRICS=false node test/client-rehearsal.ts -- \
  pi --agent-dir "$sandbox" mcp list)
```

Use Pi with built-in MCP (see versions below). This example uses a dedicated agent directory and does not require a model session. The runner starts a real local Worker on `127.0.0.1:48765` with fresh storage, publishes only `app/test/graph-board.json` as `rfc-18`, injects a synthetic viewer grant into the child environment and stops the Worker when the command exits. Port 48765 must be free. Run one rehearsal at a time. No app build, cloud login or browser is required. Use a dedicated client profile in addition to the scratch project when you want no user plugins, history or other servers; never run the rehearsal as an agent with access to real boards or secrets.

Copy the chosen example to the path below in a **new project**, or merge just its `vicjam` entry into existing config. Don't enable all routes together. For an interactive rehearsal substitute the client command for `pi mcp list`. Discover the three tools, read `board_graph({"sectionId":"inner"})` and follow the incoming `POST` edge from external ID `gateway` to `worker`. Viewer mode cannot preview or commit, even though discovery lists both tools.

For a **synthetic writer** rehearsal, pass `--writer` before the runner's `--` and add the `X-Vic-Jam-Review-Grant` header using the client syntax below, referencing `VICJAM_MCP_REVIEW_GRANT`. Read revision 42, preview the skill’s label edit, confirm the graph still says `Worker` at revision 42, explicitly authorize that exact batch, then commit and reread `Validate RFC` at revision 43. Delete the writer connection when done. Use separate client profiles for reading and writing, never a single combined grant config. Do not paste any values from client environments or review links into chat.

## Client recipes

| Client/version exercised | Example → destination | Load and discover | Header value syntax |
| --- | --- | --- | --- |
| Oh My Pi 19.8.9 | [OMP](omp.mcp.json) → `.omp/mcp.json` | `omp --only-mcp=vicjam`; use `/mcp list` in the TUI | `${NAME}` |
| Pi + **pi-mcp-adapter 2.5.1** | [adapter](pi-adapter.mcp.json) → `.pi/mcp.json` | `pi install -l npm:pi-mcp-adapter@2.5.1` (or one-off `pi -e npm:pi-mcp-adapter@2.5.1`); `/mcp tools` or `mcp({server:"vicjam"})`. If Pi itself has built-in MCP, start it with `--no-mcp` for this setup; the adapter owns discovery. | `${NAME}` |
| Pi **built-in MCP** 1.11.0 | [built-in](pi-builtin.mcp.json) → `.pi/mcp.json` | Start without pi-mcp-adapter; use `pi mcp list` or `/mcp`. Tools appear as `mcp__vicjam__board_graph`, `mcp__vicjam__board_preview` and `mcp__vicjam__board_commit`. Pi 0.80.2 has no built-in MCP. | `${NAME}` |
| Codex 0.174.0-alpha.17 | [Codex](codex.config.toml) → trusted project `.codex/config.toml`, or `config.toml` under a dedicated `CODEX_HOME` | `codex mcp list`; in a session use `/mcp`. The list command checks configuration, not a live tool inventory. | `env_http_headers` maps each header to the **variable name** |
| Claude Code 2.1.352 | [Claude Code](claude.mcp.json) → `.mcp.json` | `claude mcp list`; project config needs approval in that project. For a disposable local entry without starting a session: `jq -c '.mcpServers.vicjam' .mcp.json \| claude mcp add-json --scope local vicjam -`, then `claude mcp list`. This persists placeholders only in the active Claude config. | `${NAME}` |
| OpenCode2 2.6.6 | [OpenCode2](opencode.json) → `opencode.json` | `opencode2 debug config` then `opencode2 mcp list`; V2 uses `mcp.servers`, not the V1 `mcp` server map. An empty list on a cold location can be misleading; check again against the same running service. | `{env:NAME}` |

`${NAME}` and `{env:NAME}` above are literal config strings, not shell expansions. The `VICJAM_MCP_AUTHORIZATION` variable contains the *whole* header value, including `Bearer `; don't prepend it again. Never pass expanded values to the client's `--header`, `--env`, `-c`, or equivalent flags. Keep debug/tracing off. For a newly copied skill, place both skill directories under `.agents/skills/` for Pi/Codex, `.omp/skills/` for OMP or `.claude/skills/` for Claude Code. OpenCode2 also discovers `.agents/skills/` (its native path is `.opencode/skills/`). For a one-off Pi or OMP run, pass `--skill /path/to/SKILL.md`. The skills refer back to the Vic Jam repository for full reference material.

## Hosted use is opt-in

Prefer the [private CLI route](../designs/local-cli.md#private-cloud-api) for live boards until the client transport has been verified to refuse redirects with these headers. The CLI pins the trusted HTTPS origin and does not follow redirects. Obtain credentials outside the model from the board owner and an already approved Cloudflare Access session or service identity. Pass them from a trusted process or secret store, not a shell command containing a literal, a plaintext config, or a process with general model-controlled shell or environment tools. Separate the minimum viewer grant from any owner+review connection. Don't use shell tracing, inspect resolved configuration, or enable request/response debugging with real credentials.

All six routes above implement direct Streamable HTTP and can express the required headers. For a **redirect-refusing client deployment only**, use a separate copy of the client config: change the URL to exactly `https://jam.victoryfor.dev/mcp` and add the Access header with that client's variable syntax. Do not reuse the hosted profile on loopback. The mappings for a private injector are:

| HTTP header | Injected variable | When |
| --- | --- | --- |
| `Cf-Access-Token` | `VICJAM_ACCESS_TOKEN` | Approved application session JWT, captured privately from `cloudflared access token --app https://jam.victoryfor.dev/`. Don't run that command directly in a recorded terminal: it prints the JWT. |
| `CF-Access-Client-Id` and `CF-Access-Client-Secret` | `VICJAM_ACCESS_CLIENT_ID` and `VICJAM_ACCESS_CLIENT_SECRET` | Instead of the session header, only when the site's existing policy explicitly allows that service identity. |
| `X-Vic-Jam-Board-ID` | `VICJAM_MCP_BOARD_ID` | The selected board's ID, never a review URL. |
| `Authorization` | `VICJAM_MCP_AUTHORIZATION` | `Bearer ` plus the board's viewer or owner grant, **not** the Access token. |
| `X-Vic-Jam-Review-Grant` | `VICJAM_MCP_REVIEW_GRANT` | Raw independent active viewer grant for preview/commit only. The CLI's API, in contrast, sends `VICJAM_REVIEW_GRANT` in the JSON body. |

Send headers on `initialize`, discovery and calls. Access may challenge before the Worker. A Worker JSON `ACCESS_REQUIRED` means site authorization did not reach the Worker; `BOARD_ACCESS_DENIED` means site Access passed but that board/grant was denied. A generic 403 or an HTML response proves neither. Refuse all redirects; never forward client headers to an Access login page or switch to a public URL. Managed MCP OAuth is not enabled. The current release supplies no Vic Jam stdio server: although these clients can start stdio servers, **none** of the examples use one. `vicjam` is a CLI, not an MCP stdio program. If a client can't inject these headers safely or refuse redirects, use the CLI separately (or use only the loopback MCP rehearsal); don't fall back to legacy SSE or an unverified proxy. Native hosted redirect behavior was not certified for these six setups.

See [verification](verification.md) for exactly what ran, including the hosted 403 and [follow-up #120](https://github.com/victoryforphil/vic-jam/issues/120).

Upstream references: [OMP MCP](https://github.com/can1357/oh-my-pi/blob/main/docs/mcp-config.md) · [Pi adapter package](https://pi.dev/packages/pi-mcp-adapter) · [Pi built-in MCP](https://pi.dev/docs/latest/mcp) · [Codex settings](https://developers.openai.com/codex/config-reference/) · [Claude Code MCP](https://code.claude.com/docs/en/mcp) · [OpenCode MCP](https://opencode.ai/docs/mcp-servers/) · [Vic Jam MCP contract](../designs/agent-interface.md#mcp-client-contract).
