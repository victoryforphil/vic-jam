const KEY = "vic-jam:documents-view";
export type DocumentsView = "list" | "gallery";

/** How this profile last chose to see Documents. */
export const documentsView = {
  read(storage: Pick<Storage, "getItem"> = localStorage): DocumentsView {
    try { return storage.getItem(KEY) === "gallery" ? "gallery" : "list"; } catch { return "list"; }
  },
  write(view: DocumentsView, storage: Pick<Storage, "setItem"> = localStorage) {
    try { storage.setItem(KEY, view); } catch { /* The choice still holds until the page closes. */ }
  },
};
