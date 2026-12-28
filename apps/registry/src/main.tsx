// Registry: components to install with shadcn's command. Opened by itself it is Alto's own, and the way to the person's
// registries. A file is a team's registry (team.tsx): what they added, over Alto's.
import "./styles.css";
import { Add01Icon, PackageIcon } from "@hugeicons/core-free-icons";
import { alto, CloudError, type LiveWorker } from "@alto-os/sdk";
import { errorText } from "alto-ui/error-text";
import { Icon, Item, Line, Menu, Skeleton, SkeletonReveal, Toasts, type Toast } from "alto-ui/kit";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Ask } from "./ask";
import { assistantOf } from "./assistant";
import { Bar } from "./bar";
import { ALL, Kit, KitFull } from "./kit";
import { Team } from "./team";

const refused = (e: unknown) => (e instanceof CloudError && e.code === "no-shell" ? "Open Registry in Alto to make one." : errorText(e));

/** Alto's components, and the registries the person has. */
function Start() {
  const [query, setQuery] = useState("");
  const [files, setFiles] = useState<{ name: string; address: string }[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const list = () => alto.files.list().then((all) => setFiles(all.filter((f) => f.actor)), () => {});
  useEffect(() => void list(), []);
  // One at a time: a second press while a file is made would make two.
  const opening = useRef(false);
  const run = (work: () => Promise<unknown>) => {
    if (opening.current) return;
    opening.current = true;
    setToasts([]);
    void work()
      .catch((e: unknown) => setToasts([{ id: Date.now(), text: refused(e), problem: true }]))
      .finally(() => (opening.current = false));
  };
  const make = async () => {
    const { id } = await alto.liveWorkers.create("Registry");
    const made = (await alto.files.list()).find((f) => f.actor === id);
    if (!made) throw new Error("Your registry was made, but didn't open. Find it in your files.");
    await alto.files.open(made.address);
  };
  return (
    <>
      <main className="page is-kit">
        <h1 className="sr-only">Registry</h1>
        <p className="about lead">
          {ALL.length} components for any React project. Run a component's command in the project, and its code is yours, in <code>components/alto</code>. To add your own and share them, make a team registry.
        </p>
        <Kit query={query} />
      </main>
      <Ask assistant={assistantOf()} mode="read" />
      <Bar query={query} onQuery={setQuery}>
        {files.length ? (
          <Menu
            label="Team registries"
            align="end"
            onOpenChange={(open) => open && void list()}
            trigger={
              <button type="button" className="pill is-words is-add">
                <Icon name={PackageIcon} />
                <span>Team registries</span>
              </button>
            }
          >
            {files.map((f) => (
              <Item key={f.address} icon={PackageIcon} onSelect={() => run(() => alto.files.open(f.address))}>
                {f.name}
              </Item>
            ))}
            <Line />
            <Item icon={Add01Icon} onSelect={() => run(make)}>
              New team registry
            </Item>
          </Menu>
        ) : (
          <button type="button" className="pill is-words is-add" onClick={() => run(make)}>
            <Icon name={Add01Icon} />
            <span>New team registry</span>
          </button>
        )}
      </Bar>
      <KitFull />
      <Toasts connection={{ degraded: false, reconnect() {} }} toasts={toasts} onClose={() => setToasts([])} />
    </>
  );
}

/** The file Alto opened the app on; none by itself, outside Alto, and for one on this device, which has no host to keep it. */
async function find(): Promise<{ worker?: LiveWorker }> {
  const file = await alto.liveFile().catch((e: unknown) => {
    if (e instanceof CloudError && e.code === "no-shell") return undefined;
    throw e;
  });
  return file?.actor ? { worker: await alto.liveWorkers.open(file.actor) } : {};
}

function App() {
  const [at, setAt] = useState<{ worker?: LiveWorker }>();
  const [problem, setProblem] = useState<string>();
  const load = useCallback(() => {
    setProblem(undefined);
    find().then(setAt, (e: unknown) => setProblem(errorText(e)));
  }, []);
  useEffect(load, [load]);
  if (problem)
    return (
      <div className="alone" role="alert">
        <p>{problem}</p>
        <button type="button" className="outline-btn" onClick={load}>
          Try again
        </button>
      </div>
    );
  return (
    <SkeletonReveal loading={!at} skeleton={<div className="page"><div className="column"><Skeleton width="100%" height={240} radius={16} /></div></div>}>
      {at && (at.worker ? <Team worker={at.worker} /> : <Start />)}
    </SkeletonReveal>
  );
}

// Its widgets keep nothing. What build 42 kept under these names is taken out.
try {
  for (const name of ["brain-dump-widget", "stickies-widget", "favorite-apps"]) localStorage.removeItem(name);
} catch {
  // Storage is blocked, so there is nothing.
}

createRoot(document.getElementById("root")!).render(<App />);
