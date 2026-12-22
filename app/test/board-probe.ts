import { isTauri } from "@tauri-apps/api/core";
import { boardService } from "../src/board/cloud.ts";
import { createBoard } from "../src/board/model.ts";

declare const FIXTURE: { origin: string; id: string; token: string; viewer: string; stage: string; shell: string };

async function run() {
  const { origin, id, token, stage, shell } = FIXTURE;
  if (isTauri() !== (shell === "tauri")) throw new Error("Unexpected client");
  const service = boardService(origin);
  if (stage === "create") {
    await service.create(createBoard("Browser", id), token);
  } else {
    const board = stage === "reopen" ? await service.view(id, token) : await service.read(id, token);
    if (stage === "save") {
      if (board.title !== "Browser" || board.revision !== 0) throw new Error("Incorrect saved board");
      await service.save({ ...board, title: "Tauri", revision: 1 }, token, 0, "native-save");
      await service.allowViewer(id, token, FIXTURE.viewer);
    } else if (board.title !== "Tauri" || board.revision !== 1) {
      throw new Error("Incorrect Tauri revision");
    }
  }
}

run().then(() => "ok", error => error.message).then(body => {
  document.body.textContent = body;
  return fetch("/result", { method: "POST", body });
});
