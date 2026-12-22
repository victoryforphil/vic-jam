import assert from "node:assert/strict";
import test from "node:test";
import { readLibrary } from "./library.mjs";
import { validateLibrary } from "./validate.mjs";

const clean = readLibrary();
const file = "icons/server.svg";

function errorsAfter(change) {
  const library = structuredClone(clean);
  change(library, library.manifest.assets.find(asset => asset.file === file));
  return validateLibrary(library).join("\n");
}
const insert = markup => library => { library.files[file] = library.files[file].replace("</title>\n", `</title>\n  ${markup}\n`); };

test("the committed library is valid", () => assert.deepEqual(validateLibrary(clean), []));

for (const [name, markup] of Object.entries({
  script: "<script>alert(1)</script>",
  "event handler": '<path d="M0 0H1" onload="alert(1)"/>',
  foreignObject: '<foreignObject width="9" height="9"/>',
  "embedded raster": '<image href="data:image/png;base64,AAAA" width="9" height="9"/>',
  "external reference": '<use href="https://example.com/a.svg#b"/>',
  "font dependency": '<text x="1" y="9">A</text>',
  "style block": "<style>*{fill:red}</style>",
  "inline style": '<path d="M0 0H1" style="fill:red"/>',
  "paint server": '<path d="M0 0H1" fill="url(#a)"/>',
  "hard-coded color": '<path d="M0 0H1" fill="#ff0000"/>',
  id: '<path d="M0 0H1" id="a"/>',
  transform: '<path d="M0 0H1" transform="scale(2)"/>',
  comment: "<!-- note -->",
  entity: '<path d="&a;"/>',
  nesting: "<g><path d=\"M0 0H1\"/></g>",
})) test(`rejects ${name}`, () => assert.match(errorsAfter(insert(markup)), /icons\/server\.svg/));

test("rejects a document type", () => assert.match(errorsAfter(library => { library.files[file] = `<!DOCTYPE svg>\n${library.files[file]}`; }), /expected a root/));
test("rejects a changed viewBox", () => assert.match(errorsAfter(library => { library.files[file] = library.files[file].replace("0 0 48 48", "0 0 40 48"); }), /root viewBox/));
test("rejects a missing file", () => assert.match(errorsAfter(library => { delete library.files[file]; }), /missing icons\/server\.svg/));
test("rejects an unlisted file", () => assert.match(errorsAfter(library => { library.files["icons/extra.svg"] = ""; }), /not in the manifest/));
test("rejects a repeated ID", () => assert.match(errorsAfter((_, asset) => { asset.id = "database"; }), /repeated id database/));
test("rejects copied artwork", () => assert.match(errorsAfter(library => {
  library.files["icons/database.svg"] = library.files[file].replace("Server", "Database");
}), /same artwork/));
test("rejects an anchor outside the frame", () => assert.match(errorsAfter((_, asset) => { asset.anchors.left = [-1, 24]; }), /left anchor/));
