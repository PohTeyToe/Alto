// A copy of assistant-ui/tracehub tracehub/src/web/html.ts at 730b10940fcf429da6a6eca06c324b1a1a9d24f2: change it there, then pnpm tracehub:sync.
const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ENTITIES[char]!);
}
