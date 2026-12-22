import { constants } from "node:fs";
import { link, mkdtemp, open, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseBoardText } from "../app/src/board/portable-file.ts";

export class CliError extends Error {
  readonly code: number;

  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export async function readText(path: string, limit: number, kind: string) {
  let bytes: Uint8Array;
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile()) throw new CliError(3, `Expected a regular ${kind} file.`);
      if (stat.size > limit) throw new CliError(2, `${kind} file exceeds ${limit / 1024 / 1024} MiB.`);
      bytes = new Uint8Array(stat.size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, null);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset !== stat.size) throw new CliError(3, `${kind} file changed while reading.`);
      bytes = bytes.subarray(0, offset);
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(3, `Could not read ${kind} file.`);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new CliError(2, `Expected a UTF-8 ${kind} file.`);
  }
}

export const maxBatchBytes = 1024 * 1024;

export async function readBatchFile(path: string, fields: readonly string[]) {
  const text = await readText(path, maxBatchBytes, "Batch");
  return parseBoardText(text, value => {
    if (!isRecord(value) || Object.keys(value).some(key => !fields.includes(key))) {
      throw new CliError(2, `Expected a JSON batch with only ${fields.join(", ")}.`);
    }
    return value;
  });
}

export async function saveNewFile(path: string, text: string) {
  const output = resolve(path);
  let temporary: string | undefined;
  try {
    temporary = await mkdtemp(join(dirname(output), ".vicjam-"));
    const staged = join(temporary, "board");
    const file = await open(staged, "wx", 0o600);
    try {
      await file.writeFile(text, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    // Unlike rename, link installs the finished file atomically *only* if the name is unused.
    await link(staged, output);
  } catch (error) {
    if (isRecord(error) && error.code === "EEXIST") {
      throw new CliError(3, "Output already exists. Choose a new .vicjam.json path.");
    }
    throw new CliError(3, "Could not save the output. Use a writable directory on a filesystem that supports hard links.");
  } finally {
    if (temporary) {
      // Failed staging cleanup cannot undo publication of the completed output file.
      await rm(temporary, { recursive: true, force: true }).catch(() => {
        process.stderr.write("vicjam: Could not remove the private .vicjam-* staging directory.\n");
      });
    }
  }
}
