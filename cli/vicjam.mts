#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readEditBatch } from "../app/src/board/edit-input.ts";
import { applyBatch, imageIds, validateBoard } from "../app/src/board/model.ts";
import { maxBoardFileBytes, parseBoardText, serializeBoardText } from "../app/src/board/portable-file.ts";
import { CliError, readBatchFile, readText, saveNewFile } from "./io.mts";
import { remoteJson } from "./remote.mts";

const usage = `Usage:
  vicjam inspect <board.vicjam.json>
  vicjam validate <board.vicjam.json>
  vicjam read <board.vicjam.json>
  vicjam edit <board.vicjam.json> --batch <batch.json> --out <new.vicjam.json>
  vicjam graph <board-id> --origin <origin> [--section <section-id>]
  vicjam preview <board-id> --origin <origin> --batch <batch.json>
  vicjam commit <board-id> --origin <origin> --batch <batch.json>

Credentials are injected only through VICJAM_* environment variables.
See docs/designs/local-cli.md for usage, credentials and exit codes.`;

const options = {
  batch: { type: "string" }, out: { type: "string" },
  origin: { type: "string" }, section: { type: "string" },
} as const;
const commandOptions = {
  inspect: [], validate: [], read: [], edit: ["batch", "out"],
  graph: ["origin", "section"], preview: ["origin", "batch"], commit: ["origin", "batch"],
} as const;

function argumentsFor(args: string[]) {
  try {
    const { positionals, values, tokens } = parseArgs({ args, allowPositionals: true, options, tokens: true });
    const [command, target] = positionals as [keyof typeof commandOptions, string];
    const flags = tokens.flatMap(token => token.kind === "option" ? [token.name] : []);
    const allowed: readonly string[] = Object.hasOwn(commandOptions, command) ? commandOptions[command] : [];
    if (!Object.hasOwn(commandOptions, command) || positionals.length !== 2 || !target ||
        flags.length !== new Set(flags).size || flags.some(flag => !allowed.includes(flag)) ||
        allowed.some(flag => flag !== "section" && !values[flag as keyof typeof values])) throw new Error();
    return { command, target, values };
  } catch {
    throw new CliError(2, "Invalid arguments. Run vicjam --help.");
  }
}

function boardPath(path: string) {
  if (!path.endsWith(".vicjam.json")) throw new CliError(2, "Expected a .vicjam.json board path.");
  return path;
}

async function run(args: string[]) {
  if (!args.length || (args.length === 1 && ["--help", "-h"].includes(args[0]))) return usage;
  const { command, target, values } = argumentsFor(args);
  if (command === "graph" || command === "preview" || command === "commit") {
    return remoteJson(command, target, values.origin!, values);
  }

  const board = parseBoardText(await readText(boardPath(target), maxBoardFileBytes, "Board"), validateBoard);
  const { id, formatVersion, revision, title } = board;
  switch (command) {
    case "inspect": return JSON.stringify({ formatVersion, id, revision, title,
      nodeCount: board.nodes.length, edgeCount: board.edges.length, assetCount: imageIds(board).size });
    case "validate": return JSON.stringify({ valid: true, formatVersion, id, revision });
    case "read": return JSON.stringify(board);
    case "edit": {
      const batch = readEditBatch(await readBatchFile(values.batch!, ["baseRevision", "edits"]));
      if (batch.baseRevision !== revision) throw new CliError(5, `Stale board revision. Current revision is ${revision}.`);
      const edited = applyBatch(board, batch);
      await saveNewFile(boardPath(values.out!), serializeBoardText(edited));
      return JSON.stringify({ formatVersion, id, revision: edited.revision });
    }
  }
}

try {
  process.stdout.write(await run(process.argv.slice(2)) + "\n");
} catch (error) {
  const message = error instanceof Error ? error.message.replace(/[\p{Cc}\p{Cf}]/gu, " ").slice(0, 512) : "Command failed.";
  process.stderr.write("vicjam: " + message + "\n");
  process.exitCode = error instanceof CliError ? error.code : 2;
}
