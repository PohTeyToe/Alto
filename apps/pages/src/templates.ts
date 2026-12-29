// The pages a person can start from: each a name, an icon and what it is for, and its writing as lines of Markdown
// (clip.ts reads a line as a block, the same way it reads pasted lines). A list's mark alone ("-", "1.", "- [ ]") is an
// empty row of that list, and an empty line an empty line of text to write on. The first is the guide to the app itself. Picking one fills an empty page, or
// starts a new page when this one has writing on it (main.tsx). Alto shows them on the app's start page too, by their names
// in the manifest's alto.templates.
import { fenceAt, fromText, type Loose } from "./clip";
import { PIECES } from "./pieces";

export interface Template {
  name: string;
  /** One emoji: the page's icon. */
  icon: string;
  about: string;
  text: string;
  /** Makes the page a skill (doc.ts Page.skill), with this for what it does and when to use it. */
  skill?: string;
  /** The files of a sandbox page, which its examples draw from. */
  files?: Record<string, string>;
}

/** A sandbox page to start from: two components and their styles, written about with each of them live. */
export const PROJECT: Template = {
  name: "Design system",
  icon: "🎨",
  about: "Your components live in a document, all from one set of files.",
  text: `Write about your components here, with each one live beside the words. **Run** at the top starts them all.
> [!TIP] The page's **Code** tab has the files every example uses: change one there and it changes everywhere. Type \`/\` and a component's name to add an example of it.
## Button
For the one thing to do next. Use \`quiet\` for everything beside it.
\`\`\`tsx example
<Button>Save</Button>
<Button tone="quiet">Cancel</Button>
<Button disabled>Saved</Button>
\`\`\`
## Card
A few things that belong together.
\`\`\`tsx example
<Card title="Lisbon" about="Four nights in May">
  <Button>Book</Button>
</Card>
\`\`\`
`,
  files: {
    "button.tsx": `import type { ComponentProps } from "react";

export function Button({ tone = "solid", ...props }: ComponentProps<"button"> & { tone?: "solid" | "quiet" }) {
  return <button type="button" className={\`button is-\${tone}\`} {...props} />;
}
`,
    "card.tsx": `import type { ReactNode } from "react";

export function Card({ title, about, children }: { title: string; about?: string; children?: ReactNode }) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {about && <p>{about}</p>}
      {children}
    </section>
  );
}
`,
    "styles.css": `:root {
  --ink: light-dark(#171717, #f5f5f5);
  --quiet: light-dark(#f0f0f0, #333333);
  --ground: light-dark(#ffffff, #262626);
  --line: light-dark(#e5e5e5, #404040);
  --round: 10px;
}

.button {
  height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--round);
  background: var(--quiet);
  color: var(--ink);
  font: inherit;
  cursor: pointer;
}
.button.is-solid {
  background: var(--ink);
  color: var(--ground);
}
.button:disabled {
  opacity: 0.4;
  cursor: default;
}

.card {
  width: 260px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: calc(var(--round) + 6px);
}
.card h3,
.card p {
  margin: 0 0 4px;
}
.card p {
  margin-bottom: 16px;
  opacity: 0.6;
}
`,
  },
};

