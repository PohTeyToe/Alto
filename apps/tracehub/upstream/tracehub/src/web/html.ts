// A copy of assistant-ui/tracehub tracehub/src/web/html.ts at 4be5677064a68aa5585bcb4e0f47f839a73616ab: change it there, then pnpm tracehub:sync.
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
