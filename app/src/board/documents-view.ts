const KEY = "vic-jam:documents-view";
export type DocumentsView = "list" | "gallery";

/** How this profile last chose to see Documents. Gallery, unless it chose List. */
export const documentsView = {
  read(storage?: Pick<Storage, "getItem">): DocumentsView {
    // Reading `localStorage` itself throws when the browser blocks storage, so it happens inside the try.
    try { return (storage ?? localStorage).getItem(KEY) === "list" ? "list" : "gallery"; } catch { return "gallery"; }
  },
  write(view: DocumentsView, storage?: Pick<Storage, "setItem">) {
    try { (storage ?? localStorage).setItem(KEY, view); } catch { /* The choice still holds until the page closes. */ }
  },
};
