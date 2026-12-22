import { isTauri } from "@tauri-apps/api/core";
import { boardService } from "../src/board/cloud.ts";
import { applyBatch, createBoard, undoBatch, validateBoard } from "../src/board/model.ts";
import { website } from "../src/board/links.ts";

declare const FIXTURE: { origin: string; id: string; token: string; viewer: string; stage: string; shell: string };

async function run() {
  const { origin, id, token, stage, shell } = FIXTURE;
  if (isTauri() !== (shell === "tauri")) throw new Error("Unexpected client");
  const service = boardService(origin);
  const source = "https://example.org/survey";
  const initial = createBoard("Browser", id);
  const fixture = applyBatch(initial, { baseRevision: 0, edits: [{ type: "create", node: {
    type: "link", id: "ref", label: source, x: 100, y: 100, width: 280, height: 122,
    preview: { title: "Harbor", description: "Survey notes" },
  } }] });
  if (website("javascript:alert(1)") || undoBatch(fixture, initial).nodes.length) throw new Error("Unsafe paste or undo");
  const restored = validateBoard(JSON.parse(JSON.stringify(fixture)));
  if (restored.nodes[0].label !== source) throw new Error("Lost link");
  if (stage === "create") {
    await service.create({ ...restored, revision: 0 }, token);
  } else {
    const board = stage === "reopen" ? await service.view(id, token) : await service.read(id, token);
    if (stage === "save") {
      if (board.title !== "Browser" || board.revision !== 0) throw new Error("Incorrect saved board");
      await service.save({ ...board, title: "Tauri", revision: 1 }, token, 0, "native-save");
      await service.allowViewer(id, token, FIXTURE.viewer);
    } else if (board.title !== "Tauri" || board.revision !== 1) {
      throw new Error("Incorrect Tauri revision");
    }
    const shared = stage === "save" ? await service.view(id, FIXTURE.viewer) : board;
    if (shared.nodes[0].label !== source || shared.nodes[0].preview?.description !== "Survey notes") {
      throw new Error("Lost shared preview");
    }
  }
}

run().then(() => "ok", error => error.message).then(body => {
  document.body.textContent = body;
  return fetch("/result", { method: "POST", body });
});
