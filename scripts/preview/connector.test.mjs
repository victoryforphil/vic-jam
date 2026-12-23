import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const connector = fileURLToPath(new URL("app/public/assets/vicjam-mcp.mjs", root));
const id = "14bff940-b248-4e2a-a878-e34ae5fabac9";
const url = "https://jam.victoryfor.dev/b/" + id;
const rpc = (id, method, params) => ({ jsonrpc: "2.0", id, method, params });
const call = { name: "board_graph", arguments: {} };

test("the handoff in Settings and MCP is the checked-in portable skill", () => {
  execFileSync(process.execPath, ["scripts/sync-mcp-guide.mjs", "--check"], { cwd: root });
});

test("reject review URLs, credentials, alternate hosts and extra arguments before connecting", () => {
  for (const args of [[url + "?key=private"], [url + "#view=secret"], [url.replace(".dev", ".dev.invalid")], [url, "secret"]]) {
    const result = spawnSync(process.execPath, [connector, ...args], { encoding: "utf8", input: "" });
    assert.equal(result.status, 2);
    assert.doesNotMatch(result.stderr, /private|secret|invalid/);
  }
});

// Exercise the downloaded file as a separate process. Nothing in the test can open a real login.
function connect(messages, mode = "ok") {
  const mocks = `
    import child from "node:child_process";
    import { syncBuiltinESMExports } from "node:module";
    let ready = false, session;
    child.execFile = (file, args, opts, done) => {
      if (file !== "cloudflared" || args[0] !== "access" || args.at(-1) !== "https://jam.victoryfor.dev/") throw Error();
      if (args[1] === "login" && args[2] === "--quiet") ready = true;
      process.stderr.write(args[1] + " ");
      if (!ready) return done(new Error("no session"));
      done(null, { stdout: "secret.secret.secret" });
    };
    syncBuiltinESMExports();
    global.fetch = async (url, options) => {
      const { headers, body, redirect } = options;
      const data = JSON.parse(body);
      if (redirect !== "manual" || url !== "https://jam.victoryfor.dev/mcp" ||
          headers["X-Vic-Jam-Board-ID"] !== "${id}" || headers["Cf-Access-Token"] !== "secret.secret.secret" ||
          !headers["X-Vic-Jam-Agent"] || body.includes("secret")) throw Error();
      session ??= headers["X-Vic-Jam-Agent"];
      if (session !== headers["X-Vic-Jam-Agent"]) throw Error();
      if ("${mode}" === "redirect") return new Response("private login page", { status: 302 });
      if ("${mode}" === "denied") return Response.json({ code: "MCP_ACCESS_REQUIRED" }, { status: 403 });
      if ("${mode}" === "stream") {
        const lines = [": ping", "", "event: message", 'data: {"method":"notifications/progress"}', "",
          'data: {"id":"other","result":{}}', "", "event: message", 'data: {"id":' + data.id + ',',
          'data: "result":{"content":[{"type":"text","text":"board_graph"}]}}', "", ""];
        const bytes = new TextEncoder().encode(lines.join("\\r\\n"));
        const stream = new ReadableStream({ start(c) {
          c.enqueue(bytes.slice(0, 31)); c.enqueue(bytes.slice(31)); c.close();
        } });
        return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
      }
      return Response.json({ id: data.id, result: { content: [{ type: "text", text: data.params.name }] } });
    };`;
  const result = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(mocks), connector, url],
    { input: messages.map(message => JSON.stringify(message) + "\n").join(""), encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /secret|private login page/);
  return { calls: result.stderr.trim(), replies: result.stdout.trim().split("\n").map(line => JSON.parse(line).result) };
}

test("discovery is offline, login is lazy and one connector keeps one seat", () => {
  const { calls, replies } = connect([rpc(1, "initialize", { protocolVersion: "2025-06-18" }),
    rpc(undefined, "notifications/initialized"), rpc(2, "tools/list"), rpc(undefined, "tools/call", call)]);
  assert.equal(calls, "");
  assert.equal(replies.length, 2);
  assert.equal(replies[0].protocolVersion, "2025-06-18");
  assert.deepEqual(replies[1].tools.map(t => t.name), ["board_guide", "board_graph", "board_preview", "board_commit"]);
  const live = connect([rpc(3, "tools/call", call), rpc(4, "tools/call", call)]);
  assert.equal(live.calls, "token login token token");
  assert.deepEqual(live.replies.map(item => item.content[0].text), ["board_graph", "board_graph"]);
});

test("sign-in and missing permission have distinct, actionable errors", () => {
  for (const [mode, pattern] of [["redirect", /cloudflared access login/], ["denied", /Settings → Agents/]]) {
    const { replies: [item] } = connect([rpc(1, "tools/call", call)], mode);
    assert.equal(item.isError, true);
    assert.match(item.content[0].text, pattern);
  }
});

test("hosted SSE responses skip notifications and match the call across multiline frames", () => {
  const { replies: [item] } = connect([rpc(18, "tools/call", call)], "stream");
  assert.equal(item.content[0].text, "board_graph");
});
