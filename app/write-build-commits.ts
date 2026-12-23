// Records the titles for a build that will have no `.git`: a container image or a source archive.
// Usage: npm --prefix app run build:commits -- [revision, default HEAD]
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commitsFile, readCommits } from "./build-info.ts";

const app = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(app, "..");
const sha = execFileSync("git", ["-C", root, "rev-parse", "--verify", `${process.argv[2] || "HEAD"}^{commit}`], { encoding: "utf8" }).trim();
const commits = readCommits(root, sha);
if (!commits) throw new Error("Could not read the commit history of this checkout.");
writeFileSync(path.join(app, commitsFile), JSON.stringify({ sha, commits }, null, 2) + "\n");
console.log(`Wrote ${commits.length} commit titles for ${sha} to app/${commitsFile}`);
