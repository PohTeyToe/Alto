// What a new conversation offers a few of, by its mode (modes.ts). The apps are each
// small enough to write in one answer, with no server, and useful once it runs. `label` is the pill; `ask` is what it
// puts in the box, to read and change before it is sent, with enough said that the first version is the app and not a sketch of it.

import type { Mode } from "./modes";

export interface Idea {
  label: string;
  ask: string;
}

const BUILD: Idea[] = [
  { label: "Habit tracker with streaks", ask: "Make a habit tracker: a list of habits I can add, a row of the last 14 days to tick for each, and the current and longest streak beside it." },
  { label: "Split a bill with friends", ask: "Make a bill splitter: I add people and the items each one had, with tax and tip, and it shows what each person owes and who pays whom." },
  { label: "Weekly meal planner", ask: "Make a weekly meal planner: a grid of seven days by breakfast, lunch and dinner that I fill in, and a shopping list built from the ingredients I note under each meal." },
  { label: "Flashcards that repeat what I miss", ask: "Make a flashcard app with decks I can write: it shows a card, I flip it and say whether I knew it, and cards I miss come back sooner than ones I know." },
  { label: "Subscription tracker", ask: "Make a subscription tracker: I add each subscription with its price and renewal date, and it shows what I spend a month and a year and what renews next." },
  { label: "Kanban board", ask: "Make a kanban board with To do, Doing and Done columns: I add cards, drag them between columns and reorder them, and can rename or add columns." },
  { label: "Workout log", ask: "Make a workout log: I pick an exercise, log sets with weight and reps, and see my last session and my best for that exercise while I log." },
  { label: "Time zone meeting planner", ask: "Make a meeting planner across time zones: I add cities, drag a time slider, and see the hour in each city with working hours marked so I can find a slot that suits everyone." },
  { label: "Reading list with notes", ask: "Make a reading list: books I want to read, am reading and have finished, with a rating and notes for each, and a count of books finished this year." },
  { label: "Expense tracker with a chart", ask: "Make an expense tracker: I add expenses with an amount, category and date, and see this month's total, a chart by category and the list below it." },
  { label: "Markdown notes", ask: "Make a notes app: a list of notes on the left and an editor on the right that shows Markdown as formatted text, with search across all notes." },
  { label: "Focus timer with a day's log", ask: "Make a focus timer: 25 minutes of work then a 5 minute break, with a label for what I'm working on and a log of today's finished sessions by label." },
  { label: "Packing list by trip", ask: "Make a packing list app: I say how many days and what kind of trip, it suggests a list by category that I can edit, and I tick things off as I pack." },
  { label: "Colour palette maker", ask: "Make a colour palette maker: I pick a base colour and it gives matching palettes, shows each colour's hex and contrast against black and white, and copies a hex on click." },
  { label: "Mood journal", ask: "Make a mood journal: once a day I pick a mood and write a line, and a calendar of the month shows each day in its mood's colour with the line on hover." },
  { label: "Unit and currency converter", ask: "Make a converter for length, weight, temperature and volume: I type in either field and the other updates, with a swap button and my recent conversions listed." },
  { label: "Typing speed test", ask: "Make a typing speed test: a passage to type for 60 seconds with mistakes marked as I go, then words a minute, accuracy and my best score so far." },
  { label: "Recipe scaler", ask: "Make a recipe scaler: I paste a recipe's ingredients, pick how many servings I want, and it rescales every amount, in sensible fractions, with a checkbox for each as I cook." },
  { label: "Countdown to my events", ask: "Make a countdown app: I add events with a date, and each shows as a card counting down in days, hours and minutes, the nearest first, the past ones faded." },
  { label: "Plant watering schedule", ask: "Make a plant care app: I add each plant with how often it needs water, mark when I watered it, and see which plants are due today and which are overdue." },
  { label: "Savings goal tracker", ask: "Make a savings tracker: goals with a target and a date, deposits I log toward each, a progress bar, and how much a week I need to save to get there in time." },
  { label: "Invoice maker", ask: "Make an invoice maker: my details, the client's, line items with quantity and rate, tax, and a total, laid out as a clean invoice I can print or save as a PDF." },
  { label: "Memory card game", ask: "Make a memory game: a grid of face-down cards to match in pairs, with a move count, a timer, three sizes of grid and my best result for each." },
  { label: "Decision wheel", ask: "Make a decision wheel: I type the options, spin, and it lands on one with a little flourish; it keeps my lists so I can spin the same one again." },
];

