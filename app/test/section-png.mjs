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
    await until(() => results.length === 1);
    document.querySelector('[aria-label="Zoom out"]').click();
    await until(() => zoom.innerText === "80%");
    await run("Copy as PNG");
    await until(() => results.length === 2);
    denied = true;
    await run("Copy as PNG");
    await until(() => document.querySelector('[role="alert"]')?.textContent.includes("Save as PNG"));
    await run("Save as PNG");
    await until(() => results.length === 3);
    if (results[2].source !== "Validation.png" || results.some(r =>
      r.width !== 556 || r.height !== 216 || r.type !== "image/png" || r.hash !== results[0].hash
    )) throw new Error(JSON.stringify(results));
    return results;
  } finally {
    delete navigator.clipboard;
    HTMLAnchorElement.prototype.click = click;
  }
}
