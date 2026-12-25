// What a page's tools say of themselves and take, for both who use them: the file's MCP server, for agents (host.ts),
// and the assistant in the page, which changes the page as the person it works for (src/assistant.ts). One wording, so
// an agent and the assistant are told the same thing about the same page.
import { BACKGROUNDS } from "alto-ui/kit/bg-colors";
import { KINDS, MAX } from "./doc";

export const INLINE = "Inline Markdown: **bold**, *italic*, <u>underline</u>, ~~struck~~, `code`, [words](https://…); a backslash before one of \\ * ~ ` [ ] < writes it plainly.";

/** What a page is, in a few lines: an MCP server's instructions begin with it, and so does what the assistant is told. */
export const GUIDE = `A page of writing: a title, an icon and a cover if it has them, and blocks in order (${KINDS.join(", ")}). read gives them. edit changes them by block id: put adds or replaces whole blocks, place moves them, remove deletes them. A block's text is inline Markdown; write a list as one block per row.`;

export const BLOCK = {
  type: "object",
  properties: {
    id: { type: "string", description: "1 to 64 letters, digits, - or _. Make one up for a new block." },
    kind: { type: "string", enum: [...KINDS], description: "text is a paragraph; bullet, number and todo are rows of a list; divider is a line across the page; sandbox is an HTML page shown running over its code." },
    text: { type: "string", description: `Its words. ${INLINE} A code block's are plain, with its line breaks. A sandbox's are its HTML, plain too, with any style and script elements it needs: it is shown without scripts until a person presses Run. A divider has none.` },
    checked: { type: "boolean", description: "A ticked to-do (kind todo)." },
    indent: { type: "integer", description: `How far in a list's row is set, 0 to ${MAX.indent} (bullet, number, todo).` },
  },
  required: ["id", "kind"],
} as const;

export const READ = {
  description: `The page's title, its icon and cover ("" for none), whether it is pinned, the page it is a subpage of (parent, a file's id, "" for none), and its blocks, in order. ${INLINE}`,
  parameters: { type: "object", properties: {} },
};

export const EDIT = {
  description: `Changes the page. put: blocks that are new or changed, whole (a new one goes last unless place names it). place: where blocks go, one after another, each after another block's id or first (null). remove: ids. A page holds at most ${MAX.blocks} blocks of ${MAX.text} characters, ${MAX.chars} in all. The same edit sent twice changes nothing more. Answers how many blocks the page has.`,
  parameters: {
    type: "object",
    properties: {
      title: { type: "string", description: `One line of at most ${MAX.title} characters.` },
      icon: { type: "string", description: 'One emoji, shown over the title. "" takes it away.' },
      cover: { type: "string", description: `The wallpaper over the title, by name: ${Object.keys(BACKGROUNDS).join(", ")}. "" takes it away.` },
      coverMotion: { type: "boolean", description: "Whether the cover flows slowly. Off, it holds still." },
      pinned: { type: "boolean", description: "Whether the page is pinned, for everyone on it." },
      parent: { type: "string", description: 'The page this one is a subpage of, by that page\'s file id. "" makes it a page of its own.' },
      put: { type: "array", items: BLOCK },
      place: { type: "array", items: { type: "object", properties: { id: { type: "string" }, after: { type: ["string", "null"] } }, required: ["id", "after"] } },
      remove: { type: "array", items: { type: "string" } },
    },
  },
};