const EDIT: Idea[] = [
  { label: "Make it dark", ask: "Add a dark look that follows the device, and check that everything still reads in it." },
  { label: "Make it work on a phone", ask: "Make the app work well on a phone: nothing cut off, and everything big enough to press." },
  { label: "Add search", ask: "Add a search field that narrows what is shown as I type." },
  { label: "Add undo", ask: "Let me undo the last few things I did, with a button and with the usual keys." },
  { label: "Add keyboard shortcuts", ask: "Add keyboard shortcuts for what I do most in it, and a way to see them." },
  { label: "Simplify it", ask: "Simplify the app: take out what isn't needed and make what is left clearer. Tell me what you took out." },
  { label: "Better empty state", ask: "Improve what the app shows while there is nothing in it: one line on what goes here, beside what adds it." },
  { label: "Fix what is broken", ask: "Look at what the app logs and at its code, and fix what is broken." },
];
const PLAN: Idea[] = [
  { label: "A trip with friends", ask: "Help me plan an app for a trip with friends: days, places and who pays for what. Ask me what you need to know first." },
  { label: "Running a small shop", ask: "Help me plan an app for a small shop: what is in stock, what sold and what to order. Ask me what you need to know first." },
  { label: "A household's chores", ask: "Help me plan an app that shares out a household's chores. Ask me what you need to know first." },
  { label: "Learning a language", ask: "Help me plan an app for learning a language a little every day. Ask me what you need to know first." },
  { label: "A wedding", ask: "Help me plan an app for a wedding: guests, tables, costs and what is still to do. Ask me what you need to know first." },
  { label: "Job applications", ask: "Help me plan an app that keeps track of my job applications. Ask me what you need to know first." },
  { label: "A reading club", ask: "Help me plan an app for a reading club: books, dates and what everybody thought. Ask me what you need to know first." },
  { label: "My week", ask: "Help me plan an app that gives my week a shape. Ask me what you need to know first." },
];
const ASK: Idea[] = [
  { label: "What can you make?", ask: "What kinds of apps can you make for me, and what can't you make?" },
  { label: "How do I put an app on Home?", ask: "How do I get an app you made onto Home?" },
  { label: "What should I make first?", ask: "I have never made an app. What would be a good first one, and why?" },
  { label: "Which app would save me time?", ask: "Ask me a few questions about my days, then tell me which small app would save me the most time." },
  { label: "How do I ask for an app?", ask: "What should I tell you about an app so that the first version is close to what I want?" },
  { label: "What makes an app easy to use?", ask: "What makes a small app easy to use? Give me a few things to look for." },
  { label: "List or board?", ask: "When is a list better than a board for keeping track of work?" },
  { label: "Can an app work with no network?", ask: "Can the apps you make work with no network, and what stops working?" },
];
const IDEAS: Record<Mode, Idea[]> = { build: BUILD, edit: EDIT, plan: PLAN, ask: ASK };

/** Whether `text` is an idea as it came, with nothing of the person's own in it. */
export const isIdea = (text: string) => Object.values(IDEAS).some((all) => all.some((idea) => idea.ask === text));

/** `count` of the ideas for a mode, a different few each time. */
export function someIdeas(mode: Mode, count: number): Idea[] {
  const pool = [...IDEAS[mode]];
  return Array.from({ length: Math.min(count, pool.length) }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!);
}
