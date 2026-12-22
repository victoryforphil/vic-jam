export type Copied = { url: string; ok: boolean };

// One copy at a time. A newer copy or a cancel makes earlier work stale: a pending lookup
// never reaches the clipboard, and a pending write never reports back.
export function linkCopier(write: (url: string) => Promise<void>) {
  let latest = 0;
  return {
    cancel() { latest++; },
    async copy(found: string | Promise<string | undefined>): Promise<Copied | undefined> {
      const turn = ++latest;
      // Write a known link synchronously. Some webviews only allow it inside the click.
      const url = typeof found === "string" ? found : await found;
      if (!url || turn !== latest) return;
      let ok = true;
      try {
        await write(url);
      } catch {
        ok = false;
      }
      if (turn === latest) return { url, ok };
    },
  };
}
