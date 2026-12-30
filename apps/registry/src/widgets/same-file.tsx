// One file on three people's screens, each looking at it their way. A task that is ticked on one is on all.
import { Calendar03Icon, CheckListIcon, File02Icon, KanbanIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Avatar } from "alto-ui/kit/avatar";
import { Icon } from "alto-ui/kit/icons";
import { NumberPop } from "alto-ui/kit/number-pop";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { calm, useInView } from "./parts/playing";
import "./widget.css";
import "./same-file.css";

const PLAN = ["Pick the photos", "Write the words", "Print the posters", "Invite everyone", "Hang them up"];
/** The day of the month each is due. */
const DUE = [4, 9, 13, 18, 24];
const SCREENS = [
  { who: "Ana", icon: KanbanIcon, color: "#8a5cd6" },
  { who: "Jo", icon: CheckListIcon, color: "#2f6fed" },
  { who: "Mei", icon: Calendar03Icon, color: "#e0563f" },
];

export default function SameFile() {
  const root = useRef<HTMLElement>(null);
  const seen = useInView(root);
  const [done, setDone] = useState([true, false, false, false, false]);
  const [front, setFront] = useState(1);
  const [last, setLast] = useState({ who: 0, what: 0, on: true });
  /** How often the others still do something by themselves: once for each thing done here. */
  const [turns, setTurns] = useState(1);

  const tick = (what: number, who: number) => {
    setLast({ who, what, on: !done[what] });
    setDone(done.map((d, i) => (i === what ? !d : d)));
  };
  // Somebody else goes on, a moment later.
  useEffect(() => {
    const what = done.indexOf(false);
    if (!seen || !turns || what < 0 || calm()) return;
    const then = setTimeout(() => (setTurns(turns - 1), tick(what, (front + 1) % 3)), 1700);
    return () => clearTimeout(then);
  }, [seen, turns, done, front]);
  const mine = (what: number) => (tick(what, front), setTurns(1));

  const count = done.filter(Boolean).length;
  const before = (i: number) => done.slice(0, i).filter((d) => d === done[i]).length;
  return (
    <section ref={root} className="widget same-file" aria-label="Everyone in the same file">
      <div className="same-file-screens">
        {SCREENS.map(({ who, icon, color }, s) => (
          <div key={who} className="same-file-screen" data-place={(s - front + 4) % 3} style={{ "--color": color } as CSSProperties}>
            <header>
              <Avatar name={who} size={24} />
              {who}
              <Icon name={icon} size={20} />
            </header>
            <div inert={s !== front}>
              {s === 1 ? (
                PLAN.map((what, i) => (
                  <button key={what} type="button" className="same-file-task" aria-pressed={done[i]} onClick={() => mine(i)}>
                    <i><Icon name={Tick02Icon} size={12} /></i>
                    {what}
                  </button>
                ))
              ) : s === 0 ? (
                <div className="same-file-board">
                  <small>To do</small>
                  <small>Done</small>
                  {PLAN.map((what, i) => (
                    <button key={what} type="button" aria-pressed={done[i]} style={{ "--i": before(i), "--side": done[i] ? 1 : 0 } as CSSProperties} onClick={() => mine(i)}>{what}</button>
                  ))}
                </div>
              ) : (
                <div className="same-file-month">
                  {[..."SMTWTFS"].map((letter, i) => (
                    <small key={i}>{letter}</small>
                  ))}
                  {Array.from({ length: 31 }, (_, d) => {
                    const i = DUE.indexOf(d + 1);
                    return i < 0 ? <span key={d}>{d + 1}</span> : <button key={d} type="button" aria-label={PLAN[i]} title={PLAN[i]} aria-pressed={done[i]} onClick={() => mine(i)}>{d + 1}</button>;
                  })}
                </div>
              )}
            </div>
            {s !== front && <button type="button" className="same-file-open" aria-label={`${who}’s screen`} onClick={() => setFront(s)} />}
          </div>
        ))}
        <div className="same-file-file">
          <Icon name={File02Icon} size={24} />
          <div>
            <strong>Photo show</strong>
            <small aria-live="polite">
              <span style={{ color: SCREENS[last.who]!.color }}>{SCREENS[last.who]!.who}</span> {last.on ? "did" : "undid"} “{PLAN[last.what]}”
            </small>
          </div>
          <NumberPop value={`${count}/${PLAN.length}`} />
        </div>
      </div>
    </section>
  );
}
