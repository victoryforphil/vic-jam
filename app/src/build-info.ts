declare const __VIC_JAM_BUILD__: unknown;

/** The build's revision, UTC time and channel, fixed at compile time. Missing parts stay missing. */
export type Build = { sha?: string; dirty?: boolean; time?: string; channel?: string; commits?: Commit[] };
export type Commit = { hash: string; subject: string };

const full = /^[0-9a-f]{40}$/;
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const channels = ["main", "preview", "release", "local"];

const isCommit = (value: unknown): value is Commit => {
  const { hash, subject } = (value ?? {}) as Record<string, unknown>;
  return typeof hash === "string" && /^[0-9a-f]{4,40}$/.test(hash) && typeof subject === "string";
};

/** Accept only well-formed values, so a bad constant reads as unknown instead of showing junk. */
export function parseBuild(raw: unknown): Build | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { sha, dirty, time, channel, commits } = raw as Record<string, unknown>;
  const build: Build = {};
  if (typeof sha === "string" && full.test(sha)) {
    build.sha = sha;
    if (dirty === true) build.dirty = true;
    const list = Array.isArray(commits) ? commits.filter(isCommit).slice(0, 25) : [];
    if (list.length) build.commits = list;
  }
  if (typeof time === "string" && utc.test(time) && !Number.isNaN(Date.parse(time))) build.time = time;
  if (typeof channel === "string" && channels.includes(channel)) build.channel = channel;
  return build.sha || build.time ? build : undefined;
}

export const build = parseBuild(typeof __VIC_JAM_BUILD__ === "undefined" ? undefined : __VIC_JAM_BUILD__);

export const shortSha = (info?: Build) => info?.sha ? info.sha.slice(0, 7) + (info.dirty ? "+dirty" : "") : undefined;

/** Local date and time for reading, like "22 Dec 2026, 14:05". */
export function localTime(time: string, locale?: string, timeZone?: string) {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone,
  }).format(new Date(time));
}

/** "Build a1b2c3d · 22 Dec 2026, 14:05", or "Build unknown". */
export function buildSummary(info?: Build, locale?: string, timeZone?: string) {
  const parts = [shortSha(info), info?.time && localTime(info.time, locale, timeZone)].filter(Boolean);
  return parts.length ? "Build " + parts.join(" · ") : "Build unknown";
}

/** One plain line to paste into a message: the full revision, the UTC time and the channel. */
export function buildCopyLine(info?: Build) {
  if (!info) return "vic-jam build unknown";
  return ["vic-jam", info.sha && info.sha + (info.dirty ? "+dirty" : ""), info.time, info.channel].filter(Boolean).join(" ");
}
