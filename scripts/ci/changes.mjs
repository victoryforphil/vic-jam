import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const linux = ["web", "frontend", "service", "format", "preview"];

function checks(path) {
  if (/^(docs\/|\.agent\/skills\/|README\.md$|AGENTS\.md$|LICENSE$)/.test(path)) return [];
  if (/^(Dockerfile|compose\.yaml|\.dockerignore|scripts\/check-gateway\.mjs)$/.test(path)) return ["web"];
  if (path.startsWith("crates/gateway/")) return ["web", "format"];
  if (/^(crates\/bridge-core\/|Cargo\.(toml|lock)$|app\/src-tauri\/Cargo\.toml$)/.test(path)) {
    return ["web", "format"];
  }
  if (path.startsWith("app/src-tauri/")) return ["format"];
  if (path.startsWith("app/test/")) return ["service"];
  if (path.startsWith("app/")) return ["web", "frontend", "service"];
  if (path.startsWith("scripts/preview/") || path.startsWith("worker/previews/")) return ["preview"];
  if (path.startsWith("worker/")) return ["service", "preview"];
  // Workflow edits and unknown inputs must not silently lose coverage.
  return linux;
}

export function plan(event, git) {
  const pr = event.pull_request;
  const labelOnly = event.action === "labeled";
  const jobs = { web: false, frontend: false, service: false, format: false, preview: false, desktop: false };
  if (labelOnly && event.label.name !== "ci-desktop") return jobs;

  const range = pr ? `${pr.base.sha}...${pr.head.sha}` : `${event.before}..${event.after}`;
  let paths;
  try {
    // Include both sides of moves, even across boundaries. Never split filenames on whitespace.
    paths = git(["diff", "--name-only", "--no-renames", "-z", range, "--"]).split("\0").filter(Boolean);
  } catch (error) {
    console.warn("Cannot determine changed files; assuming all Linux inputs changed:", error.message);
  }

  const rust = paths?.some(path => path.endsWith(".rs"));
  if (labelOnly) {
    // A Rust diff already schedules desktop on the normal PR run.
    jobs.desktop = !rust;
    return jobs;
  }

  jobs.desktop = pr ? Boolean(rust || pr.labels.some(label => label.name === "ci-desktop"))
    : event.ref === "refs/heads/main";
  for (const job of paths ? paths.flatMap(checks) : linux) jobs[job] = true;
  return jobs;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const jobs = plan(event, args => execFileSync("git", args, { encoding: "utf8" }));
  for (const [name, run] of Object.entries(jobs)) {
    console.log(`${name}: ${run ? "run" : "skip"}`);
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${run}\n`);
  }
}
