// The three cards at Explore's top: what Chat can make, what Alto is, and the app of the day with a small look at it. A
// press on a card brings its next one. The kit's styles are kept inside .ex-today, as the page around it is drawn in
// another design system's, and named here one by one, as the shell takes none by itself.
import "alto-ui/kit/shared.css?scoped=ex-today";
import "alto-ui/kit.css?scoped=ex-today";
import "alto-ui/kit/motion.css?scoped=ex-today";
import "alto-ui/kit/controls.css?scoped=ex-today";
import "alto-ui/kit/scroll-fade.css?scoped=ex-today";
import "alto-ui/kit/glass.css?scoped=ex-today";
import "alto-ui/kit/critter.css?scoped=ex-today";
import { ArrowLeft01Icon, ArrowRight01Icon, ArrowUp02Icon, SquareLock02Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Critter } from "alto-ui/kit/critter";
import { Glass } from "alto-ui/kit/glass";
import { IconButton } from "alto-ui/kit/icon-button";
import { Icon } from "alto-ui/kit/icons";
import { Orb } from "alto-ui/kit/orb";
import { ScrollFade } from "alto-ui/kit/scroll-fade";
import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { newDid } from "../app-moves";
import type { App } from "./app-details";
import { AppIcon } from "./app-icon";
import type { LinkTo } from "./apps";
import picture from "./rainy-day.jpg";
import "./today.css";

type Apps = { apps: App[]; open: (app: App) => void; added: (app: App) => boolean; adding: (app: App) => boolean };

/** In English, as the video at the page's foot is. */
export function Today({ link, ...shows }: Apps & { link: LinkTo }) {
  return (
    <Row>
      <MakeYourOwn link={link} />
      <WhatIsAlto link={link} />
      <AppOfTheDay {...shows} />
    </Row>
  );
}

