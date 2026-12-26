// Registry: every piece of the kit, live, with the command that copies it into a project. The pieces and how they are
// shown are Kit's (apps/kit); what the command fetches is made from the same files (../registry.ts).
import "./styles.css";
import { Search01Icon } from "@hugeicons/core-free-icons";
import { AppName } from "alto-ui/app-name";
import { findByName } from "alto-ui/find";
import { TextField } from "alto-ui/kit";
import { CopyButton } from "alto-ui/kit/code";
import { ThemeToggle } from "alto-ui/kit/theme";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Grid } from "../../kit/src/components";
import { Mark } from "../../kit/src/mark";
import { COMPONENTS, DATA, MOTION } from "../../kit/src/pieces";
import { HOME } from "./home";

const ALL = [...COMPONENTS, ...MOTION, ...DATA];

function Command({ piece }: { piece: string }) {
  const [start, end] = [`npx shadcn@latest add ${HOME}`, `/${piece}.json`];
  return (
    <div className="command">
      <code>
        <span>{start}</span>
        {end}
      </code>
      <CopyButton text={start + end} label="Copy command" />
    </div>
  );
}

function App() {
  const [query, setQuery] = useState("");
  const found = query.trim() ? findByName(ALL, query, ([, name]) => name) : ALL;
  return (
    <>
      <main className="page is-kit">
        <h1 className="sr-only">Registry</h1>
        <p className="about lead">
          {ALL.length} components for any React project. Run a component's command in the project, and its code is yours, in <code>components/alto</code>.
        </p>
        {found.length ? <Grid pieces={found} foot={(piece) => <Command piece={piece} />} /> : <p className="registry-count">Nothing is called “{query.trim()}”.</p>}
      </main>
      <header className="bar">
        <div className="bar-side">
          <span className="pill kit-mark">
            <Mark />
            <span className="sr-only"><AppName /></span>
          </span>
          <div className="registry-find">
            <TextField label="Search components" placeholder="Search" icon={Search01Icon} clear value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        <div className="bar-side">
          <div className="pill">
            <ThemeToggle />
          </div>
        </div>
      </header>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
