// Run on a disposable Vite origin with section-png.json open. No OS clipboard or disk writes.
// await (await import('/test/section-png.mjs')).checkSectionPng()
export async function checkSectionPng() {
  const section = document.querySelector('[data-item="validation"]');
  if (!section || Object.hasOwn(navigator, "clipboard")) throw new Error("Open the PNG fixture on a fresh page.");
  const zoom = document.querySelector('[title="Reset zoom"]');
  const results = [];
  let denied = false;
  const click = HTMLAnchorElement.prototype.click;

  async function until(done) {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (done()) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out waiting for ${done}`);
  }

  async function record(source, blob) {
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    bitmap.close();
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    results.push({ source, zoom: zoom.innerText, type: blob.type, width, height, hash });
  }

  async function run(label) {
    section.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    const action = () => Array.from(document.querySelectorAll('[role="menuitem"]')).find(b => b.textContent === label);
    await until(action);
    action().click();
    await until(() => document.querySelector('.section-export[open] footer button:last-child:enabled'));
    document.querySelector('.section-export footer button:last-child').click();
  }

  Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
    async write([item]) {
      if (denied) throw new DOMException("Denied", "NotAllowedError");
      await record("copy", await item.getType("image/png"));
    },
  } });
  try {
    HTMLAnchorElement.prototype.click = async function () {
      await record(this.download, await (await fetch(this.href)).blob());
    };
    zoom.click();
    await until(() => zoom.innerText === "100%");
    await run("Copy as PNG");
    await until(() => results.length === 1 && !document.querySelector(".section-export"));
    document.querySelector('[aria-label="Zoom out"]').click();
    await until(() => zoom.innerText === "80%");
    await run("Copy as PNG");
    await until(() => results.length === 2 && !document.querySelector(".section-export"));
    denied = true;
    await run("Copy as PNG");
    await until(() => document.querySelector('[role="alert"]')?.textContent.includes("Save as PNG"));
    document.querySelector('.section-export footer button:first-child').click();
    await until(() => results.length === 3);
    if (results[2].source !== "Validation.png" || results.some(r =>
      r.width !== 540 || r.height !== 200 || r.type !== "image/png" || r.hash !== results[0].hash
    )) throw new Error(JSON.stringify(results));
    await checkCrop();
    return results;
  } finally {
    delete navigator.clipboard;
    HTMLAnchorElement.prototype.click = click;
  }
}

async function checkCrop() {
  const { rasterizePng, sectionPicture } = await import("../src/board/png-export.ts");
  const { exportSvg } = await import("../src/board/svg-export.ts");
  const board = await (await fetch("/test/section-png.json")).json();
  const frame = board.nodes.find(n => n.id === "validation");
  // An outlying descendant expands the standalone SVG far beyond the PNG allocation limit.
  board.nodes.push({ ...board.nodes.find(n => n.id === "worker"), id: "overflow", x: -50000 });
  const svg = await exportSvg(board, frame.id);
  for (const padding of [0, 12]) {
    const picture = sectionPicture(svg, frame, padding, true);
    const url = URL.createObjectURL(new Blob([picture.svg], { type: "image/svg+xml" }));
    const blob = await rasterizePng(url, picture.width, picture.height);
    URL.revokeObjectURL(url);
    const image = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    image.close();
    const worker = ctx.getImageData(60 + padding, 80 + padding, 1, 1).data;
    if (canvas.width !== frame.width + 2 * padding || canvas.height !== frame.height + 2 * padding ||
        worker.join() !== "188,230,255,255" || (padding && ctx.getImageData(0, 0, 1, 1).data[3] !== 0)) {
      throw new Error("PNG frame, padding, alpha or world position changed");
    }
  }
}
