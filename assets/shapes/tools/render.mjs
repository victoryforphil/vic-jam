// Pixel checks and preview images. Needs Chrome or Chromium, set CHROME to choose one:
// node assets/shapes/tools/render.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { readLibrary, root } from "./library.mjs";

const candidates = [process.env.CHROME, "google-chrome-stable", "google-chrome", "chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
const browser = candidates.find(name => { try { execFileSync(name, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } });
if (!browser) throw new Error("Chrome or Chromium is required. Set CHROME to its path.");
const work = mkdtempSync(`${tmpdir()}/shapes-`);
const chrome = (...args) => execFileSync(browser, ["--headless=new", "--hide-scrollbars", "--force-device-scale-factor=1", `--user-data-dir=${work}/profile`, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 26 });

// Runs in the page. Each asset is drawn at four times its size with loud paints, then sampled.
async function measure(assets) {
  const scale = 4, out = [], prints = [];
  for (const asset of assets) {
    const [, , W, H] = asset.viewBox, w = W * scale, h = H * scale, errors = [];
    const source = asset.source.replace(/ width="\d+" height="\d+" fill="[^"]+" stroke="[^"]+" color="[^"]+"/, ` width="${w}" height="${h}" fill="#00ff00" stroke="#ff0000" color="#0000ff"`)
      // Shape outlines ignore scaling, so widen them to keep the proportions seen at natural size.
      .replace(/stroke-width="(\d)"/g, (_, width) => `stroke-width="${asset.family === "shape" ? width * scale : width}"`);
    const image = new Image();
    image.src = "data:image/svg+xml," + encodeURIComponent(source);
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h }), context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, w, h);
    const at = (x, y) => { const i = (Math.min(h - 1, Math.max(0, Math.round(y * scale))) * w + Math.min(w - 1, Math.max(0, Math.round(x * scale)))) * 4; return data.slice(i, i + 4); };
    let [left, top, right, bottom] = [w, h, -1, -1], body = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 8) continue;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (data[i + 1] > 200 && data[i] < 40) body++;
    }
    const ink = [left / scale, top / scale, (right + 1) / scale, (bottom + 1) / scale];
    if (!left || !top || right === w - 1 || bottom === h - 1) errors.push("artwork touches the edge of its viewBox");
    if (body < w * h * .03) errors.push("too little area takes the body fill");
    if (asset.family === "shape") {
      const [x, y, fw, fh] = asset.frame, edge = [x, y, x + fw, y + fh];
      // Half the outline sits outside the frame. A side without an outline stops at the frame.
      ink.forEach((value, i) => { const past = i < 2 ? edge[i] - value : value - edge[i]; if (past < -.25 || past > 1.5) errors.push(`artwork reaches ${value} on side ${i}, frame is ${edge[i]}`); });
      const out = { left: [-3, 0], top: [0, -3], right: [3, 0], bottom: [0, 3] };
      for (const [side, [ax, ay]] of Object.entries(asset.anchors)) {
        const [dx, dy] = out[side];
        if (at(ax - dx / 12, ay - dy / 12)[3] < 20) errors.push(`${side} anchor is off the outline`);
        if (ax + dx > 0 && ay + dy > 0 && ax + dx < W && ay + dy < H && at(ax + dx, ay + dy)[3] > 8) errors.push(`${side} anchor is inside the artwork`);
      }
    } else {
      if (ink[0] < 2 || ink[1] < 2 || ink[2] > 46 || ink[3] > 46) errors.push(`artwork leaves the 44 unit live area: ${ink}`);
      const [cx, cy] = [(ink[0] + ink[2]) / 2, (ink[1] + ink[3]) / 2];
      if (Math.hypot(cx - 24, cy - 24) > 1.5) errors.push(`artwork is off center at ${cx}, ${cy}`);
      if (Math.max(ink[2] - ink[0], ink[3] - ink[1]) < 38) errors.push("artwork is too small for the set");
    }
    if (asset.label.box) {
      const [x, y, bw, bh] = asset.label.box, first = at(x + 1, y + 1).join();
      let clear = first.split(",")[3] !== "0";
      for (let py = y; py <= y + bh && clear; py += .5) for (let px = x; px <= x + bw; px += .5) if (at(px, py).join() !== first) { clear = false; errors.push(`label box meets artwork at ${px}, ${py}`); break; }
      if (first.split(",")[3] === "0") errors.push("label box starts outside the body");
    }
    // A 24 by 24 fingerprint of the cropped artwork catches near duplicates that differ in markup.
    const small = Object.assign(document.createElement("canvas"), { width: 24, height: 24 }), print = small.getContext("2d");
    print.fillStyle = "#fff"; print.fillRect(0, 0, 24, 24); print.imageSmoothingQuality = "high";
    print.drawImage(canvas, left, top, right - left, bottom - top, 0, 0, 24, 24);
    const pixels = [...print.getImageData(0, 0, 24, 24).data];
    for (const other of prints) {
      const distance = pixels.reduce((sum, value, i) => sum + Math.abs(value - other.pixels[i]), 0) / pixels.length;
      out.pairs = [...(out.pairs ?? []), [distance, asset.id, other.id]];
    }
    prints.push({ id: asset.id, pixels });
    out.push(...errors.map(error => `${asset.id}: ${error}`));
  }
  const pairs = out.pairs.sort((a, b) => a[0] - b[0]).slice(0, 5);
  for (const [distance, a, b] of pairs) if (distance < 1.5) out.push(`${a}: nearly the same artwork as ${b}`);
  return { errors: [...out], pairs };
}

