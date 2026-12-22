import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { changeHost } from "./hosts.mjs";
import { eventData, github, isCleanup, resolveTarget } from "./plan.mjs";

const worker = "vic-jam-preview";
const marker = "<!-- vic-jam-preview -->";

export function previewLinks(result, target, subdomain) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(subdomain) || result.preview.name !== target) {
    throw new Error("Unexpected preview configuration");
  }
  const suffix = "-" + worker + "." + subdomain + ".workers.dev";
  const stable = target + suffix;
  const exact = result.deployment.urls?.[0];
  function host(raw) {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.host !== url.hostname || url.pathname !== "/" ||
        url.username || url.password || url.search || url.hash || !url.hostname.endsWith(suffix)) {
      throw new Error("Unexpected Worker Preview origin");
    }
    return url.hostname;
  }
  if (result.preview.urls.length !== 1 || result.deployment.urls.length !== 1 ||
      host(result.preview.urls[0]) !== stable || !/^[a-f0-9]{8}$/.test(host(exact).slice(0, -suffix.length))) {
    throw new Error("Expected one stable and one deployment URL");
  }
  return { latest: "https://" + stable, exact: "https://" + host(exact) };
}

export async function requireAccess(url, request = fetch, sleep = delay) {
  let response;
  for (let attempt = 0; attempt < 13; attempt++) {
    try {
      response = await request(url, { redirect: "manual", signal: AbortSignal.timeout(10000) });
    } catch (error) {
      if (attempt === 12 || !["ENOTFOUND", "EAI_AGAIN"].includes(error.cause?.code)) throw error;
      await sleep(10_000);
      continue;
    }
    if (response.status !== 404 || attempt === 12) break;
    // A newly created workers.dev route can return 1042 during propagation.
    await sleep(10_000);
  }
  const location = response.headers.get("location") || "";
  if (![302, 303, 307].includes(response.status) ||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com\/cdn-cgi\/access\/login\//i.test(location)) {
    throw new Error("Missing Cloudflare Access challenge. Check protection before sharing.");
  }
}

export async function removePreview(target, request = fetch, sleep = delay) {
  if (!/^pr-[1-9]\d*$/.test(target)) throw new Error("Only PR previews may be cleaned up");
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const path = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers/workers/" + worker + "/previews/" + target;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await request(path, {
        method: "DELETE", redirect: "error", signal: AbortSignal.timeout(15000),
        headers: { Authorization: "Bearer " + process.env.CLOUDFLARE_API_TOKEN },
      });
      if (response.ok) return;
      const data = await response.json();
      if (data.errors?.some(error => error.code === 10025)) return;
      throw new Error("Preview cleanup failed with HTTP " + response.status);
    } catch (error) {
      if (attempt === 2) throw error;
      await sleep(2000 * (attempt + 1));
    }
  }
}

export function parseDeployment(output) {
  // Wrangler logs asset-upload progress before its JSON document.
  const start = output.search(/^\{/m);
  if (start < 0) throw new Error("Wrangler returned no deployment");
  return JSON.parse(output.slice(start));
}

function deploy(target, sha) {
  const temp = process.env.RUNNER_TEMP;
  const config = join(temp, "wrangler.json");
  writeFileSync(config, JSON.stringify({
    name: worker, compatibility_date: "2026-12-01", workers_dev: false, preview_urls: true,
    previews: {}, assets: { directory: "./site", not_found_handling: "single-page-application" },
  }));
  const result = execFileSync(join(temp, "cli/node_modules/.bin/wrangler"), [
    "preview", "--config", config, "--name", target, "--tag", sha, "--ignore-base-config", "--json",
  ], {
    cwd: temp, encoding: "utf8", env: {
      PATH: process.env.PATH, HOME: process.env.HOME, CI: "true", WRANGLER_SEND_METRICS: "false",
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
      CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
    },
  });
  return parseDeployment(result);
}

function report(target, body) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, body + "\n");
  if (target === "main") return;
  const path = "issues/" + target.slice(3) + "/comments";
  const pages = github(path + "?per_page=100", ["--paginate", "--slurp"]);
  const old = pages.flat().find(c => c.user.login === "github-actions[bot]" && c.body.startsWith(marker));
  if (old || body.includes("https://")) {
    github(old ? "issues/comments/" + old.id : path, [
      "--method", old ? "PATCH" : "POST", "-f", "body=" + marker + "\n" + body, "--silent",
    ]);
  }
}

async function publish() {
  const event = eventData();
  const target = process.env.TARGET;
  if (!target || resolveTarget(event) !== target) return;
  if (!process.env.CLOUDFLARE_API_TOKEN || !/^[a-f0-9]{32}$/.test(process.env.CLOUDFLARE_ACCOUNT_ID ?? "")) {
    throw new Error("Configure the vic-jam-previews environment before enabling publishing");
  }
  if (isCleanup(event)) {
    await removePreview(target);
    if (resolveTarget(event) !== target) return;
    await changeHost(target, "DELETE");
    report(target, "Preview removed after this PR closed.");
    return;
  }

  const subdomain = process.env.WORKERS_SUBDOMAIN;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(subdomain ?? "")) throw new Error("Invalid WORKERS_SUBDOMAIN");
  await requireAccess("https://guard-" + worker + "." + subdomain + ".workers.dev");
  const sha = event.workflow_run.head_sha;
  if (resolveTarget(event) !== target) return;
  const result = deploy(target, sha);
  const links = previewLinks(result, target, subdomain);
  await Promise.all([requireAccess(links.latest), requireAccess(links.exact)]);
  if (resolveTarget(event) !== target) return;
  if (target !== "main") {
    links.latest = await changeHost(target, "PUT");
    await requireAccess(links.latest);
    if (resolveTarget(event) !== target) return;
  }
  report(target, "### Vic Jam preview\n\n[Latest](" + links.latest + ") · [Tested commit " +
    sha.slice(0, 12) + "](" + links.exact + ")\n\nStatic web preview. Use synthetic data and save portable copies before closing the PR.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await publish();
