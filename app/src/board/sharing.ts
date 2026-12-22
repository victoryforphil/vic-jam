import { boardService, BoardServiceError, newOwnerToken } from "./cloud.ts";
import { createBoard, imageIds, type Board } from "./model.ts";
import { localImage } from "./images.ts";

export type ImageUpload = { id: string; state: "uploading" | "failed" };

// Fragments stay out of HTTP requests. The caller never chooses the service origin.
export function parseReview(hash: string) {
  const match = /^#view=([A-Za-z0-9_-]{1,128})\.([a-f0-9]{64})$/.exec(hash);
  return match ? { id: match[1], token: match[2] } : null;
}

type Credentials = { owner: string; viewer?: string; revision?: number };
export type Published = { url: string; revision: number };

export function sharing(id: string, service = boardService(), storage: Pick<Storage, "getItem" | "setItem"> = localStorage) {
  const key = "vic-jam:sharing:" + service.origin + ":" + id;
  function read(): Credentials | null {
    try {
      const data = JSON.parse(storage.getItem(key) ?? "null");
      if (data === null) return null;
      const valid = (token: unknown) => typeof token === "string" && /^[0-9a-f]{64}$/.test(token);
      if (valid(data.owner) && (!data.viewer || (valid(data.viewer) && data.viewer !== data.owner))) return data;
    } catch {
      // Parsing diagnostics can contain a fragment of the stored credentials.
    }
    throw new Error("Cannot read sharing permissions in this profile. Keep a local copy.");
  }
  const remember = (data: Credentials) => storage.setItem(key, JSON.stringify(data));
  const link = (viewer: string, revision: number): Published => ({
    url: service.origin + "/#view=" + id + "." + viewer, revision,
  });

  async function active(): Promise<Published | null> {
    const data = read();
    if (!data?.viewer) return null;
    try {
      const board = await service.view(id, data.viewer);
      return link(data.viewer, board.revision);
    } catch (error) {
      if (error instanceof BoardServiceError && error.status === 403) return null;
      throw error;
    }
  }

  async function publish(board: Board, current: Published | null, progress?: (upload?: ImageUpload) => void) {
    if (board.id !== id) throw new Error("Board changed. Open Share again.");
    const latest = await active();
    if (latest?.url !== current?.url || latest?.revision !== current?.revision) {
      throw new Error("The link changed. Open Share again.");
    }
    const data = read() ?? { owner: newOwnerToken() };
    // Save the owner credential before any upload, even if the response gets lost.
    remember(data);
    const images = imageIds(board);
    if (images.size && data.revision === undefined) {
      // Reserve an owner-only room. No viewer gets the snapshot until every image exists.
      await service.create(createBoard("Untitled", id), data.owner);
      data.revision = 0;
      remember(data);
    }
    if (data.revision === undefined) {
      await service.create(board, data.owner);
    } else {
      const saved = await service.read(id, data.owner);
      if (JSON.stringify(saved) !== JSON.stringify(board)) {
        if (saved.revision !== data.revision || board.revision <= saved.revision) {
          throw new Error("The saved board changed. Save a local copy and reopen before publishing.");
        }
        const existing = imageIds(saved);
        for (const asset of images) {
          if (existing.has(asset)) continue;
          progress?.({ id: asset, state: "uploading" });
          try {
            await service.uploadImage(id, data.owner, asset, await localImage(asset));
          } catch {
            progress?.({ id: asset, state: "failed" });
            throw new Error("Image upload failed. Retry or remove the image. Your draft is unchanged.");
          }
        }
        progress?.();
        await service.save(board, data.owner, saved.revision, crypto.randomUUID());
      }
    }
    data.revision = board.revision;
    remember(data);
    if (current) return { ...current, revision: board.revision };
    // Never re-enable an old link, including after a lost revocation response.
    data.viewer = newOwnerToken();
    remember(data);
    await service.allowViewer(id, data.owner, data.viewer);
    return link(data.viewer, board.revision);
  }

  async function revoke() {
    const data = read();
    if (!data) throw new Error("This profile no longer has owner access.");
    await service.revokeViewer(id, data.owner);
    delete data.viewer;
    remember(data);
  }

  // Serialize credential updates across tabs sharing the same profile.
  async function exclusive<T>(action: () => Promise<T>): Promise<T> {
    const locks = globalThis.navigator?.locks;
    return locks ? await locks.request(key, action) : action();
  }
  return {
    active,
    publish: (board: Board, current: Published | null, progress?: (upload?: ImageUpload) => void) =>
      exclusive(() => publish(board, current, progress)),
    revoke: () => exclusive(revoke),
  };
}
