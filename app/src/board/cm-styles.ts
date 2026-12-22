// The gateway and desktop CSP block injected <style> elements. The same rules are allowed as
// a constructed sheet, so adopt the ones the browser refused. CodeMirror rewrites its one tag
// as new editors bring new rules, so call this again after each editor is set up.
const sheets = new WeakMap<HTMLStyleElement, { sheet: CSSStyleSheet; text: string }>();

export function adoptBlockedStyles() {
  for (const tag of document.head.querySelectorAll("style")) {
    const text = tag.textContent ?? "";
    let adopted = sheets.get(tag);
    if (!adopted) {
      if (tag.sheet || !text.includes(".cm-content")) continue;
      adopted = { sheet: new CSSStyleSheet(), text: "" };
      sheets.set(tag, adopted);
      document.adoptedStyleSheets = [adopted.sheet, ...document.adoptedStyleSheets];
    }
    if (adopted.text !== text) adopted.sheet.replaceSync(adopted.text = text);
  }
}
