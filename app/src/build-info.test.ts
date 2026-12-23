import assert from "node:assert/strict";
import { test } from "node:test";
import { commitTitles, currentBuildInfo, resolveBuildInfo } from "../build-info.ts";
import { buildCopyLine, buildSummary, parseBuild } from "./build-info.ts";

const sha = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const clock = () => Date.parse("2026-12-22T14:05:09.123Z");
const nothing = () => undefined;

test("explicit values win and git is not consulted", () => {
  const info = resolveBuildInfo(
    { VIC_JAM_GIT_SHA: sha.toUpperCase(), VIC_JAM_BUILD_TIME: "2026-12-22T14:05:00Z", VIC_JAM_BUILD_CHANNEL: "release" },
    () => assert.fail("git"), clock);
  assert.deepEqual(info, { sha, time: "2026-12-22T14:05:00Z", channel: "release" });
});

test("empty variables count as unset, so a Docker ARG default is honest", () => {
  assert.equal(resolveBuildInfo({ VIC_JAM_GIT_SHA: "", VIC_JAM_BUILD_TIME: " ", VIC_JAM_BUILD_CHANNEL: "" }, nothing, clock), null);
});

test("a source archive with no git and no variables is unknown", () => {
  assert.equal(resolveBuildInfo({}, nothing, clock), null);
  assert.equal(resolveBuildInfo({ HOME: "/home/x", GITHUB_SHA: sha }, nothing, clock), null);
});

test("git fills in the revision, the current time and the local channel, and marks changes", () => {
  assert.deepEqual(resolveBuildInfo({}, () => ({ sha, dirty: false }), clock),
    { sha, time: "2026-12-22T14:05:09Z", channel: "local" });
  assert.deepEqual(resolveBuildInfo({}, () => ({ sha, dirty: true }), clock),
    { sha, dirty: true, time: "2026-12-22T14:05:09Z", channel: "local" });
});

test("SOURCE_DATE_EPOCH sets the time for reproducible builds, but an explicit time wins", () => {
  const git = () => ({ sha, dirty: false });
  assert.equal(resolveBuildInfo({ SOURCE_DATE_EPOCH: "1766412300" }, git, clock)?.time, "2025-12-22T14:05:00Z");
  assert.equal(resolveBuildInfo({ SOURCE_DATE_EPOCH: "1766412300", VIC_JAM_BUILD_TIME: "2026-01-02T03:04:05Z" }, git, clock)?.time,
    "2026-01-02T03:04:05Z");
});

test("a given revision without a time shows no invented time", () => {
  assert.deepEqual(resolveBuildInfo({ VIC_JAM_GIT_SHA: sha }, () => assert.fail("git"), clock), { sha });
});

test("malformed explicit values fail the build instead of being shown", () => {
  for (const env of [
    { VIC_JAM_GIT_SHA: "a1b2c3d" }, { VIC_JAM_GIT_SHA: "z".repeat(40) },
    { VIC_JAM_BUILD_TIME: "yesterday" }, { VIC_JAM_BUILD_TIME: "2026-12-22 14:05:00" }, { VIC_JAM_BUILD_TIME: "2026-02-31T00:00:00Z" },
    { VIC_JAM_BUILD_CHANNEL: "<script>" }, { SOURCE_DATE_EPOCH: "1e9" },
  ]) assert.throws(() => resolveBuildInfo(env, nothing, clock), /must be/, JSON.stringify(env));
});

test("the constant is validated again before display", () => {
  assert.equal(parseBuild(null), undefined);
  assert.equal(parseBuild({ sha: "abc", time: "soon" }), undefined);
  assert.deepEqual(parseBuild({ sha, dirty: true, time: "2026-12-22T14:05:00Z", channel: "main", author: "x" }),
    { sha, dirty: true, time: "2026-12-22T14:05:00Z", channel: "main" });
  assert.deepEqual(parseBuild({ time: "2026-12-22T14:05:00Z", dirty: true }), { time: "2026-12-22T14:05:00Z" });
});

test("summary and copy line", () => {
  const info = { sha, time: "2026-12-22T14:05:00Z", channel: "main" };
  assert.equal(buildSummary(info, "en-GB", "UTC"), "Build a1b2c3d · 22 Dec 2026, 14:05");
  assert.equal(buildSummary(info, "en-GB", "Asia/Tokyo"), "Build a1b2c3d · 22 Dec 2026, 23:05");
  assert.equal(buildCopyLine(info), `vic-jam ${sha} 2026-12-22T14:05:00Z main`);
  assert.equal(buildSummary({ ...info, dirty: true }, "en-GB", "UTC"), "Build a1b2c3d+dirty · 22 Dec 2026, 14:05");
  assert.equal(buildCopyLine({ ...info, dirty: true }), `vic-jam ${sha}+dirty 2026-12-22T14:05:00Z main`);
  assert.equal(buildSummary({ sha }), `Build a1b2c3d`);
  assert.equal(buildSummary(undefined), "Build unknown");
  assert.equal(buildCopyLine(undefined), "vic-jam build unknown");
});

