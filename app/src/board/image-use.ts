import { boardFiles } from "./files.ts";
import { removeLocalImage } from "./images.ts";
import { journaledBoards } from "./cloud-access.ts";

const NAME = "vic-jam:image-use";
let own = 0;

// Every open editor holds a shared lock, because its undo history or a fresh paste can need an image that no saved
// copy mentions yet. The browser releases it when the tab closes or crashes. Returns the release.
export function holdImages(): () => void {
  const locks = globalThis.navigator?.locks;
  if (!locks) return () => {};
  let release = () => {};
  const closed = new Promise<void>(resolve => { release = resolve; });
  void locks.request(NAME, { mode: "shared" }, async () => {
    own++;
    await closed;
    own--;
  }).catch(() => {});
  return release;
}

// Unsure counts as yes: a kept image is only wasted space, a removed one is lost work.
async function otherEditorsOpen() {
  try {
    const { held = [] } = await navigator.locks.query();
    return held.filter(lock => lock.name === NAME).length > own;
  } catch {
    return true;
  }
}

const cleanup = (keep?: () => Iterable<string>) => ({
  keep, othersOpen: otherEditorsOpen, removeImage: removeLocalImage, journals: journaledBoards,
});

/** Permanently deletes one local draft, and its images when nothing else can show them. */
export const deleteLocalDraft = (id: string, keep?: () => Iterable<string>) => boardFiles.deleteDraft(id, cleanup(keep));

/** Finishes image cleanup that an earlier deletion had to postpone. */
export const finishImageCleanup = (keep?: () => Iterable<string>) => boardFiles.cleanImages(cleanup(keep));

/**
 * Pictures of a cloud drawing that the desktop shows. The local copy is only a cache: the next cleanup removes it
 * unless a local draft or an unsynced edit uses the same picture.
 */
export const noteCloudImage = (asset: string) => boardFiles.noteUnusedImage(asset);
