// Asking for an app, a card for each: a sentence is typed and sent, and the app it became is there to use. Then a change is asked for.
import { ArrowUp02Icon, ChefHatIcon, FerrisWheelIcon, Rocket01Icon, SunCloud02Icon, Timer02Icon } from "@hugeicons/core-free-icons";
import { Carousel } from "alto-ui/kit/carousel";
import { IconButton } from "alto-ui/kit/icon-button";
import { Icon, type AnyIcon } from "alto-ui/kit/icons";
import { Layers } from "alto-ui/kit/layers";
import { Segments } from "alto-ui/kit/selection";
import { useEffect, useRef, useState, type ComponentType, type CSSProperties } from "react";
import { Dishes, Egg, Pancakes, Quiz, Weekend } from "./parts/little-apps";
import { ReplyChip } from "./parts/reply-chip";
import { calm, useInView } from "./parts/playing";
import "./widget.css";
import "./app-carousel.css";

const COLORS = { blue: "#2f6fed", pink: "#d6417e", green: "#17875a", orange: "#cf5a1c", purple: "#7a4fd0" };
type Color = keyof typeof COLORS;
type Ask = { label: string; icon: AnyIcon; color: Color; ask: string; App: ComponentType };
const ASKS: Ask[] = [
  { label: "Pancakes", icon: ChefHatIcon, color: "orange", ask: "Make an app for Grandma’s pancakes that works out how much I need for everyone who comes.", App: Pancakes },
  { label: "Weekend", icon: SunCloud02Icon, color: "blue", ask: "Make an app for our weekend. Show what each day costs, and let me drop things we can’t afford.", App: Weekend },
  { label: "Dishes", icon: FerrisWheelIcon, color: "green", ask: "Who does the dishes tonight? Make a wheel with Ana, Bo, Mei and me on it.", App: Dishes },
  { label: "Quiz", icon: Rocket01Icon, color: "purple", ask: "Make a quiz about space for Mia’s birthday, with three questions.", App: Quiz },
  { label: "Egg timer", icon: Timer02Icon, color: "pink", ask: "Make me an egg timer. I like them soft, my sister likes them hard.", App: Egg },
];

export default function AppCarousel() {
  const root = useRef<HTMLElement>(null);
  const seen = useInView(root);
  const [at, setAt] = useState(0);
  return (
    <section ref={root} className="widget app-carousel" aria-label="Ask for an app, and it’s there">
      <div className="app-carousel-row">
        <Carousel large label="Apps that were asked for" at={at} onAt={setAt}>
          {ASKS.map((ask, i) => (
            <Card key={ask.label} {...ask} on={seen && at === i} />
          ))}
        </Carousel>
      </div>
      <div className="app-carousel-names">
        <Segments label="What to ask for" value={String(at)} options={ASKS.map(({ label, icon, color }, i) => ({ value: String(i), label, media: <span style={{ color: COLORS[color] }}><Icon name={icon} size={16} /></span> }))} onChange={(to) => setAt(+to)} />
      </div>
    </section>
  );
}

/** `asks`: the words come. `makes`: they were sent. */
type Step = "asks" | "makes" | "made";

/** `on`: it is the card in front, so it goes on. */
function Card({ ask: first, color: own, App, on }: Ask & { on: boolean }) {
  const [color, setColor] = useState(own);
  /** What is in the box: the app, or a change to it. */
  const [ask, setAsk] = useState(first);
  const [step, setStep] = useState<Step>("asks");
  const [builds, setBuilds] = useState(0);
  const next = useRef<Color>(undefined);
  const words = ask.split(" ");

  useEffect(() => {
    if (!on || step === "made") return;
    const wait = calm() ? 0 : step === "asks" ? words.length * 70 + 700 : next.current ? 700 : 1500;
    const then = setTimeout(() => {
      if (step === "asks") return setStep("makes");
      if (next.current) setColor(next.current);
      else setBuilds((n) => n + 1);
      next.current = undefined;
      setStep("made");
    }, wait);
    return () => clearTimeout(then);
  }, [on, step, ask]);

  const again = () => {
    next.current = undefined;
    setColor(own);
    setAsk(first);
    setStep("asks");
  };
  const change = (to: Color) => {
    next.current = to;
    setAsk(`Make it ${to}.`);
    setStep("asks");
  };
  const changing = !!next.current;
  return (
    <div className="app-carousel-card" style={{ "--color": COLORS[color] } as CSSProperties} data-on={on || step !== "asks" || undefined}>
      <Layers
        side="left"
        front={
          <div className="app-carousel-ask" data-step={step}>
            <p key={ask} aria-live="polite">
              {words.map((word, i) => (
                <span key={i} style={{ "--i": i } as CSSProperties}>{word} </span>
              ))}
            </p>
            <footer>
              {step === "made" && (Object.keys(COLORS) as Color[]).filter((c) => c !== color).slice(0, 3).map((c) => (
                <ReplyChip key={c} onClick={() => change(c)}>Make it {c}</ReplyChip>
              ))}
              <IconButton icon={ArrowUp02Icon} label="Make it again" className="send app-carousel-send" onClick={again} />
            </footer>
          </div>
        }
      >
        <div className="app-carousel-made" data-busy={(step === "makes" && changing) || undefined}>
          {step === "made" || changing ? (
            <div key={builds} className="app-carousel-app"><App /></div>
          ) : (
            <div className="app-carousel-wait" data-on={step === "makes" || undefined} aria-label="Being made">
              <i /><i /><i /><i /><i /><i />
            </div>
          )}
        </div>
      </Layers>
    </div>
  );
}
