import assert from "node:assert/strict";
import { test } from "node:test";
import { plan } from "./changes.mjs";

const pr = { pull_request: { base: { sha: "base" }, head: { sha: "tip" } } };
const push = { before: "old", after: "new" };
const full = ["web", "desktop", "service", "format", "preview"];
const app = ["web", "desktop", "service"];
const rust = ["web", "desktop", "format"];

for (const [paths, expected] of [
  [["README.md", "docs/verification/example.png", ".agent/skills/example/SKILL.md"], []],
  [["docs/a.md", "worker/src/index.ts"], ["service", "preview"]],
  [["worker/package-lock.json"], ["service", "preview"]],
  [["worker/previews/router.mjs", "scripts/preview/plan.mjs"], ["preview"]],
  [["Dockerfile", "compose.yaml"], ["web"]],
  [["crates/gateway/src/main.rs"], ["web", "format"]],
  [["app/src-tauri/src/main.rs"], ["desktop", "format"]],
  [["app/src-tauri/Cargo.toml"], rust],
  [["crates/bridge-core/src/lib.rs"], rust],
  [["Cargo.lock"], rust],
  [["app/package-lock.json"], app],
  [["app/src/board/model.ts"], app],
  [["app/test/board-probe.ts"], ["service"]],
  [["app/src-tauri/icons/icon.png", "worker/src/room.ts"], ["desktop", "service", "format", "preview"]],
  [[".github/workflows/preview-build.yml"], full],
  [["scripts/ci/changes.mjs"], full],
  [["unknown-input"], full],
]) {
  test(paths.join(" + "), () => {
    for (const event of [pr, push]) {
      const result = plan(event, () => paths.join("\0") + "\0");
      assert.deepEqual(Object.keys(result).filter(name => result[name]), expected);
    }
  });
}

test("PR uses merge base, push uses prior tip; moves out of app still count beyond 300 paths", () => {
  const files = [...Array(301).fill("docs/example\nfile"), "app/src/old.ts", "docs/old.ts"];
  for (const [event, range] of [[pr, "base...tip"], [push, "old..new"]]) {
    let command;
    const result = plan(event, args => {
      command = args;
      return files.join("\0") + "\0";
    });
    assert.ok(command.includes(range));
    assert.ok(command.includes("--no-renames"));
    assert.deepEqual(Object.keys(result).filter(name => result[name]), app);
  }
});

test("unavailable prior tip never suppresses checks", () => {
  const result = plan(push, () => { throw new Error("missing commit"); });
  assert.deepEqual(Object.keys(result).filter(name => result[name]), full);
});
