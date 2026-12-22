import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function github(path, args = []) {
  const result = execFileSync("gh", ["api", "repos/" + process.env.GITHUB_REPOSITORY + "/" + path, ...args], {
    encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME, GH_TOKEN: process.env.GH_TOKEN },
  });
  return result && JSON.parse(result);
}

export function eventData() {
  return JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
}

const closePath = ".github/workflows/preview-close.yml";

export function isCleanup(event) {
  return !event.workflow_run || event.workflow_run.path === closePath;
}

export function resolveTarget(event, get = github) {
  const repo = event.repository.full_name;
  if (event.repository.default_branch !== "main") return;
  const run = event.workflow_run;
  if (run && (run.conclusion !== "success" || run.head_repository?.full_name !== repo)) return;
  if (isCleanup(event)) {
    // The signal supplies a candidate number only. GitHub's current PR is authoritative.
    if (run && run.event !== "pull_request") return;
    const number = run
      ? /^Close preview for PR ([1-9]\d{0,8})$/.exec(run.display_title)?.[1]
      : event.inputs?.closed_pr;
    if (run && !number) return;
    if (!/^[1-9]\d{0,8}$/.test(String(number))) throw new Error("Invalid closed PR number");
    const pr = get("pulls/" + number);
    if (pr.head.repo?.full_name === repo && pr.base.ref === "main" && pr.state === "closed") {
      return "pr-" + number;
    }
    return;
  }
  if (run.path !== ".github/workflows/preview-build.yml" || !/^[a-f0-9]{40}$/.test(run.head_sha)) return;
  if (["push", "workflow_dispatch"].includes(run.event) && run.head_branch === "main") {
    if (get("commits/main").sha === run.head_sha) return "main";
    return;
  }
  if (run.event !== "pull_request") return;
  const query = new URLSearchParams({ state: "open", base: "main", head: event.repository.owner.login + ":" + run.head_branch });
  const matches = get("pulls?" + query).filter(pr =>
    pr.state === "open" && pr.base.ref === "main" && pr.head.repo?.full_name === repo &&
    pr.head.sha === run.head_sha && pr.head.ref === run.head_branch &&
    !pr.head.ref.toLowerCase().startsWith("vfp/agent/local-") &&
    !pr.labels.some(label => label.name.toLowerCase() === "ci-none") &&
    ["OWNER", "MEMBER", "COLLABORATOR"].includes(pr.author_association));
  if (matches.length === 1) return "pr-" + matches[0].number;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = resolveTarget(eventData());
  if (target) appendFileSync(process.env.GITHUB_OUTPUT, "target=" + target + "\n");
  else console.log("No current trusted revision or closed PR to process");
}
