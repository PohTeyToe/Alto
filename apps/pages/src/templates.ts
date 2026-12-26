// The pages a person can start from: each a name, an icon and what it is for, and its writing as lines of Markdown
// (clip.ts reads a line as a block, the same way it reads pasted lines). A list's mark alone ("-", "1.", "- [ ]") is an
// empty row of that list, and an empty line an empty line of text to write on. The first is the guide to the app itself. Picking one fills an empty page, or
// starts a new page when this one has writing on it (main.tsx).
import { fenceKind, fromText, type Loose } from "./clip";

export interface Template {
  name: string;
  /** One emoji: the page's icon. */
  icon: string;
  about: string;
  text: string;
}

export const TEMPLATES: Template[] = [
  {
    name: "Guide to Pages",
    icon: "📖",
    about: "Everything Pages does, on one page you can try things out on.",
    text: `Pages is a page of writing per file. This page is the guide: everything the app does, in one place. It is a page like any other, so try things out right here.
## Writing
Click anywhere and type. **Enter** starts a new block: a paragraph, a heading, a row of a list, a quote, a code block, a sandbox, a table or a divider.
- Type \`/\` for commands: a menu of every kind of block in its sections, with the assistant, a new subpage, a link to another of your pages and Templates at its top.
- Markdown works as you type. At the start of a line, then a space: \`#\` for a heading, \`-\` for a bullet, \`1.\` for a number, \`[ ]\` for a to-do, \`>\` for a quote. Three backticks make a code block and \`---\` a divider.
- Select some words and a bar appears: **bold**, *italic*, <u>underline</u>, ~~strikethrough~~, ==highlight==, \`code\` and [links](https://alto-os.com), and the letter **A** gives them <color blue>a color</color> or <bg green>a ground</bg>.
## Blocks
- [x] Tick a to-do by clicking its box, like this one
- [ ] Hover over a block and drag the grip at its left to move it
- [ ] Click the grip for Turn into, Duplicate and Delete
- **Tab** sets a list's row in
  - like this, and **Shift Tab** brings it back out.
> A quote stands apart from the rest, with a line beside it.
> [!NOTE] A **callout** is a note that stands out, on a ground of its own. Its grip's menu gives it a background and a text color, and a press on its icon picks another.
\`\`\`
Code keeps its spacing and its letters.
const pages = "one per file";
\`\`\`
**Math** is an equation written in LaTeX. Click it to see what it is written with.
$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$
A **sandbox** is a small web page: its HTML is the block's code, and the page shows it right above. It is drawn without its scripts until you press **Run**.
\`\`\`html sandbox
<button>Pressed 0 times</button>

<style>
  body { font: 15px/1.5 system-ui; padding: 8px 16px; }
</style>

<script>
  let presses = 0;
  const button = document.querySelector("button");
  button.onclick = () => (button.textContent = "Pressed " + ++presses + " times");
</script>
\`\`\`
A **table** is rows of cells with headings over them. Click a cell and type; **Tab** goes to the next one. The grips on its edge insert, move and delete rows and columns, and the bars at its right and under it add one.
| Block | Type this | Good for |
| --- | --- | --- |
| Heading | # | A section's name |
| To-do | [ ] | What is left to do |
| Table | /table | Things with the same parts |
---
## Highlighting blocks
Drag from the empty space beside the page to draw a band over several blocks. The same bar comes up for all of them, with Duplicate and Delete. **Backspace** deletes them, **Esc** lets go, and copying takes them whole.
## The page itself
- **Title, icon and cover.** Hover just above the title for Add icon and Add cover. An icon is an emoji or one of the drawn icons. Add details puts the page's tags, when it was made and its author under the title. A cover can move: turn on Motion where you pick it.
- **Pin.** A pinned page comes first in your list of pages.
- **Headings.** The dashes at the right edge are this page's headings. Hover to see their names, and click one to go there.
- **Undo and redo** take back your own changes, never someone else's.
## The bar
- **The app's icon**, at the far left, opens App info: what Pages is, who it is by, what it may use and where its updates come from.
- **The sidebar button** beside it lists all your pages, each with a menu of its own. Click one to open it.
- **The page's name** opens its menu: New page (blank, from a template, or from a Markdown file), Rename, the icon and cover, Duplicate, Copy as Markdown, Download (as Markdown, a web page or plain text), Commands and Delete.
- **Settings** has text size, full width, spell check, the glass look and the dark theme, with Clear page and Delete page at the bottom.
- **The faces** at the far right are who has the page open right now. Click them to see who is who.
- **Share**, beside them, invites people and sets who the page's link lets in.
## Templates
An empty page offers **Templates** and **Import**. Each template is shown as the page it makes. On an empty page a template fills that page; on a page with writing it opens a new one. Typing \`/templates\` opens them too.
## The assistant
The round button at the bottom right opens the assistant. Ask it about the page, or say what to write or change: it edits the page as you watch, and Undo takes back what it did. It works on what you have selected when you say "this".
## Together
A page is live for everyone on it: what others write appears as they type. Agents can read and edit it too, by the same rules as people. Changes to different blocks all stay; when two people change the same block, the later one wins.
## Every command
Press **⌘ /** (Ctrl / on Windows) for the full list of commands and keyboard shortcuts.`,
  },
  {
    name: "Meeting notes",
    icon: "🗓️",
    about: "Who was there, what was decided, and who does what next.",
    text: `## Attendees
-
## Agenda
1.
## Notes
-
## Decisions
-
## Action items
- [ ] `,
  },
  {
    name: "To-do list",
    icon: "✅",
    about: "Today, this week and later, each a list to tick off.",
    text: `## Today
- [ ]
## This week
- [ ]
## Later
- [ ] `,
  },
  {
    name: "Project plan",
    icon: "🚀",
    about: "The goal, the milestones on the way, and what could go wrong.",
    text: `## Goal
What this project is for, in a sentence or two.
## Milestones
- [ ] Kickoff
- [ ] First version
- [ ] Review
- [ ] Launch
## Who does what
-
## Risks
-
## Open questions
- `,
  },
  {
    name: "Weekly plan",
    icon: "📅",
    about: "The week's priorities, then a list for each day.",
    text: `## This week's priorities
1.
2.
3.
## Monday
- [ ]
## Tuesday
- [ ]
## Wednesday
- [ ]
## Thursday
- [ ]
## Friday
- [ ]
## Notes
`,
  },
  {
    name: "Journal",
    icon: "📔",
    about: "A day's entry: what happened, what you're grateful for, what's next.",
    text: `## How today went

## Grateful for
-
## On my mind

## Tomorrow
- [ ] `,
  },
  {
    name: "Trip plan",
    icon: "✈️",
    about: "What to book before you go, a day-by-day plan, and what to pack.",
    text: `## Before we leave
- [ ] Book flights
- [ ] Book a place to stay
- [ ] Check passports
## Itinerary
### Day 1
-
### Day 2
-
## Ideas
-
## Packing
- [ ] `,
  },
  {
    name: "Reading list",
    icon: "📚",
    about: "What you're reading now, what's next, and what you've finished.",
    text: `## Reading now
-
## Up next
- [ ]
## Finished
- [x]
## Notes and quotes
> `,
  },
  {
    name: "Recipe",
    icon: "🍳",
    about: "Ingredients to tick off and steps to follow in order.",
    text: `Serves 4 · 30 minutes
## Ingredients
- [ ]
## Steps
1.
2.
3.
## Notes
- `,
  },
  {
    name: "One-on-one",
    icon: "🤝",
    about: "Topics from each side, feedback, and what was agreed.",
    text: `## Their topics
-
## My topics
-
## Feedback
-
## Agreed next steps
- [ ] `,
  },
  {
    name: "Brainstorm",
    icon: "💡",
    about: "A question, every idea that comes, then the few worth doing.",
    text: `## The question
What are we trying to work out?
## Ideas
-
## Worth trying
1.
## Next steps
- [ ] `,
  },
];

/**
 * A template's writing as blocks, with no ids yet: a line each, the lines between two fences of three backticks one
 * block of code, or a sandbox where the first fence says `html sandbox`, and the lines of a Markdown table one table.
 */
export function templateBlocks(template: Template): Loose[] {
  const lines = template.text.split("\n");
  const out: Loose[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const close = /^```(html sandbox)?$/.test(line) ? lines.indexOf("```", i + 1) : -1;
    if (close > 0) {
      out.push({ kind: fenceKind(line), text: lines.slice(i + 1, close).join("\n") });
      i = close;
    } else if (line.startsWith("|")) {
      let end = i;
      while (lines[end + 1]?.startsWith("|")) end++;
      out.push(...fromText(lines.slice(i, end + 1).join("\n")));
      i = end;
    } else if (!line) out.push({ kind: "text", text: "" });
    else out.push(...fromText(/^(-|\d+\.|- \[[ x]\]|>)$/.test(line) ? `${line} ` : line));
  }
  return out;
}
