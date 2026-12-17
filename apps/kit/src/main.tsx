// Kit: the design system of appOS apps, to look at. A page for each part, and the kit's own pieces for everything.
import "./styles.css";
import { Layers01Icon } from "@hugeicons/core-free-icons";
import { Icon, Item, Menu, Toasts, type Toast, useNarrow } from "appos-ui/kit";
import { ThemeToggle } from "appos-ui/kit/theme";
import { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import skill from "../../../.claude/skills/appos-app/SKILL.md?raw";
import { Charts, Components, Motion } from "./components";
import { Doc } from "./doc";
import { Foundations } from "./foundations";
import { Icons } from "./icons";
import { go, PAGES, usePage, type Page } from "./route";
import { Rules } from "./rules";

const ABOUT: Record<Page, string> = {
  components: "The pieces every appOS app is made of. Try them, then copy the code.",
  motion: "Small motions that say something changed, came or is on its way. One at a time.",
  charts: "Charts come from Diagrammatic, which has about 70. These are the ones to reach for first, in the kit's colors.",
  foundations: "Colors, type, corners, shadows, space and motion. Each color is shown in light, then dark.",
  rules: "How the pieces are used, so apps look like one family.",
  icons: "Icons are Hugeicons, with the line they come with. Nobody draws their own or makes one bolder.",
  build: "The skill an agent follows. Ask for an app in the appOS repo and it reads this by itself.",
};
const LIST = Object.keys(PAGES) as Page[];

function Kit() {
  const page = usePage();
  const narrow = useNarrow();
  const top = useRef<HTMLElement>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const say = (text: string, problem?: boolean) => {
    const id = Date.now();
    setToasts([{ id, text, problem }]);
    setTimeout(() => setToasts((now) => now.filter((t) => t.id !== id)), problem ? 8000 : 3000);
  };
  useLayoutEffect(() => void top.current!.scrollTo(0, 0), [page]);
  return (
    <>
      <main ref={top} className="page">
        <div className="column">
          <header className="intro">
            <h1>{PAGES[page]}</h1>
            <p>{ABOUT[page]}</p>
          </header>
          {page === "components" && <Components />}
          {page === "motion" && <Motion />}
          {page === "charts" && <Charts />}
          {page === "foundations" && <Foundations />}
          {page === "rules" && <Rules />}
          {page === "icons" && <Icons say={say} />}
          {page === "build" && <Doc source={skill} name="SKILL.md" />}
        </div>
      </main>
      <header className="bar">
        <div className="bar-side">
          <div className="pill is-words">
            <Icon name={Layers01Icon} />
            <span>Kit</span>
          </div>
        </div>
        <nav className="bar-side" aria-label="Pages">
          {narrow ? (
            <Menu
              label="Pages"
              align="end"
              width={200}
              trigger={
                <button type="button" className="pill is-words">
                  {PAGES[page]}
                  <Icon name="chevron-down" />
                </button>
              }
            >
              {LIST.map((to) => (
                <Item key={to} checked={to === page} onSelect={() => go(to)}>
                  {PAGES[to]}
                </Item>
              ))}
            </Menu>
          ) : (
            <div className="pill">
              {LIST.map((to) => (
                <a key={to} href={`#${to}`} className="tb" aria-current={to === page ? "page" : undefined}>
                  {PAGES[to]}
                </a>
              ))}
            </div>
          )}
          <div className="pill">
            <ThemeToggle />
          </div>
        </nav>
      </header>
      <Toasts connection={{ degraded: false, reconnect() {} }} toasts={toasts} onClose={(id) => setToasts((now) => now.filter((t) => t.id !== id))} />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Kit />);
