// For the Stickies app (apps/stickies). `notes` are its Note, in its own paper colors.
import { Add01Icon, ArrowTurnBackwardIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState, type CSSProperties } from "react";
import { useKept } from "./kept";
import "./widget.css";
import "./stickies-widget.css";

const COLORS = ["yellow", "pink", "blue", "green", "purple", "gray"] as const;
export type Note = { id: string; text: string; color: (typeof COLORS)[number] };
const SAMPLE: Note[] = [
  { id: "1", text: "Buy lemons\nand the good olive oil", color: "yellow" },
  { id: "2", text: "Ask Ben about the van", color: "blue" },
  { id: "3", text: "Mom's birthday is on a Thursday", color: "pink" },
  { id: "4", text: "Call it Lighthouse?", color: "green" },
];
/** How each lies in the pile. */
const LEANS = [-1.5, 3, -5, 6];

/** Its notes stay in this browser. An app that has its own gives them, and `onChange` gets every note each time one is written on or added. */
export default function StickiesWidget({ notes: given, onChange }: { notes?: Note[]; onChange?: (notes: Note[]) => void }) {
  const [notes, setNotes] = useKept(given ? undefined : "stickies-widget", given ?? SAMPLE);
  const [top, setTop] = useState(0);
  const save = (next: Note[]) => (setNotes(next), onChange?.(next));
  const add = () => {
    save([...notes, { id: crypto.randomUUID?.() ?? String(Date.now()), text: "", color: COLORS[notes.length % COLORS.length]! }]);
    setTop(notes.length);
  };
  return (
    <div className="widget stickies-widget">
      {notes.map((note, i) => {
        const under = (i - top + notes.length) % notes.length;
        return (
          <div key={note.id} data-color={note.color} inert={under > 0} style={{ "--under": under, "--lean": `${LEANS[under % LEANS.length]}deg`, visibility: under > 3 ? "hidden" : undefined } as CSSProperties}>
            <textarea aria-label="Sticky" placeholder="Write something" spellCheck={false} value={note.text} onChange={(e) => save(notes.map((one) => (one === note ? { ...note, text: e.target.value } : one)))} />
            <footer>
              <button type="button" aria-label="New sticky" title="New sticky" onClick={add}>
                <HugeiconsIcon icon={Add01Icon} size={18} />
              </button>
              <button type="button" aria-label="Next sticky" title="Next sticky" onClick={() => setTop((top + 1) % notes.length)}>
                <HugeiconsIcon icon={ArrowTurnBackwardIcon} size={18} />
              </button>
            </footer>
          </div>
        );
      })}
    </div>
  );
}