test("readGit reads only the checkout it belongs to", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { readGit } = await import("../build-info.ts");
  const dir = mkdtempSync(join(tmpdir(), "vic-jam-git-"));
  try {
    const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { stdio: "ignore" });
    git("init", "-q");
    writeFileSync(join(dir, "a.txt"), "a");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@example.test", "commit", "-q", "-m", "x");
    const head = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    assert.deepEqual(readGit(dir), { sha: head, dirty: false });
    writeFileSync(join(dir, "a.txt"), "changed");
    assert.deepEqual(readGit(dir), { sha: head, dirty: true });
    // An unpacked archive inside another repository must not borrow that repository's revision.
    mkdirSync(join(dir, "archive"));
    assert.equal(readGit(join(dir, "archive")), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(readGit(join(tmpdir(), "vic-jam-no-such-dir")), undefined);
});

test("titles skip merge wrappers, stay one bounded line each, and stop at 25", () => {
  const sha2 = "b".repeat(40);
  assert.deepEqual(commitTitles([
    "Merge pull request #204 from x/y", "Merge branch 'main' into topic", "Merge remote-tracking branch 'origin/main'",
    `Merge ${sha} into ${sha2}`, "", "  ", 7, "Merge duplicate <b>handlers</b> & \"quotes\"", "a\tb",
  ]), ["Merge duplicate <b>handlers</b> & \"quotes\"", "a b"]);
  assert.equal(commitTitles(Array.from({ length: 40 }, (_, i) => `t${i}`)).length, 25);
  const long = commitTitles(["é".repeat(500)])[0]!;
  assert.equal(Array.from(long).length, 200);
  assert.ok(long.endsWith("…"));
});

test("the constant keeps only text titles, at most 25, and only with a revision", () => {
  assert.deepEqual(parseBuild({ sha, commits: ["a", 1, "", "b"] }), { sha, commits: ["a", "b"] });
  assert.equal(parseBuild({ sha, commits: Array(30).fill("a") })?.commits?.length, 25);
  assert.deepEqual(parseBuild({ sha, commits: "a" }), { sha });
  assert.deepEqual(parseBuild({ time: "2026-12-22T14:05:00Z", commits: ["a"] }), { time: "2026-12-22T14:05:00Z" });
});

test("a build lists the titles reachable from its revision, from git or from the supplied file", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "vic-jam-log-"));
  const app = join(dir, "app");
  try {
    mkdirSync(app);
    let tick = Date.parse("2026-01-01T00:00:00Z") / 1000;
    const git = (...args: string[]) => execFileSync("git",
      ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args],
      { encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: `${++tick} +0000` } }).trim();
    const commit = (title: string) => git("commit", "-q", "--allow-empty", "-m", title, "-m", "body stays out");
    git("init", "-q", "-b", "main");
    for (let i = 1; i <= 30; i++) commit(`change ${i}`);
    git("switch", "-q", "-c", "topic");
    commit("topic change");
    git("switch", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "A custom merge title", "topic");
    const head = git("rev-parse", "HEAD");
    const earlier = git("rev-parse", "HEAD~1");

    const listed = currentBuildInfo(app, {})?.commits;
    assert.equal(listed?.length, 25);
    assert.equal(listed?.[0], "topic change");
    assert.ok(listed?.every(title => title === "topic change" || /^change \d+$/.test(title)));
    // A given revision anchors the list, even when the checkout is somewhere else.
    assert.equal(currentBuildInfo(app, { VIC_JAM_GIT_SHA: earlier })?.commits?.[0], "change 30");

    rmSync(join(dir, ".git"), { recursive: true });
    const env = { VIC_JAM_GIT_SHA: head };
    assert.deepEqual(currentBuildInfo(app, env), { sha: head });
    writeFileSync(join(app, "build-commits.json"), JSON.stringify({ sha: head, commits: ["from the archive"] }));
    assert.deepEqual(currentBuildInfo(app, env), { sha: head, commits: ["from the archive"] });
    assert.deepEqual(currentBuildInfo(app, { VIC_JAM_GIT_SHA: earlier }), { sha: earlier });
    assert.equal(currentBuildInfo(app, {}), null);
    writeFileSync(join(app, "build-commits.json"), "not json");
    assert.deepEqual(currentBuildInfo(app, env), { sha: head });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
