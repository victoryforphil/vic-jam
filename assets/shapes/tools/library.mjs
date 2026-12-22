import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));

/** Read the manifest and every SVG in the two artwork folders. */
export function readLibrary(dir = root) {
  const files = {};
  for (const folder of ["shapes", "icons"]) {
    for (const name of readdirSync(`${dir}/${folder}`)) files[`${folder}/${name}`] = readFileSync(`${dir}/${folder}/${name}`, "utf8");
  }
  return { manifest: JSON.parse(readFileSync(`${dir}/manifest.json`, "utf8")), files };
}

function attributes(source, where) {
  const result = {};
  const rest = source.replace(/\s([a-zA-Z][\w-]*)="([^"<>&]*)"/g, (_, key, value) => {
    if (key in result) throw new Error(`${where}: repeated attribute ${key}`);
    result[key] = value;
    return "";
  });
  if (rest.trim()) throw new Error(`${where}: cannot read attributes near ${rest.trim().slice(0, 40)}`);
  return result;
}

/**
 * Parse the small SVG subset this library allows: one root, one title, then self-closing elements.
 * Anything else, including comments, entities, nesting and styles, is an error rather than being ignored.
 */
export function parseSvg(source, where = "svg") {
  const document = /^<svg((?:\s[\w-]+="[^"<>&]*")+)>\n  <title>([^<>&]+)<\/title>\n((?:  <[^<>]+\/>\n)+)<\/svg>\n$/.exec(source);
  if (!document) throw new Error(`${where}: expected a root, a title and self-closing elements only`);
  const elements = document[3].trimEnd().split("\n").map(line => {
    const element = /^  <([a-z]+)((?:\s[^<>]*)?)\/>$/.exec(line);
    if (!element) throw new Error(`${where}: cannot read ${line.trim().slice(0, 60)}`);
    return { tag: element[1], attributes: attributes(element[2], where) };
  });
  return { attributes: attributes(document[1], where), title: document[2], elements, body: document[3].trimEnd() };
}
