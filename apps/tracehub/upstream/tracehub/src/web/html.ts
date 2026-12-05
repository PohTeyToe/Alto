// A copy of assistant-ui/tracehub tracehub/src/web/html.ts at f672f8409e705d7f0d9f88c6a874ce525a8e83b0: change it there, then pnpm tracehub:sync.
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
