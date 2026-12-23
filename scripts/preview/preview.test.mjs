import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, symlinkSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isCleanup, resolveTarget } from "./plan.mjs";
import { parseDeployment, requireAccess, previewLinks, removePreview } from "./publish.mjs";
import { validateSite } from "./site.mjs";

const repo = { full_name: "example/board", owner: { login: "example" }, default_branch: "main" };
const sha = "a".repeat(40);
const run = {
  event: "pull_request", head_branch: "diagram", head_sha: sha, head_repository: repo,
  path: ".github/workflows/preview-build.yml", conclusion: "success",
};
const pr = {
  number: 123, state: "open", author_association: "OWNER", base: { ref: "main" }, labels: [],
  head: { repo, sha, ref: "diagram" },
};
const event = { repository: repo, workflow_run: run };

test("only successful trusted current-head builds may publish", () => {
  assert.equal(resolveTarget(event, () => [pr]), "pr-123");
  for (const change of [{ conclusion: "failure" }, { head_repository: {} }, { path: "other.yml" },
    { head_sha: "b".repeat(40) }, { event: "pull_request_target" }, { head_branch: "other" }]) {
    assert.equal(resolveTarget({ ...event, workflow_run: { ...run, ...change } }, () => [pr]), undefined);
  }
  for (const change of [{ state: "closed" }, { author_association: "NONE" }, { head: { ...pr.head, repo: {} } }]) {
    assert.equal(resolveTarget(event, () => [{ ...pr, ...change }]), undefined);
  }
});

test("local branches and a late ci-none label block publication, not prior cleanup", () => {
  const suppressed = { ...pr, labels: [{ name: "ci-verify" }, { name: "ci-none" }] };
  assert.equal(resolveTarget(event, () => [suppressed]), undefined);
  const ref = "vfp/agent/local-test";
  assert.equal(resolveTarget({ ...event, workflow_run: { ...run, head_branch: ref } },
    () => [{ ...pr, head: { ...pr.head, ref } }]), undefined);
  assert.equal(resolveTarget({ repository: repo, inputs: { closed_pr: "123" } },
    () => ({ ...suppressed, state: "closed" })), "pr-123");
});

test("a stale main run cannot overwrite the stable preview", () => {
  const main = { ...event, workflow_run: { ...run, event: "push", head_branch: "main" } };
  assert.equal(resolveTarget(main, () => ({ sha })), "main");
  assert.equal(resolveTarget(main, () => ({ sha: "newer" })), undefined);
});

test("cleanup after merge or close skips a reopened PR and supports a manual retry", () => {
  const close = { ...event, workflow_run: {
    ...run, path: ".github/workflows/preview-close.yml", display_title: "Close preview for PR 123",
  } };
  const manual = { repository: repo, inputs: { closed_pr: "123" } };
  for (const trigger of [close, manual]) {
    assert.equal(isCleanup(trigger), true);
    assert.equal(resolveTarget(trigger, path => {
      assert.equal(path, "pulls/123");
      return { ...pr, state: "closed" };
    }), "pr-123");
    assert.equal(resolveTarget(trigger, () => pr), undefined);
  }
  assert.throws(() => resolveTarget({ repository: repo, inputs: { closed_pr: "main" } }), /Invalid/);
});

test("close signals cannot authorize cleanup for a fork, an unrelated base or a malformed target", () => {
  const signal = { ...run, path: ".github/workflows/preview-close.yml", display_title: "Close preview for PR 123" };
  assert.equal(isCleanup(event), false);
  for (const change of [{ head_repository: {} }, { event: "push" }, { conclusion: "failure" },
    { path: "other.yml" }, { display_title: "Close preview for PR 123/../../main" }, { display_title: "" }]) {
    assert.equal(resolveTarget({ ...event, workflow_run: { ...signal, ...change } }, () => assert.fail()), undefined);
  }
  for (const change of [{ head: { repo: {} } }, { base: { ref: "other" } }]) {
    assert.equal(resolveTarget({ ...event, workflow_run: signal }, () => ({ ...pr, state: "closed", ...change })), undefined);
  }
});

test("cleanup retries transient errors, accepts absent previews and protects main", async () => {
  let attempts = 0;
  await removePreview("pr-123", async (url, options) => {
    assert.equal(options.method, "DELETE");
    assert.ok(url.endsWith("/vic-jam-preview/previews/pr-123"));
    attempts++;
    if (attempts === 1) throw new Error("network");
    return Response.json({ errors: [{ code: 10025 }] }, { status: 404 });
  }, async () => {});
  assert.equal(attempts, 2);
  await assert.rejects(removePreview("main"), /Only PR/);
  await assert.rejects(removePreview("pr-123", async () => Response.json({}, { status: 403 }), async () => {}), /403/);
});

test("only the configured Worker and verified Access challenge are accepted", async () => {
  const latest = "https://pr-123-vic-jam-preview.example.workers.dev";
  const exact = "https://123abc45-vic-jam-preview.example.workers.dev";
  const response = { preview: { name: "pr-123", urls: [latest] }, deployment: { urls: [exact] } };
  assert.deepEqual(previewLinks(response, "pr-123", "example"), { latest, exact });
  assert.throws(() => previewLinks(response, "pr-123", "unrelated"));
  await requireAccess(latest, async () => Response.redirect("https://team.cloudflareaccess.com/cdn-cgi/access/login/example"));
  await assert.rejects(requireAccess(latest, async () => new Response("public")), /challenge/);
  await assert.rejects(requireAccess(latest, async () => Response.redirect("https://example.org/")), /challenge/);
});

test("only a bounded static Vite artifact is accepted", t => {
  const root = mkdtempSync(join(tmpdir(), "vic-jam-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "assets"));
  writeFileSync(join(root, "index.html"), "<html>");
  assert.throws(() => validateSite(root), /Missing/);
  writeFileSync(join(root, "assets/main.js"), "export {}");
  validateSite(root);
  for (const name of ["_redirects", "wrangler.json", "assets/.env", "assets/evil.js.map"]) {
    writeFileSync(join(root, name), "invalid");
    assert.throws(() => validateSite(root), /Unexpected/);
    rmSync(join(root, name));
  }
  symlinkSync(join(root, "index.html"), join(root, "assets/alias.js"));
  assert.throws(() => validateSite(root), /Unexpected/);
});

test("the app's public files and early theme script pass the upload guard", t => {
  const app = new URL("../../app/", import.meta.url);
  const root = mkdtempSync(join(tmpdir(), "vic-jam-public-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL("public/", app), root, { recursive: true });
  cpSync(new URL("index.html", app), join(root, "index.html"));
  validateSite(root);
  const boot = /<script vite-ignore src="\/([^"]+)"><\/script>/.exec(readFileSync(new URL("index.html", app), "utf8"));
  assert.ok(boot && existsSync(join(root, boot[1])), "early theme script is missing from app/public");
});

test("asset progress logs and routing propagation do not corrupt preview validation", async () => {
  const result = parseDeployment('Uploaded 3 files\n{\n  "preview": {"name":"main"}\n}\n');
  assert.equal(result.preview.name, "main");
  assert.throws(() => parseDeployment("Upload failed"), /no deployment/);
  let attempts = 0;
  await requireAccess("https://example.workers.dev", async () => {
    if (++attempts === 1) return new Response("1042", { status: 404 });
    return Response.redirect("https://team.cloudflareaccess.com/cdn-cgi/access/login/site");
  }, async () => {});
  assert.equal(attempts, 2);
});
