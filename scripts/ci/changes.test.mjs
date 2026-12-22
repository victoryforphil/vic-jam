import assert from "node:assert/strict";
import { test } from "node:test";
import { plan } from "./changes.mjs";

const pr = { action: "synchronize", pull_request: { base: { sha: "base" }, head: { sha: "tip" }, labels: [] } };
const push = { ref: "refs/heads/main", before: "old", after: "new" };
const linux = ["web", "frontend", "service", "format", "preview"];
const app = ["web", "frontend", "service"];
const rust = ["web", "format", "desktop"];

function selected(event, files) {
  const jobs = plan(event, () => files.join("\0") + "\0");
  return Object.keys(jobs).filter(name => jobs[name]);
}

for (const [paths, expected] of [
  [["README.md", "docs/verification/example.png", ".agent/skills/example/SKILL.md"], []],
  [["docs/a.md", "worker/src/index.ts"], ["service", "preview"]],
  [["worker/package-lock.json"], ["service", "preview"]],
  [["worker/previews/router.mjs", "scripts/preview/plan.mjs"], ["preview"]],
  [["Dockerfile", "compose.yaml"], ["web"]],
  [["crates/gateway/src/main.rs"], rust],
  [["app/src-tauri/src/main.rs"], ["format", "desktop"]],
  [["app/src-tauri/Cargo.toml"], ["web", "format"]],
  [["app/src-tauri/tauri.conf.json"], ["format"]],
  [["crates/bridge-core/src/lib.rs"], rust],
  [["Cargo.lock"], ["web", "format"]],
  [["app/package-lock.json"], app],
  [["app/src/board/model.ts"], app],
  [["app/test/board-probe.ts"], ["service"]],
  [["app/src-tauri/icons/icon.png", "worker/src/room.ts"], ["service", "format", "preview"]],
  [["app/src/main.tsx", "docs/demo.rs", "README.md"], [...app, "desktop"]],
  [["docs/demo.RS", "docs/demo.rs.md"], []],
  [[".github/workflows/preview-build.yml"], linux],
  [["scripts/ci/changes.mjs"], linux],
  [["unknown-input"], linux],
]) {
  test(paths.join(" + "), () => {
    assert.deepEqual(selected(pr, paths), expected);
    assert.deepEqual(selected(push, paths), [...new Set([...expected, "desktop"])]);
  });
}

test("only the exact label requests desktop on an existing PR and later updates", () => {
  for (const name of ["ci-desktop", "CI-Desktop", "ci-desktop-extra", "review"]) {
    const label = { name };
    const labeled = { ...pr, pull_request: { ...pr.pull_request, labels: [label] } };
    const add = { ...labeled, action: "labeled", label };
    const desktop = name === "ci-desktop" ? ["desktop"] : [];
    assert.deepEqual(selected(add, ["app/src/main.tsx"]), desktop);
    assert.deepEqual(selected(add, ["crates/gateway/src/main.rs"]), []);
    assert.deepEqual(selected(labeled, ["README.md"]), desktop);
    assert.deepEqual(selected(labeled, ["app/index.html"]), [...app, ...desktop]);
  }
  assert.deepEqual(selected(pr, ["README.md"]), []);
});

test("PR uses merge base, push uses prior tip; moves beyond 300 paths still count", () => {
  const files = [...Array(301).fill("docs/example\nfile"), "app/src/old.ts", "docs/old.ts", "docs/removed.rs"];
  for (const [event, range] of [[pr, "base...tip"], [push, "old..new"]]) {
    let command;
    const result = plan(event, args => {
      command = args;
      return files.join("\0") + "\0";
    });
    assert.ok(command.includes(range));
    assert.ok(command.includes("--no-renames"));
    assert.deepEqual(Object.keys(result).filter(name => result[name]), [...app, "desktop"]);
  }
});

test("unknown history expands Linux coverage but cannot opt a PR into macOS", () => {
  const missing = () => { throw new Error("missing commit"); };
  const result = plan(pr, missing);
  assert.deepEqual(Object.keys(result).filter(name => result[name]), linux);
  assert.equal(plan(push, missing).desktop, true);
  assert.equal(plan({ ...pr, action: "labeled", label: { name: "ci-desktop" } }, missing).desktop, true);
});
