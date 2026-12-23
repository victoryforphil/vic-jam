import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** What a build records about itself. Every field is optional because a source archive may know nothing. */
export type BuildInfo = { sha?: string; dirty?: true; time?: string; channel?: string; commits?: string[] };
export type GitState = { sha: string; dirty: boolean };

const full = /^[0-9a-f]{40}$/i;
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
export const channels = ["main", "preview", "release", "local"];
export const commitLimit = 25;
/** Written by write-build-commits.ts, for builds that have no `.git`. */
export const commitsFile = "build-commits.json";
const titleLimit = 200;
const wrapper = /^Merge (pull request #\d+\b|(remote-tracking )?(branch|branches|tag) '|[0-9a-f]{40} into [0-9a-f]{40}$)/;

function explicit(env: Record<string, string | undefined>, name: string) {
  const value = env[name]?.trim();
  return value || undefined;
}

function stamp(ms: number) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * Only these variables are read, and each is validated: a malformed value fails the build instead of
 * being shown. Explicit values win. Git fills in only what is not given, and only with `git`.
 * VIC_JAM_GIT_SHA            full 40-hex commit SHA
 * VIC_JAM_BUILD_TIME         UTC, like 2026-12-22T14:05:00Z
 * VIC_JAM_BUILD_CHANNEL      main | preview | release | local
 * SOURCE_DATE_EPOCH          whole seconds, used for the time when VIC_JAM_BUILD_TIME is not set
 */
export function resolveBuildInfo(
  env: Record<string, string | undefined>,
  git: () => GitState | undefined,
  now: () => number = Date.now,
): BuildInfo | null {
  const given = explicit(env, "VIC_JAM_GIT_SHA");
  if (given && !full.test(given)) throw new Error("VIC_JAM_GIT_SHA must be a full 40-character commit SHA.");
  const when = explicit(env, "VIC_JAM_BUILD_TIME");
  if (when && (!utc.test(when) || Number.isNaN(Date.parse(when)) || stamp(Date.parse(when)) !== when)) {
    throw new Error("VIC_JAM_BUILD_TIME must be a UTC time like 2026-12-22T14:05:00Z.");
  }
  const channel = explicit(env, "VIC_JAM_BUILD_CHANNEL");
  if (channel && !channels.includes(channel)) throw new Error(`VIC_JAM_BUILD_CHANNEL must be one of: ${channels.join(", ")}.`);
  const epoch = explicit(env, "SOURCE_DATE_EPOCH");
  if (epoch && !/^\d{1,11}$/.test(epoch)) throw new Error("SOURCE_DATE_EPOCH must be a whole number of seconds.");

  const found = given ? undefined : git();
  const sha = given?.toLowerCase() ?? found?.sha;
  const time = when ?? (epoch ? stamp(Number(epoch) * 1000) : found ? stamp(now()) : undefined);
  if (!sha && !time) return null;
  return {
    ...(sha && { sha }),
    ...(found?.dirty && { dirty: true as const }),
    ...(time && { time }),
    ...((channel ?? (found ? "local" : undefined)) && { channel: channel ?? "local" }),
  };
}

/** Runs git in the checkout this app belongs to. A source archive inside some other repository has none. */
function checkout(root: string) {
  const run = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 });
  return realpathSync(run("rev-parse", "--show-toplevel").trim()) === realpathSync(root) ? run : undefined;
}

export function readGit(root: string): GitState | undefined {
  try {
    const run = checkout(root);
    if (!run) return undefined;
    const sha = run("rev-parse", "HEAD").trim();
    if (!full.test(sha)) return undefined;
    return { sha: sha.toLowerCase(), dirty: run("status", "--porcelain").trim() !== "" };
  } catch {
    return undefined;
  }
}

/** At most 25 one-line titles, without generic merge wrappers. */
export function commitTitles(subjects: unknown[]) {
  return subjects
    .map(subject => typeof subject === "string" ? subject.replace(/\p{Cc}+/gu, " ").trim() : "")
    .filter(title => title && !wrapper.test(title))
    .slice(0, commitLimit)
    .map(title => {
      const points = Array.from(title);
      return points.length > titleLimit ? points.slice(0, titleLimit - 1).join("") + "…" : title;
    });
}

/**
 * Newest-first non-merge titles reachable from `sha`. Reads a bounded slice, larger than the list so that
 * skipped wrappers do not leave it short. A shallow clone gives what it has.
 */
export function readCommits(root: string, sha: string) {
  try {
    const log = checkout(root)?.("log", "--no-merges", "--no-show-signature", `--max-count=${commitLimit * 4}`,
      "--format=%s", sha, "--");
    return log === undefined ? undefined : commitTitles(log.split("\n"));
  } catch {
    return undefined;
  }
}

/** The supplied list, used only for the revision it was written for. */
function suppliedCommits(app: string, sha: string) {
  const file = path.join(app, commitsFile);
  try {
    if (statSync(file).size > 64 * 1024) throw new Error("too large");
    const given = JSON.parse(readFileSync(file, "utf8"));
    if (given.sha !== sha || !Array.isArray(given.commits)) throw new Error("not for this revision");
    return commitTitles(given.commits);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`Ignoring ${commitsFile}: ${(error as Error).message}`);
    return undefined;
  }
}

export function currentBuildInfo(app = path.dirname(fileURLToPath(import.meta.url)), env = process.env): BuildInfo | null {
  const root = path.resolve(app, "..");
  const info = resolveBuildInfo(env, () => readGit(root));
  if (!info?.sha) return info;
  const commits = suppliedCommits(app, info.sha) ?? readCommits(root, info.sha);
  return commits?.length ? { ...info, commits } : info;
}