try {
  const { manifest, files } = readLibrary();
  const assets = manifest.assets.map(asset => ({ ...asset, source: files[asset.file] }));
  writeFileSync(`${work}/measure.html`, `<!doctype html><meta charset="utf-8"><pre></pre><script>(${measure})(${JSON.stringify(assets).replaceAll("<", "\\u003c")}).then(r => document.querySelector("pre").textContent = JSON.stringify(r), e => document.querySelector("pre").textContent = JSON.stringify({ errors: [String(e)], pairs: [] }))</script>`);
  const dump = chrome("--virtual-time-budget=60000", "--dump-dom", pathToFileURL(`${work}/measure.html`).href);
  const text = /<pre>([^<]+)<\/pre>/.exec(dump)?.[1];
  if (!text) throw new Error("Chrome returned no measurements");
  const { errors, pairs } = JSON.parse(text.replaceAll("&gt;", ">").replaceAll("&lt;", "<").replaceAll("&amp;", "&"));
  for (const error of errors) console.error(error);
  console.log(`Measured ${assets.length} assets. Closest pairs: ${pairs.map(([d, a, b]) => `${a} and ${b} (${d.toFixed(1)})`).join(", ")}.`);
  if (errors.length) process.exitCode = 1;

  mkdirSync(`${root}preview`, { recursive: true });
  const page = pathToFileURL(`${root}catalog.html`).href;
  const lists = manifest.categories.map(category => category.id);
  const shots = [];
  for (const appearance of ["light", "dark"]) {
    for (const family of manifest.families) shots.push([`${family.id}s-${appearance}`, `appearance=${appearance}&only=${manifest.categories.filter(category => category.family === family.id).map(category => category.id)}`]);
    shots.push([`sizes-${appearance}`, `appearance=${appearance}&only=sizes,stretch`]);
  }
  shots.push(["board", "appearance=light&only=use"], ["guides", "appearance=light&guides&only=basic,arrows,callouts,flowchart,structure"], ["line-only", `appearance=light&fill=none&only=${lists}`]);
  for (const [name, hash] of shots) {
    const url = `${page}#sheet&${hash}`;
    // Ask the page how tall it is, then capture exactly that.
    writeFileSync(`${work}/size.html`, `<iframe style="width:1400px;height:10px;border:0" src="${url}"></iframe><pre></pre><script>onload=()=>document.querySelector("pre").textContent=document.querySelector("iframe").contentDocument.documentElement.scrollHeight</script>`);
    const height = /<pre>(\d+)<\/pre>/.exec(chrome("--allow-file-access-from-files", "--window-size=1400,900", "--dump-dom", pathToFileURL(`${work}/size.html`).href))?.[1];
    if (!height) throw new Error(`Could not size ${name}`);
    chrome(`--window-size=1400,${height}`, `--screenshot=${root}preview/${name}.png`, url);
    console.log(`preview/${name}.png 1400x${height}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
