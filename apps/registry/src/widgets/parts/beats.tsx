// Beats: a drum machine. Press squares, press play.
import { Delete02Icon, PauseIcon, PlayIcon, ShuffleIcon } from "@hugeicons/core-free-icons";
import { IconButton } from "alto-ui/kit/icon-button";
import { IconSwap } from "alto-ui/kit/icon-swap";
import { Scrubber } from "alto-ui/kit/scrubber";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { makeSound, type Sound } from "./beats-sound";
import { Wave } from "./beats-wave";
import "./beats.css";

const ROWS = ["Kick", "Snare", "Hat", "Bass", "Bell"];
const STEPS = 16;
const FIRST = ["x---x---x---x-x-", "----x-------x---", "x-x-x-x-x-x-x-xx", "x--x--x---x-x---", "--x---x-x----x--"];
/** How likely each instrument is on a step, for the shuffle: on the beat, and between. */
const ODDS = [[0.8, 0.1], [0.3, 0.06], [0.85, 0.45], [0.5, 0.25], [0.25, 0.25]];

export default function Beats({ awake }: { awake: boolean }) {
  const [file, save] = useState({ rows: FIRST, tempo: 108 });
  const [sound, setSound] = useState<Sound>();
  const [step, setStep] = useState(-1);
  const now = useRef(file);
  now.current = file;

  const set = (row: number, at: number, on: boolean) => save((was) => ({ ...was, rows: was.rows.map((r, i) => (i === row ? r.slice(0, at) + (on ? "x" : "-") + r.slice(at + 1) : r)) }));
  const shuffle = () => save((was) => ({ ...was, rows: ODDS.map(([beat, off]) => Array.from({ length: STEPS }, (_, i) => (Math.random() < (i % 4 ? off! : beat!) ? "x" : "-")).join("")) }));
  const stop = () => (setSound(undefined), setStep(-1));

  // While it plays, each step is handed to the speakers a little ahead of its time.
  useEffect(() => {
    if (!sound) return;
    const { audio, hit } = sound;
    const lights = new Set<ReturnType<typeof setTimeout>>();
    let next = audio.currentTime + 0.06;
    let at = 0;
    const ahead = () => {
      while (next < audio.currentTime + 0.12) {
        const [here, step] = [next, at];
        now.current.rows.forEach((row, i) => row[step] === "x" && hit(i, step, here));
        const light = setTimeout(() => (lights.delete(light), setStep(step)), Math.max(0, (here - audio.currentTime) * 1000));
        lights.add(light);
        next += 60 / now.current.tempo / 4;
        at = (at + 1) % STEPS;
      }
    };
    const clock = setInterval(ahead, 25);
    return () => {
      clearInterval(clock);
      lights.forEach(clearTimeout);
      void audio.close();
    };
  }, [sound]);
  useEffect(() => void (awake || stop()), [awake]);

  // A press turns a square on or off, and a drag does the same to those it goes over.
  const paint = useRef<boolean>(undefined);
  const under = (e: PointerEvent) => {
    const pad = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-pad]");
    return pad ? pad.dataset.pad!.split(" ").map(Number) : undefined;
  };
  const press = (e: PointerEvent) => {
    const pad = under(e);
    if (!pad || e.button) return;
    const [row, at] = pad as [number, number];
    paint.current = file.rows[row]![at] !== "x";
    set(row, at, paint.current);
  };
  const drag = (e: PointerEvent) => {
    if (paint.current === undefined || !e.buttons) return;
    const pad = under(e);
    if (pad) set(pad[0]!, pad[1]!, paint.current);
  };
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const from = (e.target as HTMLElement).dataset.pad?.split(" ").map(Number);
    const way = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
    if (!from || !way) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLElement>(`[data-pad="${from[0]! + way[0]!} ${from[1]! + way[1]!}"]`)?.focus();
  };

  return (
    <div className="beats">
      <header>
        <h3>Friday night</h3>
        <IconButton icon={ShuffleIcon} label="Shuffle" onClick={shuffle} />
        <IconButton icon={Delete02Icon} label="Clear" onClick={() => save((was) => ({ ...was, rows: ROWS.map(() => "-".repeat(STEPS)) }))} />
      </header>
      <div className="beats-grid" onPointerDown={press} onPointerMove={drag} onPointerUp={() => (paint.current = undefined)} onKeyDown={keys}>
        {ROWS.map((name, row) => (
          <div key={name} role="group" aria-label={name}>
            <span>{name}</span>
            {[...file.rows[row]!].map((x, at) => (
              <button
                key={at}
                type="button"
                data-pad={`${row} ${at}`}
                data-now={at === step || undefined}
                aria-pressed={x === "x"}
                aria-label={`${name}, step ${at + 1}`}
                tabIndex={row || at ? -1 : 0}
                onClick={(e) => e.detail === 0 && set(row, at, x !== "x")}
              />
            ))}
          </div>
        ))}
      </div>
      <footer>
        <button type="button" className="beats-play" aria-label={sound ? "Pause" : "Play"} onClick={() => (sound ? stop() : setSound(makeSound()))}>
          <IconSwap name={sound ? PauseIcon : PlayIcon} size={20} />
        </button>
        <Wave of={sound?.out} />
        <div className="beats-tempo">
          <Scrubber label="Tempo" value={file.tempo} min={70} max={160} onChange={(tempo) => save((was) => ({ ...was, tempo }))} />
        </div>
      </footer>
    </div>
  );
}