/** The cards side by side. Where they don't fit they slide across the whole window, the middle one up first with a look at the two beside it: a swipe, the button at an end that has more or a press on a card at the side brings it in. */
function Row({ children }: { children: ReactNode }) {
  const node = useRef<HTMLElement>(null);
  const moved = useRef(false);
  const [more, setMore] = useState({ before: false, after: false });
  const scroller = () => node.current!.querySelector<HTMLElement>(".today-row")!;
  /** How far it is scrolled with each card in the middle, or as near as it gets. */
  const stops = () => {
    const self = scroller();
    const { left, width } = self.getBoundingClientRect();
    return [...self.querySelectorAll(".today-card")].map((card) => {
      const is = card.getBoundingClientRect();
      return { card, at: Math.min(self.scrollWidth - self.clientWidth, Math.max(0, self.scrollLeft + is.left + is.width / 2 - left - width / 2)) };
    });
  };
  const measure = () => {
    const self = scroller();
    const [from, all] = [self.scrollLeft, self.scrollWidth - self.clientWidth];
    setMore((was) => {
      const is = { before: from > 4, after: all - from > 4 };
      return was.before === is.before && was.after === is.after ? was : is;
    });
  };
  useLayoutEffect(() => {
    const self = scroller();
    const page = node.current!.parentElement!.parentElement!;
    const fit = () => {
      const { style } = node.current!;
      style.setProperty("--room", `${page.clientWidth}px`);
      // The kit's fade is 24px. This one is up to four of it, for as much as is out of sight at a side.
      style.setProperty("--fade", `${Math.min(4, Math.max(1, page.clientWidth < 480 ? 1 : (self.scrollWidth - self.clientWidth) / 48))}`);
      if (!moved.current) self.scrollLeft = stops()[1]!.at;
      measure();
    };
    fit();
    const sizes = new ResizeObserver(fit);
    for (const one of [page, self.firstElementChild!]) sizes.observe(one);
    return () => sizes.disconnect();
  }, []);
  const go = (left: number) => {
    moved.current = true;
    scroller().scrollTo({ left, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };
  const step = (way: 1 | -1) => {
    const from = scroller().scrollLeft;
    const next = stops().filter(({ at }) => (at - from) * way > 4);
    const to = way > 0 ? next[0] : next.at(-1);
    if (to) go(to.at);
  };
  /** A card that is mostly out of sight comes in, and does nothing else. */
  const bring = (event: MouseEvent) => {
    const card = (event.target as Element).closest(".today-card");
    if (!card) return;
    const [is, row] = [card.getBoundingClientRect(), scroller().getBoundingClientRect()];
    if (Math.min(is.right, row.right) - Math.max(is.left, row.left) > is.width * 0.7) return;
    event.preventDefault();
    event.stopPropagation();
    go(stops().find((stop) => stop.card === card)!.at);
  };
  const touched = () => {
    moved.current = true;
  };
  return (
    <section ref={node} className="ex-today" aria-label="Today" lang="en" dir="ltr" onClickCapture={bring}>
      <ScrollFade x className="today-row" onScroll={measure} onWheel={touched} onPointerDown={touched} onFocus={touched}>
        {children}
      </ScrollFade>
      <Glass live className={more.before ? "today-step" : "today-step is-off"}>
        <IconButton icon={ArrowLeft01Icon} size={18} label="Previous" onClick={() => step(-1)} />
      </Glass>
      <Glass live className={more.after ? "today-step is-next" : "today-step is-next is-off"}>
        <IconButton icon={ArrowRight01Icon} size={18} label="Next" onClick={() => step(1)} />
      </Glass>
    </section>
  );
}

/** Which of `count` is up, and the one after it. */
function useTurns(count: number, first = 0) {
  const [turn, setTurn] = useState(first);
  return { turn, at: turn % count, next: () => setTurn(turn + 1) };
}

/** `next`: what a press on the card brings. `action`: the button at the foot's end, a `today-open`. */
function Card({ label, line, name, about, icon, next, onNext, action, children }: { label: string; line: string; name: string; about: string; icon?: ReactNode; next: string; onNext: () => void; action: ReactNode; children: ReactNode }) {
  return (
    <article className="today-card">
      <button type="button" className="today-press" aria-label={next} onClick={onNext} />
      <div className="today-art">{children}</div>
      <div className="today-words">
        <span>{label}</span>
        <h2 key={line}>{line}</h2>
      </div>
      <footer>
        {icon}
        <div>
          <strong>{name}</strong>
          <small>{about}</small>
        </div>
        <div className="today-glass">
          {/* What there is to see through the glass. */}
          <span aria-hidden>
            <Orb seed="aiellie" size={34} radius={17} speed={0.1} />
          </span>
          <Glass live>{action}</Glass>
        </div>
      </footer>
    </article>
  );
}

/** What was asked, a word at a time. */
const Words = ({ children }: { children: string }) =>
  children.split(" ").map((word, i) => (
    <span key={i} style={{ "--i": i } as CSSProperties}>{word} </span>
  ));

// --- App of the day

/** An app's icon, at a size. */
type Mark = (size: number) => ReactNode;

/** `color`: about the app's own. */
const PICKS = [
  { id: "canvas", line: "Think on a wall with no edges", about: "Boards for two or ten", color: "#7a4fd0", Look: CanvasLook },
  { id: "pages", line: "Write it down before it goes", about: "Written together", color: "#2f7fd6", Look: PagesLook },
  { id: "images", line: "Make a good picture better", about: "Make one, or fix yours", color: "#8a5cc4", Look: ImagesLook },
  { id: "sheets", line: "Let numbers add themselves up", about: "Tables you share live", color: "#2f9a52", Look: SheetsLook },
  { id: "design", line: "Try it before it’s built", about: "Screens you can press", color: "#d6355a", Look: DesignLook },
];

/** Another app each day, of those that are listed. */
function AppOfTheDay({ apps, open, added, adding }: Apps) {
  const picks = PICKS.flatMap((pick) => {
    const app = apps.find((a) => a.did === newDid(pick.id) && !a.soon);
    return app ? [{ ...pick, app }] : [];
  });
  const [today] = useState(() => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / 86_400_000));
  const { turn, at, next } = useTurns(picks.length || 1, today);
  if (!picks.length) return null;
  const { app, color, Look, line, about } = picks[at]!;
  const mark: Mark = (size) => <AppIcon did={app.did} name={app.name} {...(app.icon && { icon: app.icon })} size={size} />;
  const does = added(app) ? "Open" : "Get";
  return (
    <Card
      label="App of the day"
      line={line}
      name={app.name}
      about={about}
      icon={mark(32)}
      next="Another app"
      onNext={next}
      action={
        <button type="button" className="today-open" aria-label={`${does} ${app.name}`} disabled={adding(app)} onClick={() => open(app)}>
          {does}
        </button>
      }
    >
      <div key={turn} style={{ "--color": color } as CSSProperties}>
        <Look mark={mark} />
      </div>
    </Card>
  );
}

/**
 * A small look at an app: its window with a file in it, and over its corner what was asked of it, by its `ask` and the app's
 * name after it, if it is asked in the app. Send makes it again. `front`: something else there, for an app that isn't asked.
 */
function Window({ mark, file, name, ask = "", front, children }: { mark: Mark; file: string; name?: string; ask?: string; front?: ReactNode; children: ReactNode }) {
  const [again, setAgain] = useState(0);
  return (
    <>
      <div className="today-ground">
        <div className="today-app">
          <header>
            {mark(14)}
            <span>{file}</span>
            <i>Share</i>
          </header>
          <div key={again}>{children}</div>
        </div>
      </div>
      <div className="today-front">
        {front ?? (
          <>
            <p key={again}>
              <Words>{ask}</Words>
              {name && (
                <b style={{ "--i": ask.split(" ").length } as CSSProperties}>
                  {mark(13)}
                  {name}
                </b>
              )}
            </p>
            <button type="button" aria-label="Make it again" onClick={() => setAgain(again + 1)}>
              <Icon name={ArrowUp02Icon} size={13} />
            </button>
          </>
        )}
      </div>
    </>
  );
}

function CanvasLook({ mark }: { mark: Mark }) {
  return (
    <Window mark={mark} file="Saturday walk" name="Canvas" ask="Plan our walk to the lake on">
      <div className="today-board">
        <span>Station 10:00</span>
        <span>Lake 11:00</span>
        <span>Picnic 12:30</span>
        <svg viewBox="0 0 220 110" aria-hidden>
          <path d="M66 34C82 24 94 22 111 25m-6-5 6 5-7 4" />
          <path d="M120 54C108 72 96 80 80 84m6-6-6 6 8 2" />
        </svg>
      </div>
    </Window>
  );
}

const PLAN = ["Book the ferry", "Walk the dog", "Pack snacks"];

function PagesLook({ mark }: { mark: Mark }) {
  const [done, setDone] = useState([true, false, false]);
  return (
    <Window mark={mark} file="Weekend away" name="Pages" ask="Write our weekend plan in">
      <div className="today-page">
        <strong>Weekend away</strong>
        {PLAN.map((todo, i) => (
          <button key={todo} type="button" role="checkbox" aria-checked={done[i]} onClick={() => setDone(done.with(i, !done[i]))}>
            <i>{done[i] && <Icon name={Tick02Icon} size={9} />}</i>
            {todo}
          </button>
        ))}
      </div>
    </Window>
  );
}

/** The picture is one of the Images app's own templates. */
function ImagesLook({ mark }: { mark: Mark }) {
  return (
    <Window mark={mark} file="Rainy day" name="Images" ask="Paint a girl and her dog with">
      <img className="today-picture" src={picture} alt="" draggable={false} />
    </Window>
  );
}

const COSTS = [
  { item: "Train", cost: 24 },
  { item: "Picnic", cost: 18 },
];
const dollars = (n: number) => `$${n.toFixed(2)}`;

function SheetsLook({ mark }: { mark: Mark }) {
  const [people, setPeople] = useState(3);
  const total = COSTS.reduce((sum, { cost }) => sum + cost, 0);
  return (
    <Window
      mark={mark}
      file="Trip costs"
      front={
        <label className="today-try">
          <span>Split between</span>
          <output>{people}</output>
          <input type="range" min={1} max={6} value={people} style={{ "--at": (people - 1) / 5 } as CSSProperties} onChange={(e) => setPeople(e.target.valueAsNumber)} />
        </label>
      }
    >
      <table className="today-sheet">
        <thead>
          <tr>
            <th />
            <th>A</th>
            <th>B</th>
            <th>C</th>
          </tr>
        </thead>
        <tbody>
          {[["Item", "Cost", "Each"], ...COSTS.map(({ item, cost }) => [item, dollars(cost), dollars(cost / people)]), ["Total", dollars(total), dollars(total / people)]].map((cells, row) => (
            <tr key={row}>
              <th>{row + 1}</th>
              {cells.map((cell, i) => (
                <td key={i}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Window>
  );
}

function DesignLook({ mark }: { mark: Mark }) {
  return (
    <Window mark={mark} file="Bakery" name="Design" ask="Draw an app for my bakery in">
      <div className="today-boards">
        <div>
          <strong>Warm bread, daily</strong>
          <i />
          <b>Order</b>
        </div>
        <div>
          <strong>Your order</strong>
          <i />
          <i />
          <i />
        </div>
      </div>
    </Window>
  );
}

// --- What is Alto?

/** Each is as the docs' page it opens has it. `art`: the seed of its cover's colors. */
const ABOUT = [
  { line: "A desktop in your browser", about: "Nothing to install", page: "what-is-alto", art: "first light", Shown: Desktop },
  { line: "Apps you can send like files", about: "They open and run", page: "send-an-app", art: "Apps you can send like files", Shown: Sent },
  { line: "Work on one file together", about: "You pick who gets in", page: "sharing", art: "aurora", Shown: Shared },
  { line: "Ask for help where you work", about: "With your own AI key", page: "ask-alto", art: "tide", Shown: Asked },
  { line: "What you make is your file", about: "Private until shared", page: "web-apps-as-files", art: "Images is a new picture app", Shown: Kept },
];

/** For someone who has never heard of it. Read opens the page of the docs that says more. */
function WhatIsAlto({ link }: { link: LinkTo }) {
  const { turn, at, next } = useTurns(ABOUT.length);
  const { line, about, page, art, Shown } = ABOUT[at]!;
  const mark = (app: string, size: number) => <AppIcon did={newDid(app)} name={app} icon={iconOf(app, link)} size={size} />;
  return (
    <Card label="What is Alto?" line={line} name="Docs" about={about} icon={mark("docs", 32)} next="Another thing it does" onNext={next} action={<a className="today-open" aria-label={`Read “${line}”`} {...link(`/docs/${page}`)}>Read</a>}>
      <div key={turn} className="today-cover" aria-hidden>
        <Orb seed={art} width={400} height={222} radius={0} speed={0.5} />
        <div>
          <Shown mark={mark} />
        </div>
      </div>
    </Card>
  );
}

/** The icon Alto serves for one of its apps: the Explore app is on another address. */
const iconOf = (app: string, link: LinkTo) => new URL(`/apps/${app}/icon.svg`, new URL(link("/explore").href, location.href)).href;

type Marks = { mark: (app: string, size: number) => ReactNode };

function Desktop({ mark }: Marks) {
  return (
    <div className="today-window">
      <i />
      <p>
        {mark("canvas", 30)}
        {mark("pages", 30)}
        {mark("images", 30)}
        {mark("sheets", 30)}
      </p>
    </div>
  );
}
function Sent({ mark }: Marks) {
  return (
    <>
      <p className="today-chip">{mark("canvas", 26)}Canvas.wbn</p>
      <Critter name="orb" size={56} />
    </>
  );
}
function Shared({ mark }: Marks) {
  return (
    <>
      <Critter name="duo" size={52} />
      <p className="today-chip">{mark("pages", 26)}Weekend trip</p>
      <Critter name="dash" size={52} />
    </>
  );
}
function Asked() {
  return (
    <>
      <Critter name="pip" size={56} />
      <p className="today-chip">I’ll add up the costs</p>
    </>
  );
}
function Kept({ mark }: Marks) {
  return (
    <p className="today-chip">
      {mark("sheets", 26)}
      Budget
      <Icon name={SquareLock02Icon} size={16} />
    </p>
  );
}

// --- Make your own

const MADE = [
  { line: "Ask for a trip budget", ask: "Six of us are going to Lisbon. Split the flat, the food and a day of surfing", file: "Lisbon trip", Made: Budget },
  { line: "Ask for a lunch poll", ask: "We can never agree on lunch. Make a poll with ramen, tacos and pizza", file: "Friday lunch", Made: Poll },
  { line: "Ask for a habit tracker", ask: "I want to read, stretch and walk every day. Make a tracker I can tick", file: "This week", Made: Habits },
];

/** What somebody asks Chat for, and the small app it became. The apps are written ahead, nothing is asked of a model. */
function MakeYourOwn({ link }: { link: LinkTo }) {
  const { turn, at, next } = useTurns(MADE.length);
  const { line, ask, file, Made } = MADE[at]!;
  const mark: Mark = (size) => <AppIcon did={newDid("chat")} name="Chat" icon={iconOf("chat", link)} size={size} />;
  return (
    <Card
      label="Make your own"
      line={line}
      name="Chat"
      about="Say it, and it’s made"
      icon={mark(32)}
      next="Another thing to make"
      onNext={next}
      action={<a className="today-open" aria-label="Open Chat" {...link("/chat")}>Open</a>}
    >
      <div key={turn} className="today-made">
        <Window mark={mark} file={file} ask={ask}>
          <div className="today-result">
            <Made />
          </div>
        </Window>
      </div>
    </Card>
  );
}

/** What six share, in dollars. */
const TRIP = [
  { name: "Flat", cost: 960 },
  { name: "Food", cost: 540 },
  { name: "Surfing", cost: 300 },
];

/** A ring of what it goes on, and what each pays. A press on one of them drops it, or has it back. */
function Budget() {
  const [off, setOff] = useState<string[]>([]);
  const kept = TRIP.filter(({ name }) => !off.includes(name));
  const total = kept.reduce((sum, { cost }) => sum + cost, 0);
  let from = 0;
  return (
    <>
      <svg className="today-ring" viewBox="0 0 64 64" aria-hidden>
        <circle cx="32" cy="32" r="26" />
        {TRIP.map(({ name, cost }, i) => {
          const share = off.includes(name) ? 0 : (cost / total) * 100;
          const at = from;
          from += share;
          return <circle key={name} cx="32" cy="32" r="26" pathLength={100} strokeDasharray={`${Math.max(0, share - 2)} 100`} strokeDashoffset={-at} style={{ "--much": `${[100, 34, 17][i]}%`, opacity: share ? 1 : 0 } as CSSProperties} />;
        })}
      </svg>
      <div className="today-side">
        <strong aria-live="polite">${total / 6} each</strong>
        <small>${total.toLocaleString("en")} for six</small>
        <div>
          {TRIP.map(({ name }) => (
            <button key={name} type="button" aria-pressed={!off.includes(name)} onClick={() => setOff(off.includes(name) ? off.filter((o) => o !== name) : [...off, name])}>{name}</button>
          ))}
        </div>
      </div>
    </>
  );
}

/** The votes there are before theirs. */
const PLACES = [
  { name: "Ramen", votes: 4 },
  { name: "Tacos", votes: 3 },
  { name: "Pizza", votes: 2 },
];

function Poll() {
  const [mine, setMine] = useState<string>();
  const all = PLACES.reduce((sum, { votes }) => sum + votes, mine ? 1 : 0);
  return (
    <div className="today-poll">
      {PLACES.map(({ name, votes }) => {
        const has = votes + (mine === name ? 1 : 0);
        return (
          <button key={name} type="button" aria-pressed={mine === name} aria-label={`${name}, ${has} votes`} style={{ "--share": has / all } as CSSProperties} onClick={() => setMine(mine === name ? undefined : name)}>
            <span>{name}</span>
            {mine === name && <Icon name={Tick02Icon} size={12} />}
            <b>{has}</b>
          </button>
        );
      })}
    </div>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HABITS = ["Read", "Stretch", "Walk"];

function Habits() {
  /** What was done, by the habit's and the day's places. */
  const [done, setDone] = useState(["0 0", "0 1", "0 2", "1 0", "1 2", "2 1", "2 2"]);
  return (
    <div className="today-habits">
      {HABITS.map((habit, i) => (
        <div key={habit}>
          <span>{habit}</span>
          {DAYS.map((day, j) => {
            const one = `${i} ${j}`;
            const is = done.includes(one);
            return (
              <button key={day} type="button" role="checkbox" aria-checked={is} aria-label={`${habit}, ${day}`} onClick={() => setDone(is ? done.filter((d) => d !== one) : [...done, one])}>
                {is && <Icon name={Tick02Icon} size={10} />}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
