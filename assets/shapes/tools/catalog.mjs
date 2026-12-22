// Build the self-contained catalog page: node assets/shapes/tools/catalog.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseSvg, readLibrary, root } from "./library.mjs";

export function buildCatalog({ manifest, files }) {
  const data = { ...manifest, assets: manifest.assets.map(asset => ({ ...asset, body: parseSvg(files[asset.file], asset.file).body.replace(/\n\s*/g, "").trim() })) };
  const template = readFileSync(new URL("catalog.template.html", import.meta.url), "utf8");
  return template.replace("/*LIBRARY*/", () => JSON.stringify(data).replaceAll("<", "\\u003c"));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(`${root}catalog.html`, buildCatalog(readLibrary()));
  console.log(`Wrote ${root}catalog.html`);
}
