import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { eventData, resolveTarget } from "./plan.mjs";
import { requireAccess } from "./publish.mjs";

const url = "https://jam.victoryfor.dev";
const event = eventData();
const sha = event.workflow_run?.head_sha;
await requireAccess(url);
if (resolveTarget(event) === "main" && execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() === sha) {
  // Only the reviewed Worker and lockfile on main can supply the deployment command.
  execFileSync("worker/node_modules/.bin/wrangler", [
    "deploy", "--config", "worker/wrangler.jsonc", "--keep-vars", "--tag", sha,
  ], {
    stdio: "inherit",
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, CI: "true", WRANGLER_SEND_METRICS: "false",
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
      CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
    },
  });
  await requireAccess(url);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, "\n[Protected main app](" + url + ") · " + sha.slice(0, 12) + "\n");
}
