// Static checks. No browser or packages needed: node assets/shapes/tools/validate.mjs
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { buildCatalog } from "./catalog.mjs";
import { parseSvg, readLibrary, root } from "./library.mjs";

const kebab = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const geometry = {
  path: ["d"],
  rect: ["x", "y", "width", "height", "rx"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
};
const optional = { rect: ["rx"] };
const paint = {
  fill: /^(none|currentColor)$/,
  stroke: /^(none|currentColor)$/,
  "fill-opacity": /^\.\d+$/,
  "stroke-opacity": /^\.\d+$/,
  "stroke-linecap": /^butt$/,
  "stroke-width": /^4$/, // round dots, drawn as zero-length lines
  "stroke-dasharray": /^\d+ \d+$/,
  "vector-effect": /^non-scaling-stroke$/,
};
const fields = ["id", "name", "family", "category", "file", "aliases", "aws", "viewBox", "frame", "resize", "label", "anchors"];
const isRect = value => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite) && value[2] > 0 && value[3] > 0;
const holds = ([x, y, w, h], [px, py]) => px >= x && py >= y && px <= x + w && py <= y + h;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function checkArtwork(asset, source, manifest) {
  const errors = [];
  const fail = message => errors.push(`${asset.file}: ${message}`);
  let svg;
  try {
    svg = parseSvg(source, asset.file);
  } catch (error) {
    return { errors: [error.message] };
  }
  const [, , width, height] = asset.viewBox;
  const expected = {
    xmlns: "http://www.w3.org/2000/svg", viewBox: asset.viewBox.join(" "), width: String(width), height: String(height),
    ...manifest.paint, "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round",
  };
  for (const key of new Set([...Object.keys(expected), ...Object.keys(svg.attributes)])) {
    if (svg.attributes[key] !== expected[key]) fail(`root ${key} is ${svg.attributes[key]}, expected ${expected[key]}`);
  }
  if (svg.title !== asset.name) fail(`title "${svg.title}" does not match "${asset.name}"`);
  let body = false;
  for (const { tag, attributes } of svg.elements) {
    if (!Object.hasOwn(geometry, tag)) { fail(`<${tag}> is not allowed`); continue; }
    for (const name of geometry[tag]) if (!(name in attributes) && !optional[tag]?.includes(name)) fail(`<${tag}> needs ${name}`);
    for (const [name, value] of Object.entries(attributes)) {
      if (geometry[tag].includes(name)) {
        if (name === "d" ? !/^M[\d\s.MLHVCSQTAZz-]+$/.test(value) : !/^\d+(\.\d+)?$/.test(value)) fail(`bad ${name} on <${tag}>`);
        if (/\.\d{3}/.test(value)) fail(`${name} on <${tag}> has more than two decimals`);
      } else if (!Object.hasOwn(paint, name)) fail(`${name} is not allowed on <${tag}>`);
      else if (!paint[name].test(value)) fail(`${name}="${value}" is not allowed`);
    }
    if (!attributes.fill) body = true;
    const steady = attributes["vector-effect"] === "non-scaling-stroke";
    const stroked = attributes.stroke !== "none";
    if (asset.family === "shape" && stroked !== steady) fail(`<${tag}> must keep its stroke width when, and only when, it has a stroke`);
    if (asset.family === "icon" && steady) fail("icons scale their stroke with the artwork");
  }
  if (!body) fail("nothing takes the body fill");
  return { errors, body: svg.body };
}

