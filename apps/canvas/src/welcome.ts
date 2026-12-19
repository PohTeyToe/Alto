// The board a signed-out Home starts with: Alto's Home has a Canvas file called Welcome on it, under one id
// (workers/dashboard/src/lib/apps.ts WELCOME_FILE), and the first time that file opens in a browser that has nothing
// kept for it, this is the board. It says what Alto is to someone who has just arrived, in the board's own items, so
// every part of it can be moved, changed or removed: after that it is the person's board as any other.
import { addItems, DEFAULTS, itemOf, type State } from "../backend/src/board";

/** The Welcome file's id, as Alto's Home names it. */
export const WELCOME_FILE = "welcome";

/** The notes, left to right: what each is about, then what to know. An arrow joins each to the next. */
const NOTES = [
  { fill: "yellow-soft", text: "Apps\n\nHome holds your apps. Click one to open it. Right-click one, or the ground between them, for more." },
  { fill: "blue-soft", text: "Files\n\nWhat you make in an app is a file, like this board. Browse, in the dock, lists them all." },
  { fill: "green-soft", text: "On Home\n\nIn Browse, right-click a file or a folder and choose Add to Home. On Home, its menu shows it as a widget." },
  { fill: "pink-soft", text: "Yours to keep\n\nSigned out, a board stays in this browser, which may clear it. Sign in and it moves to your account, to keep and to share." },
];
const SIDE = 220;
const STEP = SIDE + 60;
const ROW = 190;

/** The Welcome board, as a new one: its words over a row of notes. */
export function welcome(): State {
  const raw: unknown[] = [
    { id: "welcome-title", kind: "text", x: 0, y: 0, w: STEP * NOTES.length - 60, h: 64, text: "Welcome to Alto", size: 48, bold: true },
    {
      id: "welcome-about",
      kind: "text",
      x: 0,
      y: 84,
      w: STEP * NOTES.length - 60,
      h: 56,
      text: "Apps here are simple screens over files you own. This board is one of those files: move things around, draw on it, or clear it and start your own.",
      size: 20,
      color: "gray",
    },
    ...NOTES.map((note, i) => ({ id: `welcome-note-${i + 1}`, kind: "note", x: STEP * i, y: ROW, w: SIDE, h: SIDE, ...note })),
    ...NOTES.slice(1).map((_, i) => ({ id: `welcome-arrow-${i + 1}`, kind: "line", x: STEP * i + SIDE, y: ROW + SIDE / 2, w: STEP - SIDE, h: 0, from: `welcome-note-${i + 1}`, to: `welcome-note-${i + 2}`, color: "gray" })),
  ];
  const state: State = { items: [], settings: { ...DEFAULTS } };
  // Each over the one before it in the pile, as a person adding them in this order would leave them.
  addItems(state, raw.flatMap((one, i) => {
    const item = itemOf({ ...(one as object), z: i + 1 });
    return typeof item === "string" ? [] : [item];
  }));
  return state;
}
