export const maxBoardFileBytes = 16 * 1024 * 1024;

export function checkBoardFileSize(bytes: number) {
  if (bytes > maxBoardFileBytes) throw new Error("Board files are limited to 16 MiB.");
}

export function parseBoardText<T>(raw: string, validate: (value: unknown) => T): T {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON. Open an intact Vic Jam board file.");
  }
  return validate(value);
}

export function serializeBoardText(board: unknown) {
  const text = JSON.stringify(board, null, 2) + "\n";
  checkBoardFileSize(new Blob([text]).size);
  return text;
}