export function validateLibrary({ manifest, files }) {
  const errors = [];
  const seen = { id: new Set(), file: new Set(), name: new Set(), body: new Map() };
  const families = new Set(manifest.families.map(family => family.id));
  const categories = new Map(manifest.categories.map(category => [category.id, category]));
  if (manifest.schemaVersion !== 1) errors.push("manifest: expected schemaVersion 1");
  for (const key of ["version", "source", "license", "attribution", "provenance", "trademarks"]) {
    if (typeof manifest[key] !== "string" || !manifest[key].trim()) errors.push(`manifest: missing ${key}`);
  }
  if (categories.size !== manifest.categories.length) errors.push("manifest: repeated category");
  for (const category of manifest.categories) {
    if (!families.has(category.family)) errors.push(`${category.id}: unknown family ${category.family}`);
    if (!manifest.assets.some(asset => asset.category === category.id)) errors.push(`${category.id}: empty category`);
  }

  for (const asset of manifest.assets) {
    const fail = message => errors.push(`${asset.id}: ${message}`);
    for (const key of Object.keys(asset)) if (!fields.includes(key)) fail(`unknown field ${key}`);
    const missing = fields.filter(key => key !== "aws" && !(key in asset));
    if (missing.length) { fail(`missing ${missing.join(", ")}`); continue; }
    if (!kebab.test(asset.id)) fail("ID must be kebab-case");
    for (const key of ["id", "file"]) {
      if (seen[key].has(asset[key])) fail(`repeated ${key} ${asset[key]}`);
      seen[key].add(asset[key]);
    }
    const name = `${asset.family} ${asset.name.toLowerCase()}`;
    if (seen.name.has(name)) fail(`repeated name ${asset.name}`);
    seen.name.add(name);
    if (categories.get(asset.category)?.family !== asset.family) fail(`category ${asset.category} is not in family ${asset.family}`);
    if (asset.file !== `${asset.family}s/${asset.id}.svg`) fail(`unexpected file ${asset.file}`);
    if (!asset.aliases.length) fail("needs search aliases");
    if (new Set(asset.aliases).size !== asset.aliases.length) fail("repeated alias");
    for (const alias of asset.aliases) {
      if (alias !== alias.trim().toLowerCase() || !alias) fail(`alias "${alias}" must be lowercase`);
      if (alias === asset.name.toLowerCase()) fail(`alias "${alias}" repeats the name`);
    }
    if (asset.aws && (!asset.aws.length || asset.aws.some(service => !/^(AWS|Amazon|Elastic) /.test(service)))) fail("aws must list full service names");
    if (![asset.viewBox, asset.frame].every(isRect)) { fail("viewBox and frame need four finite numbers"); continue; }

    const [x, y, w, h] = asset.frame;
    if (asset.viewBox[0] || asset.viewBox[1]) fail("viewBox must start at 0 0");
    if (!holds(asset.viewBox, [x, y]) || !holds(asset.viewBox, [x + w, y + h])) fail("frame leaves the viewBox");
    if (asset.family === "icon" && !same([asset.viewBox, asset.frame, asset.resize], [[0, 0, 48, 48], [0, 0, 48, 48], "proportional"])) fail("icons use the whole 48 by 48 frame");
    if (asset.family === "shape") {
      const sizes = { stretch: [[0, 0, 176, 104], [4, 4, 168, 96]], proportional: [[0, 0, 104, 104], [4, 4, 96, 96]] };
      if (!same([asset.viewBox, asset.frame], sizes[asset.resize])) fail("unexpected viewBox and frame for this resize mode");
    }
    if (asset.label.placement === "inside") {
      const box = asset.label.box;
      if (!isRect(box) || !holds(asset.frame, box) || !holds(asset.frame, [box[0] + box[2], box[1] + box[3]])) fail("label box leaves the frame");
      if (!["body", "canvas"].includes(asset.label.ink)) fail("label ink must be body or canvas");
      if (!["center", "top"].includes(asset.label.align)) fail("label align must be center or top");
    } else if (!same(asset.label, { placement: "below" })) fail("unknown label placement");
    if (!same(Object.keys(asset.anchors), ["left", "top", "right", "bottom"])) fail("needs left, top, right and bottom anchors");
    for (const [side, point] of Object.entries(asset.anchors)) if (point.length !== 2 || !holds(asset.frame, point)) fail(`${side} anchor leaves the frame`);

    if (!Object.hasOwn(files, asset.file)) { fail(`missing ${asset.file}`); continue; }
    const artwork = checkArtwork(asset, files[asset.file], manifest);
    errors.push(...artwork.errors);
    if (artwork.body) {
      if (seen.body.has(artwork.body)) fail(`same artwork as ${seen.body.get(artwork.body)}`);
      seen.body.set(artwork.body, asset.id);
    }
  }
  for (const file of Object.keys(files)) if (!seen.file.has(file)) errors.push(`${file}: not in the manifest`);
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const library = readLibrary();
  const errors = validateLibrary(library);
  const catalog = `${root}catalog.html`;
  if (!errors.length && (!existsSync(catalog) || readFileSync(catalog, "utf8") !== buildCatalog(library))) {
    errors.push("catalog.html is out of date. Run node assets/shapes/tools/catalog.mjs");
  }
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
  else console.log(`${library.manifest.assets.length} assets valid in ${library.manifest.categories.length} categories. Catalog is current.`);
}
