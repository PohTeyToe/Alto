export function installTheme() {
  // D: the other of light and dark, as in Alto's shell (workers/dashboard/src/layout.tsx). Not with a modifier, held down,
  // while typing, or when the page takes the key. The kit's theme does it, loaded once it is needed: on the first press, or
  // before the page draws, to show what was chosen before. The page fades from the one to the other, as the shell's does
  // (workers/dashboard/src/lib/theme.ts shift, tailwind.css).
  const theme = () => import("../../packages/ui/src/kit/theme.tsx");
  const themeKept = (() => {
    try {
      return localStorage.getItem("theme");
    } catch {
      return null;
    }
  })();
  // Not awaited: the kit imports the stub client, so each would wait for the other. The page is held from showing instead.
  if (themeKept) {
    const page = document.documentElement.style;
    page.colorScheme = themeKept;
    page.visibility = "hidden";
    void theme().finally(() => (page.visibility = ""));
  }
  const fade = document.createElement("style");
  fade.textContent = "::view-transition-old(root), ::view-transition-new(root) { animation-duration: 300ms; animation-timing-function: ease-in-out; }";
  document.head.append(fade);
  document.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== "d" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
    if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
    void theme().then(({ isDark, setDark }) => {
      const change = () => setDark(!isDark());
      if (typeof document.startViewTransition !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
      document.startViewTransition(async () => {
        change();
        await new Promise((drawn) => setTimeout(drawn));
      });
    });
  });
}
