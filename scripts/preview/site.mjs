import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Only passive upload inputs. In particular, exclude Workers configuration,
// _redirects, _headers, source maps and symlinks from the PR artifact.
const asset = /^assets\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:js|css|woff2?|ttf|png|jpe?g|svg|webp|avif|ico)$/;

export function validateSite(root) {
  let bytes = 0;
  let files = 0;
  let hasScript = false;
  let hasIndex = false;
  if (!lstatSync(root).isDirectory()) throw new Error("Missing site directory");
  const names = readdirSync(root);
  for (const name of names) {
    const info = lstatSync(join(root, name));
    if (name === "assets" && info.isDirectory()) {
      for (const child of readdirSync(join(root, name))) names.push("assets/" + child);
      continue;
    }
    if (!info.isFile() || (name !== "index.html" && name !== "assets/vicjam-mcp.mjs" && !asset.test(name))) {
      throw new Error("Unexpected preview file or directory");
    }
    bytes += info.size;
    files++;
    if (!info.size || info.size > 25 * 1024 ** 2 || bytes > 64 * 1024 ** 2 || files > 2000) {
      throw new Error("Preview exceeds file or size limits, or contains empty files");
    }
    hasScript ||= name.endsWith(".js");
    hasIndex ||= name === "index.html";
  }
  if (!hasIndex || !hasScript) throw new Error("Missing preview entry point or script");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) validateSite(process.argv[2]);
