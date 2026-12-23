// Runs before the app loads, so nothing paints in the wrong theme. Keep in step with src/board/appearance.tsx.
(() => {
  let choice;
  try {
    choice = localStorage.getItem("vic-jam:appearance");
  } catch {
    // Site storage can be disabled. The OS preference still works.
  }
  const light = choice === "light" || (choice !== "dark" && !matchMedia("(prefers-color-scheme: dark)").matches);
  Object.assign(document.documentElement.dataset, {
    appearance: light ? "light" : "dark", iuTheme: light ? "light" : "instrument",
  });
})();
