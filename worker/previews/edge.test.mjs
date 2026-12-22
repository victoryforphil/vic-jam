import assert from "node:assert/strict";
import { test } from "node:test";
import { manage } from "./control.mjs";
import { serve } from "./router.mjs";
import { changeHost } from "../../scripts/preview/hosts.mjs";

const env = {
  CONTROL_CLIENT: "publisher", ZONE_ID: "test", ZONE_TOKEN: "zone",
  ORIGIN_CLIENT: "origin", ORIGIN_SECRET: "static-only",
};
const accepted = () => true;
const rejected = () => false;
const control = "https://jam-control.victoryfor.dev";
const review = "https://jam-pr-123.victoryfor.dev";
const operation = (method, path = "/pr-123") => new Request(control + path, { method });

test("the broker rejects missing identity, invalid names and arbitrary hosts before any API call", async () => {
  const denied = await manage(operation("PUT"), env, assert.fail);
  assert.equal(denied.status, 403);
  for (const req of [operation("GET"), operation("PUT", "/main"), operation("DELETE", "/pr-001"),
    operation("PUT", "/pr-1?name=example"), new Request(review + "/pr-123", { method: "PUT" })]) {
    assert.equal((await manage(req, env, assert.fail, accepted)).status, 403);
  }
});

test("create, retry and cleanup touch only the marked host and exact Worker route", async () => {
  const records = [];
  const routes = [];
  const changes = [];
  function api(_, path, method = "GET", data) {
    const values = path.startsWith("dns_records") ? records : routes;
    if (method === "GET") return values;
    changes.push([path, method]);
    if (method === "POST") values.push({ ...data, id: "owned" });
    if (method === "DELETE") values.pop();
  }
  const call = method => manage(operation(method), env, api, accepted);
  for (let i = 0; i < 2; i++) assert.equal((await call("PUT")).status, 204);
  assert.equal(records[0].name, "jam-pr-123.victoryfor.dev");
  assert.equal(routes[0].pattern, "jam-pr-123.victoryfor.dev/*");
  assert.equal(routes[0].script, "vic-jam-review-router");
  const owned = records[0];
  records[0] = { ...owned, comment: "someone else" };
  assert.equal((await call("DELETE")).status, 409);
  records[0] = owned;
  routes[0].script = "some-other-service";
  assert.equal((await call("PUT")).status, 409);
  routes[0].script = "vic-jam-review-router";
  for (let i = 0; i < 2; i++) assert.equal((await call("DELETE")).status, 204);
  assert.deepEqual(changes, [["workers/routes", "POST"], ["dns_records", "POST"],
    ["dns_records/owned", "DELETE"], ["workers/routes/owned", "DELETE"]]);
});

test("the review router has no board service, fallthrough or browser credential forwarding", async () => {
  const request = new Request(review + "/assets/app.js?private=query", {
    headers: { Authorization: "Bearer board", Cookie: "session=sensitive" },
  });
  assert.equal((await serve(request, env, assert.fail, rejected)).status, 404);
  for (const url of [review + "/api/boards/sample", "https://jam.victoryfor.dev/", review + "/assets/a/b"]) {
    assert.equal((await serve(new Request(url), env, assert.fail, accepted)).status, 404);
  }
  const result = await serve(request, env, (url, options) => {
    assert.equal(url, "https://pr-123-vic-jam-preview.victoryforphil.workers.dev/assets/app.js");
    assert.deepEqual(Object.keys(options.headers).sort(), ["CF-Access-Client-Id", "CF-Access-Client-Secret"]);
    assert.equal(options.redirect, "manual");
    return new Response("script", { headers: { "Set-Cookie": "test", "Content-Type": "text/javascript" } });
  }, accepted);
  assert.equal(result.headers.has("Set-Cookie"), false);
  assert.equal(await result.text(), "script");
  for (const status of [302, 403, 404, 500]) {
    const missing = await serve(request, env, () => new Response(null, { status }), accepted);
    assert.equal(missing.status, 404);
  }
});

test("trusted client retries transient broker failures and never sends credentials to a custom target", async () => {
  const credentials = { JAM_CONTROL_ID: "client", JAM_CONTROL_SECRET: "token" };
  await assert.rejects(changeHost("main", "DELETE", credentials, assert.fail));
  await assert.rejects(changeHost("pr-1/path", "PUT", credentials, assert.fail));
  let calls = 0;
  const url = await changeHost("pr-123", "PUT", credentials, (endpoint, options) => {
    assert.equal(endpoint, control + "/pr-123");
    assert.equal(options.redirect, "error");
    return new Response(null, { status: ++calls === 1 ? 502 : 204 });
  }, async () => {});
  assert.equal(url, review);
  assert.equal(calls, 2);
});
