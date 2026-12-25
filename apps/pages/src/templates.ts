// The pages a person can start from: each a name, an icon and what it is for, and its writing as lines of Markdown
// (clip.ts reads a line as a block, the same way it reads pasted lines). A list's mark alone ("-", "1.", "- [ ]") is an
// empty row of that list, and an empty line an empty line of text to write on. Picking one fills an empty page, or
// starts a new page when this one has writing on it (main.tsx).
import { fromText, type Loose } from "./clip";

export interface Template {
  name: string;
  /** One emoji: the page's icon. */
  icon: string;
  about: string;
  text: string;
}

export const TEMPLATES: Template[] = [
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

/** A template's writing as blocks, with no ids yet. */
export const templateBlocks = (template: Template): Loose[] =>
  template.text.split("\n").flatMap((line) => (line ? fromText(/^(-|\d+\.|- \[[ x]\]|>)$/.test(line) ? `${line} ` : line) : [{ kind: "text" as const, text: "" }]));
