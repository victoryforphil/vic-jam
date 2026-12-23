import assert from "node:assert/strict";
import test from "node:test";
import { agentSetup, readAgentAccess, timeLeft } from "./agent-access.ts";
import { BoardServiceError, boardService } from "./cloud.ts";

const id = "0a1b2c3d-0000-4000-8000-000000000001";
const site = "https://jam.victoryfor.dev";

test("only a complete answer says what agents may do", () => {
  assert.deepEqual(readAgentAccess({ scope: "off", expiresAt: 0 }), { scope: "off", expiresAt: 0 });
  assert.deepEqual(readAgentAccess({ scope: "edit", expiresAt: 5, more: 1 }), { scope: "edit", expiresAt: 5 });
  for (const bad of [null, [], {}, { scope: "admin", expiresAt: 5 }, { scope: "read" }, { scope: "read", expiresAt: 0 }, { scope: "read", expiresAt: "5" }]) {
    assert.throws(() => readAgentAccess(bad), /Invalid/, JSON.stringify(bad));
  }
});

test("the time left never rounds up", () => {
  const minute = 60_000;
  assert.equal(timeLeft(24 * 60 * minute - 1, 0), "23 h 59 min left");
  assert.equal(timeLeft(5 * minute, 0), "5 min left");
  assert.equal(timeLeft(minute - 1, 0), "less than a minute left");
});

test("setup names this drawing and holds nothing secret", () => {
  const setup = agentSetup(id), url = `${site}/b/${id}`;
  assert.equal(setup.command, `codex mcp add vicjam-0a1b2c3d -- node "$HOME/Downloads/vicjam-mcp.mjs" ${url}`);
  assert.equal(setup.remove, "codex mcp remove vicjam-0a1b2c3d");
  assert.deepEqual(JSON.parse(setup.config).mcpServers["vicjam-0a1b2c3d"].args.at(-1), url);
  for (const word of [url, "vicjam-0a1b2c3d", "board_guide", "board_graph", "board_preview", "board_commit"]) assert.ok(setup.prompt.includes(word), word);
  assert.doesNotMatch(Object.values(setup).join("\n"), /Bearer|Authorization|#view=|[a-f0-9]{64}/);
  for (const bad of ["draft-a", `${id}; rm`, id.toUpperCase()]) assert.throws(() => agentSetup(bad), /cloud drawing/);
});

test("reading access never changes it, and a change sends only the scope", async t => {
  let reply = () => Response.json({ scope: "read", expiresAt: 9 });
  const calls = t.mock.method(globalThis, "fetch", (_url: string, _init: RequestInit) => reply());
  const service = boardService(site);
  assert.deepEqual(await service.agentAccess(id), { scope: "read", expiresAt: 9 });
  await service.agentAccess(id, "off");
  assert.deepEqual(calls.mock.calls.map(({ arguments: [url, init] }) => [init!.method, url, init!.body]), [
    ["GET", `${site}/api/boards/${id}/mcp-access`, undefined], ["POST", `${site}/api/boards/${id}/mcp-access`, '{"scope":"off"}'],
  ]);
  assert.ok(calls.mock.calls.every(({ arguments: [, init] }) => !new Headers(init!.headers).has("Authorization")));
  reply = () => Response.json({ error: "Not found" }, { status: 404 });
  await assert.rejects(service.agentAccess(id), (error: BoardServiceError) => error.status === 404);
});
