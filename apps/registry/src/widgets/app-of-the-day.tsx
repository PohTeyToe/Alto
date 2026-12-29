// For the Explore app (apps/explore). The marks are the kit's (alto-ui/kit/app-marks).
import { useEffect, useState } from "react";
import { Icon, type AnyIcon } from "alto-ui/kit";
import { CanvasMark, DrawMark, PagesMark, RiffMark, StickiesMark } from "alto-ui/kit/app-marks";
import "./widget.css";
import "./app-of-the-day.css";

export type Pick = { id: string; name: string; line: string; about: string; icon: AnyIcon };
const PICKS: Pick[] = [
  { id: "canvas", name: "Canvas", line: "Think on a wall with no edges", about: "Boards for two, or for ten", icon: CanvasMark },
  { id: "pages", name: "Pages", line: "Write it down before it goes", about: "Pages you write together", icon: PagesMark },
  { id: "riff", name: "Riff", line: "Talk, and see it take shape", about: "A map of what you say", icon: RiffMark },
  { id: "stickies", name: "Stickies", line: "For what fits in one breath", about: "Notes, all in one place", icon: StickiesMark },
  { id: "draw", name: "Draw", line: "Let the pencil go first", about: "A sheet and a few pencils", icon: DrawMark },
];

export default function AppOfTheDay({ picks = PICKS, onOpen }: { picks?: Pick[]; onOpen?: (id: string) => void }) {
  const [at, setAt] = useState(0);
  // A server doesn't know what day it is for them.
  useEffect(() => setAt(Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / 86_400_000) % picks.length), [picks.length]);
  const app = picks[at];
  if (!app) return null;
  return (
    <div key={app.id} className="widget is-card app-of-the-day">
      <button type="button" className="app-of-the-day-art" aria-label="Show another app" onClick={() => setAt((at + 1) % picks.length)}>
        {[0, 1, 2, 3].map((i) => (
          <Icon key={i} name={app.icon} size={i ? 62 : 132} />
        ))}
      </button>
      <p>
        <span>App of the day</span>
        <strong>{app.line}</strong>
      </p>
      <div className="app-of-the-day-foot">
        <Icon name={app.icon} size={32} />
        <span>
          <strong>{app.name}</strong>
          <small>{app.about}</small>
        </span>
        <button type="button" onClick={() => onOpen?.(app.id)}>
          Open
        </button>
      </div>
    </div>
  );
}