export const TEMPLATES: Template[] = [
  {
    name: "Guide to Pages",
    icon: "📖",
    about: "Everything Pages does, on one page you can try things out on.",
    text: `Pages is a page of writing per file. This page is the guide: everything the app does, in one place. It is a page like any other, so try things out right here.
## Writing
Click anywhere and type. **Enter** starts a new block: a paragraph, a heading, a row of a list, a quote, a code block, a sandbox, a table or a divider.
- Type \`/\` for commands: a menu of every kind of block in its sections, with Ask Pages, a new subpage, a link to another of your pages and Templates at its top.
- Type \`@\` to tag someone the page is shared with, to add a date, or to link to a page, a file, an app or a chat by its name.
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
A **sandbox** is a small web app in files. **Preview** shows its page; **Code** shows its files as a tree, beside the one that is open. It is drawn without its scripts until you press **Run**. This one is a little app with the files an Alto app has: its manifest, its page, its styles, its script and its icon.
\`\`\`json sandbox manifest.json
{
  "name": "Checklist",
  "description": "A list of things to do, one list per file.",
  "start_url": "/",
  "display": "standalone",
  "icons": [{ "src": "/icon.svg", "sizes": "any", "type": "image/svg+xml" }],
  "alto": {
    "apis": ["files"],
    "extension": "checklist"
  }
}
\`\`\`
\`\`\`html sandbox index.html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Checklist</title>
    <link rel="icon" href="icon.svg">
    <link rel="stylesheet" href="src/styles.css">
  </head>
  <body>
    <header>
      <img src="icon.svg" alt="" width="28" height="28">
      <h1>Checklist</h1>
      <output id="left">2 left</output>
    </header>
    <ul id="list">
      <li><label><input type="checkbox" checked> Draw the icon</label></li>
      <li><label><input type="checkbox"> Write the page</label></li>
      <li><label><input type="checkbox"> Publish it to Alto</label></li>
    </ul>
    <form id="add">
      <input name="what" placeholder="Add something to do" autocomplete="off">
      <button>Add</button>
    </form>
    <script src="src/main.js"></script>
  </body>
</html>
\`\`\`
\`\`\`svg sandbox icon.svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="15" fill="#3b66bf"/>
  <path d="M19 33l9 9 17-19" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
\`\`\`
\`\`\`js sandbox src/main.js
// An Alto app is a page like this one, and a small backend that keeps each of its files.
// This demo has no backend: its list lives in the page, and is gone when the page is.
const list = document.querySelector("#list");
const left = document.querySelector("#left");

function count() {
  const n = list.querySelectorAll("input:not(:checked)").length;
  left.textContent = n ? n + " left" : "All done";
}

list.addEventListener("change", count);

document.querySelector("#add").addEventListener("submit", (event) => {
  event.preventDefault();
  const what = event.target.what.value.trim();
  if (!what) return;
  const box = Object.assign(document.createElement("input"), { type: "checkbox" });
  const label = document.createElement("label");
  label.append(box, " " + what);
  list.append(document.createElement("li"));
  list.lastChild.append(label);
  event.target.reset();
  count();
});

count();
\`\`\`
\`\`\`css sandbox src/styles.css
:root {
  --ink: light-dark(#171717, #ededed);
  --quiet: light-dark(#8f8f8f, #8f8f8f);
  --ground: light-dark(#f4f4f4, #ffffff12);
}
body {
  margin: 0;
  padding: 20px 24px;
  color: var(--ink);
  font: 14px/20px system-ui, sans-serif;
}
header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}
h1 {
  flex: 1;
  margin: 0;
  font-size: 17px;
  font-weight: 500;
}
output {
  color: var(--quiet);
  font-size: 13px;
}
ul {
  margin: 0 0 12px;
  padding: 0;
  list-style: none;
}
label {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 36px;
  padding: 0 10px;
  border-radius: 10px;
}
label:hover {
  background: var(--ground);
}
label:has(:checked) {
  color: var(--quiet);
  text-decoration: line-through;
}
input[type="checkbox"] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: #3b66bf;
}
form {
  display: flex;
  gap: 8px;
}
form input {
  flex: 1;
  height: 36px;
  padding: 0 12px;
  border: 0;
  border-radius: 10px;
  outline: 0;
  background: var(--ground);
  color: inherit;
  font: inherit;
}
button {
  height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: 10px;
  background: var(--ink);
  color: light-dark(#ffffff, #171717);
  font: 500 14px/20px system-ui, sans-serif;
}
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
- **Undo** takes back your last edit. **Redo** puts it back. Everyone on the page sees the result. Reloading or closing the page clears these steps.
## The bar
- **The sidebar button**, at the far left, lists all your pages, each with a menu of its own. Click one to open it.
- **The page's name** opens the menu for starting a new page, renaming or duplicating this one, and finding commands.
- **Download** in that menu lets you save the writing as Markdown, a web page or plain text. These copies leave out comments. To edit the writing in another page, choose **Import** on a blank page and pick the Markdown file.
- **Comments**, beside it, lists the page's comment threads. To comment, select some words and choose Comment in the bar that appears. The words stay marked, and a press on them, or on the face beside them, opens the thread right there.
**Settings** has text size, full width, spell check, the glass look and the dark theme, with Clear page and Delete page at the bottom.
- **The faces** at the far right are who has the page open right now. Click them to see who is who.
- **Share** lets the owner invite people as viewers or editors and choose who can open a link.
## Templates
An empty page offers **Templates** and **Import**. Each template is shown as the page it makes. On an empty page a template fills that page; on a page with writing it opens a new one. Typing \`/templates\` opens them too.
## App info
The app's icon at the bottom left opens App info: what Pages is, who it is by, what it may use and where its updates come from.
## Ask Pages
Choose the **eyes at the bottom right** to ask about this page. If you can edit it, try “Turn this list into a table.” Everyone on the page sees the change. Viewers can ask questions.
Select some words to show what you mean by “this”. Your AI provider can still receive the whole page, including code and comments, even resolved ones. The provider charges for use.
Type \`@\` or press **+** to mention someone or include a file, page, app or chat.
## Together
You can see each other type. Pages combines edits to different parts of a paragraph. If you both rewrite the same words, you may see two versions, one below the other. Agree on the wording and delete the extra line. An agent can replace a whole block at once.
## Every command
Press **⌘ /** (Ctrl / on Windows) for the full list of commands and keyboard shortcuts.`,
  },
  {
    name: "Project plan",
    icon: "🚀",
    about: "What you're making, who does what, and what comes when.",
    text: `> [!NOTE] **In one sentence:** what this is, and who it is for.
## Why now
What gets better once this is done, and what happens if nobody does it.
## Done looks like
- [ ] Something you could show someone
- [ ] A number that moved
## Milestones
| Milestone | Who | When | Status |
| --- | --- | --- | --- |
| First version to try |  |  | Not started |
| Shown to five people |  |  | Not started |
| Out to everyone |  |  | Not started |
## Risks
- What could stop this, and what we'd do then
## Not doing
- Good ideas for another time`,
  },
  {
    name: "Weekly plan",
    icon: "📅",
    about: "The week on one page: what matters, day by day.",
    text: `## This week
> [!TIP] The one thing that makes the week a good one:
## Days
- **Monday**
- **Tuesday**
- **Wednesday**
- **Thursday**
- **Friday**
## To do
- [ ] The hardest thing first
- [ ] Something I've put off
- [ ] Something small
## Looking back
What went well, what didn't, and what to change next week.`,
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
    name: "Decision",
    icon: "⚖️",
    about: "A choice, its options and why you picked one.",
    text: `> [!NOTE] **Decision:** not made yet. **By:** who decides, and when.
## The question
What we have to choose, in a sentence or two, and why it can't wait.
## Options
| Option | Good | Bad | Cost |
| --- | --- | --- | --- |
| The first one |  |  |  |
| The other one |  |  |  |
| Do nothing |  |  |  |
## What we picked, and why
The reason, so that nobody has to guess it in a year.
## Next steps
- [ ] Tell everyone it touches
- [ ] Look at it again in three months`,
  },
  {
    name: "Travel plan",
    icon: "🧳",
    about: "Bookings, days and what to pack for a trip.",
    text: `## Booked
| What | When | Where | Number |
| --- | --- | --- | --- |
| Getting there |  |  |  |
| Place to stay |  |  |  |
| Getting home |  |  |  |
## Day by day
### Day 1
- Arrive, drop the bags, walk around
### Day 2
- One thing planned, the rest open
### Day 3
- What we'd be sad to miss
## Pack
- [ ] Passport
- [ ] Charger
- [ ] Something warm
## Good to know
- Money, tickets for getting around, a word or two of the language`,
  },
  PROJECT,
  {
    name: "Components",
    icon: "🧩",
    about: "A grid of components, each with its look and its code to change.",
    text: `The pieces our apps are made of. Press Code on any of them to change it, or add your own beside it from its menu.
${PIECES.map((p, i) => `\`\`\`html grid ${p.name}\n${p.html}\n\`\`\`\n${i % 2 ? "\n" : ""}`).join("")}`,
  },
  {
    name: "Skill",
    icon: "🪄",
    about: "Teach agents how you do something, so they do it your way.",
    skill: "",
    text: `What an agent has made or done once it has followed this page, in a sentence or two.
## Steps
1.
2.
3.
## Rules
-
## Example
> What someone asks for
What a good answer to that looks like.
## Before finishing
- [ ] `,
  },
];

/**
 * A template's writing as blocks, with no ids yet: a line each, the lines between two fences of three backticks one
 * block of code, or a sandbox where the fence says so (clip.ts's fenceAt: a fence a file, one after another), and the
 * lines of a Markdown table one table.
 */
export function templateBlocks(template: Template): Loose[] {
  const lines = template.text.split("\n");
  const out: Loose[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = line.startsWith("```") ? fenceAt(lines, i) : undefined;
    if (fence) {
      out.push(fence.block);
      i = fence.end;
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
