import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const all = ["web", "desktop", "service", "format", "preview"];

function checks(path) {
  if (/^(docs\/|\.agent\/skills\/|README\.md$|AGENTS\.md$|LICENSE$)/.test(path)) return [];
  if (/^(Dockerfile|compose\.yaml|\.dockerignore|scripts\/check-gateway\.mjs)$/.test(path)) return ["web"];
  if (path.startsWith("crates/gateway/")) return ["web", "format"];
  if (/^(crates\/bridge-core\/|Cargo\.(toml|lock)$|app\/src-tauri\/Cargo\.toml$)/.test(path)) {
    return ["web", "desktop", "format"];
  }
  if (path.startsWith("app/src-tauri/")) return ["desktop", "format"];
  if (path.startsWith("app/test/")) return ["service"];
  if (path.startsWith("app/")) return ["web", "desktop", "service"];
  if (path.startsWith("scripts/preview/") || path.startsWith("worker/previews/")) return ["preview"];
  if (path.startsWith("worker/")) return ["service", "preview"];
  // Workflow edits and unknown inputs must not silently lose coverage.
  return all;
}

export function plan(event, git) {
  const pr = event.pull_request;
  const range = pr ? `${pr.base.sha}...${pr.head.sha}` : `${event.before}..${event.after}`;
  let selected;
  try {
    // Include both sides of moves, even across boundaries. Never split filenames on whitespace.
    const paths = git(["diff", "--name-only", "--no-renames", "-z", range, "--"]);
    selected = new Set(paths.split("\0").filter(Boolean).flatMap(checks));
  } catch (error) {
    // A force push can remove the previous tip from the checkout.
    console.warn("Cannot determine changed files; running all checks:", error.message);
    selected = new Set(all);
  }
  return Object.fromEntries(all.map(name => [name, selected.has(name)]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const jobs = plan(event, args => execFileSync("git", args, { encoding: "utf8" }));
  for (const [name, run] of Object.entries(jobs)) {
    console.log(`${name}: ${run ? "run" : "skip"}`);
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${run}\n`);
  }
}
