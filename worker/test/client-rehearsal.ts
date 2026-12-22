import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newOwnerToken } from "../../app/src/board/cloud.ts";
import { validateBoard } from "../../app/src/board/model.ts";
import { start } from "./runtime.ts";

const flags = process.argv.slice(2);
const writable = flags[0] === "--writer";
if (writable) flags.shift();
if (flags.shift() !== "--" || !flags.length) {
  console.error("Usage (from worker): node test/client-rehearsal.ts [--writer] -- <command> [args...]");
  process.exit(2);
}
const [command, ...args] = flags;
const dir = await mkdtemp(join(tmpdir(), "vicjam-client-"));
try {
  // Use empty assets; this rehearsal only exercises the loopback API and MCP.
  const assets = join(dir, "assets");
  await mkdir(assets);
  const worker = await start(join(dir, "state"), true, assets, 48765);
  try {
    if (worker.url !== "http://127.0.0.1:48765") throw new Error("Expected the rehearsal port 48765");
    const board = validateBoard(JSON.parse(await readFile(new URL("../../app/test/graph-board.json", import.meta.url), "utf8")));
    const owner = newOwnerToken();
    const viewer = newOwnerToken();
    await worker.client.create(board, owner);
    await worker.client.allowViewer(board.id, owner, viewer);
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("VICJAM_")));
    const code = await new Promise<number>((resolve, reject) => {
      const child = spawn(command, args, { stdio: "inherit", env: {
        ...env,
        VICJAM_MCP_BOARD_ID: board.id,
        VICJAM_MCP_AUTHORIZATION: `Bearer ${writable ? owner : viewer}`,
        VICJAM_MCP_REVIEW_GRANT: writable ? viewer : "",
      } });
      child.once("error", reject);
      child.once("exit", code => resolve(code ?? 1));
    });
    const reopened = await worker.client.read(board.id, owner);
    console.log(`Synthetic board ${board.id}: revision ${board.revision} → ${reopened.revision}.`);
    process.exitCode = code;
  } finally {
    await worker.stop();
  }
} finally {
  await rm(dir, { force: true, recursive: true });
}
