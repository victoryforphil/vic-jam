export const webBoardId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const boardPath = (id: string) => `/b/${id}`;

export function webBoardRoute(path: string, hash: string) {
  if (hash.startsWith("#view")) return { kind: "review" } as const;
  // The signed-in library as a page. It owns no board, so it is never mistaken for the editor's home.
  if (/^\/documents\/?$/.test(path)) return { kind: "documents" } as const;
  if (path.startsWith("/b/")) {
    const id = path.slice(3);
    return { kind: "cloud", id: webBoardId.test(id) ? id : undefined } as const;
  }
  return { kind: "local" } as const;
}
