import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [source] = process.argv.slice(2);
if (!source) throw new Error("Usage: node scripts/pull-instrument-ui.mjs <catalog origin>");

const origin = new URL(source);
if (!["http:", "https:"].includes(origin.protocol)) throw new Error("Use an HTTP or HTTPS catalog URL.");
const item = new URL("/r/instrument-workspace.json", origin);
const result = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", [
  "exec", "--yes", "--package", "shadcn@4.23.1", "--", "shadcn", "add", item.href, "--yes", "--overwrite",
], { cwd: fileURLToPath(new URL("../app/", import.meta.url)), stdio: "inherit" });

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
