// Opt-in smoke test. The real browser and Tauri dev wrapper load the same temporary page.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { build } from "esbuild";
import { newOwnerToken } from "../../app/src/board/cloud.ts";
import { start } from "./runtime.ts";

const browser = process.env.CHROMIUM_PATH;
if (!browser) throw new Error("Set CHROMIUM_PATH to a Chromium executable.");
await mkdir(".wrangler", { recursive: true });
const dir = await mkdtemp(resolve(".wrangler", "clients-"));
const token = newOwnerToken();
const viewer = newOwnerToken();
const id = crypto.randomUUID();

async function exercise(origin: string, shell: "browser" | "tauri", stage: "create" | "save" | "reopen") {
  const bundle = await build({
    entryPoints: ["../app/test/board-probe.ts"], bundle: true, write: false, format: "esm",
    define: { FIXTURE: JSON.stringify({ origin, id, token: stage === "reopen" ? viewer : token, viewer, stage, shell }) },
  });
  const { promise, resolve: report } = Promise.withResolvers<string>();
  const page = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/" && req.headers.host === "127.0.0.1:1420") {
      res.setHeader("Content-Type", "text/html");
      res.end(`<!doctype html><title>Vic Jam client verification</title><body><script type="module">${bundle.outputFiles[0].text}</script>`);
    } else if (req.url === "/result" && req.method === "POST") {
      let output = "";
      req.on("data", chunk => output += chunk);
      req.on("end", () => { res.end(); report(output); });
    } else {
      res.writeHead(404).end();
    }
  });
  page.listen(1420, "127.0.0.1");
  await once(page, "listening");
  const child = shell === "browser"
    ? spawn(browser!, ["--headless", "--disable-gpu", "--no-first-run", "--user-data-dir=" + dir + "/profile",
      "http://127.0.0.1:1420"], { stdio: "ignore" })
    : spawn("../target/debug/vic-jam", [], { stdio: "inherit" });
  const timeout = setTimeout(() => report("Client timed out"), 25_000);
  try {
    child.once("error", error => report(error.message));
    child.once("exit", code => report("Client exited early: " + code));
    const result = await promise;
    assert.equal(result, "ok");
    console.log(`PASS  ${shell} / ${stage} / shared board`);
  } finally {
    clearTimeout(timeout);
    if (child.kill()) await once(child, "exit");
    page.closeAllConnections();
    await new Promise<void>(resolve => page.close(() => resolve()));
  }
}

let worker = await start(dir);
try {
  await exercise(worker.url, "browser", "create");
  await worker.stop();
  worker = await start(dir);
  console.log("PASS  restarted local Worker and Durable Object");
  await exercise(worker.url, "tauri", "save");
  await exercise(worker.url, "browser", "reopen");
} finally {
  await worker.stop();
  await rm(dir, { recursive: true, force: true });
}
