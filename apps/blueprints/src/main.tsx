// Blueprints' page: for reading, and for going through what agents changed, one change at a time. The list of
// blueprints (philosophies and specs), and what waits for you first: proposals to decide, and edits to look at. One
// blueprint as a page of text, under its constraints (blueprint-screen.tsx); every change as a plain file diff, and a
// revision as only what changed since you last looked at it. History and version diffs live in history-screen.tsx;
// screen state and live refreshes live in state.ts. Everything is read from and written to the file's LiveWorker
// (backend/src/index.ts); nothing is kept here. Drawn with alto-ui, as nomOS and the Board are.
//
// Routes (the page's own paths, so a shell can open one: alto:navigate):
//   /                    what waits for you, the blueprints, the reviews, what went back to its author, the removed
//   /b/<id>              a blueprint, read whole; ?p=<n> puts that change in front, as its diff (blueprint-screen.tsx)
//   /b/<id>/history      its versions (who made each, why, when), what wasn't taken, and removing or restoring it (history-screen.tsx)
//   /b/<id>/v/<n>        version n, as its diff from the one before (history-screen.tsx)
//   /r                   hunch reviews: trust per principle, the philosophy edits waiting, the reviews
//   /r/<n>               one review: its hunches, your agree or disagree on each, and the hunches it missed
import "./styles.css";
import { alto } from "@alto-os/sdk";
import { cloudTransport } from "@alto-os/sdk/statewire";
import { AppName } from "alto-ui/app-name";
import { errorText } from "alto-ui/error-text";
import { Offline } from "alto-ui/live";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire } from "statewire";
import { BlueprintScreen } from "./blueprint-screen";
import { HistoryScreen, VersionScreen } from "./history-screen";
import { Header, liveWorker, onNavigate, Page, plural, Quiet, reportSelection, Row, Screen, Section, setMarkSpace, setWorker, Status, Tag, Time } from "./page";
import { ReviewScreen } from "./review-detail";
import { ReviewRow, ReviewsScreen } from "./review-list";
import { load, routeOf, type Listed, type Shown, type Summary } from "./routes";
import { bindScreen, flushMissed, initKept, refresh, setReread, setShown, withKept } from "./state";

/** A change's tag in a list: what kind of decision it asks for (an edit, the common case, has none). */
function tagOf(p: Summary): string | undefined {
  if (p.kind === "constraint") return p.target === undefined ? "new constraint" : p.removal ? "constraint removal" : "constraint change";
  if (p.removal) return "removal";
  if (p.base === 0 && p.status === "pending") return "new";
  return undefined;
}

// The list.

function ListScreen({ s }: { s: Extract<Shown, { name: "list" }> }) {
  const { blueprints, waiting, back, removed, reviews } = s;
  const unjudged = reviews.filter((r) => r.waiting);
  const titles = new Map(blueprints.map((b) => [b.id, b.title]));
  const change = (p: Summary, meta: string) => {
    const tag = tagOf(p);
    return (
      <Row
        key={p.id}
        to={`/b/${p.blueprint}?p=${p.id}`}
        title={
          <>
            {titles.get(p.blueprint) ?? p.title}
            {tag && <Tag>{tag}</Tag>}
          </>
        }
        line={p.reason}
        meta={
          <>
            {`${p.by} · `}
            <Time at={p.updated} />
            {meta}
          </>
        }
      />
    );
  };
  const group = (title: string, list: Listed[]) =>
    list.length > 0 && (
      <Section title={title}>
        {list.map((b) => (
          <Row
            key={b.id}
            to={`/b/${b.id}`}
            title={
              <>
                {b.title}
                {b.waiting > 0 && <Tag>{plural(b.waiting, "change")}</Tag>}
              </>
            }
            line={b.summary || undefined}
            meta={
              <>
                {`Version ${b.version} · `}
                <Time at={b.updated} />
              </>
            }
          />
        ))}
      </Section>
    );
  return (
    <Screen header={<Header title={<AppName />} />}>
      {waiting.length > 0 && <Section title="Waiting for you">{waiting.map((p) => change(p, `${p.edit ? ` · version ${p.version}` : ""}${p.revision > 1 ? " · revised" : ""}`))}</Section>}
      {group("Philosophy", blueprints.filter((b) => b.kind === "philosophy"))}
      {group("Specs", blueprints.filter((b) => b.kind === "spec"))}
      {!blueprints.length && !removed.length && <Quiet>No blueprints yet. Agents write specs and propose philosophies here.</Quiet>}
      {reviews.length > 0 && (
        <Section title="Reviews">
          {unjudged.slice(0, 5).map((r) => (
            <ReviewRow key={r.id} r={r} />
          ))}
          <Row to="/r" line={unjudged.length > 5 ? `All ${reviews.length} reviews, and how often you agree` : "All reviews, and how often you agree"} />
        </Section>
      )}
      {back.length > 0 && (
        <Section title="Sent back with your comment" quiet>
          {back.map((p) => change(p, ` · waits for ${p.by}`))}
        </Section>
      )}
      {removed.length > 0 && (
        <Section title="Removed" quiet>
          {removed.map((b) => (
            <Row
              key={b.id}
              to={`/b/${b.id}/history`}
              title={b.title}
              meta={
                <>
                  {`Removed in version ${b.version} · `}
                  <Time at={b.updated} />
                </>
              }
            />
          ))}
        </Section>
      )}
    </Screen>
  );
}

// Start.

/** The file's state: `head` moves with every change in it (mcp.ts). */
type Live = { head: number };

function App() {
  const [s, set] = useState<Shown>();
  bindScreen(s, set);
  const seq = useRef(0);
  useEffect(() => {
    async function show() {
      const n = ++seq.current;
      const route = routeOf(location);
      let next: Shown;
      try {
        next = withKept(await load(route));
      } catch (e) {
        next = { name: "problem", text: errorText(e), ...(route.name !== "list" && { back: "/" }) };
      }
      if (n !== seq.current) return;
      setShown(next);
      flushMissed();
    }
    onNavigate(() => void show());
    setReread(() => void show());
    void show();
    const pop = () => void show();
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  // Live: each change in the file moves its head, and the page reads in what changed.
  const [transport] = useState(() => cloudTransport<Live>(liveWorker()));
  const { state, connection } = useStatewire<Live | undefined>({ transport });
  const head = state?.head;
  const heard = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (head === undefined) return;
    const was = heard.current;
    heard.current = head;
    // The first head too: a change between the first read and the stream's start shows without waiting for another.
    if (head !== was) void refresh();
  }, [head]);
  if (!s) return null;
  // Writes go over REST, so a dropped stream only means what's shown may be behind.
  return <Status value={<Offline connection={connection} className="border-b px-gutter py-1.5" />}>{screenOf(s)}</Status>;
}

function screenOf(s: Shown) {
  switch (s.name) {
    case "list":
      return <ListScreen s={s} />;
    case "blueprint":
      return <BlueprintScreen key={s.page.id} s={s} />;
    case "history":
      return <HistoryScreen s={s} />;
    case "version":
      return <VersionScreen s={s} />;
    case "reviews":
      return <ReviewsScreen data={s} />;
    case "review":
      return <ReviewScreen key={s.shown.review.id} data={s} />;
    case "problem":
      return <Problem text={s.text} back={s.back} />;
  }
}

const Problem = ({ text, back }: { text: string; back?: string }) => (
  <Screen header={<Header title={<AppName />} back={back} />}>
    <Quiet>{text}</Quiet>
  </Screen>
);

async function start() {
  const reactRoot = createRoot(document.getElementById("root")!);
  const root = { render: (node: ReactNode) => reactRoot.render(<Page>{node}</Page>) };
  reportSelection();
  try {
    setMarkSpace(await alto.markSpace());
  } catch {
    setMarkSpace(0);
  }
  let id: string | undefined;
  try {
    id = (await alto.liveFile())?.actor;
    if (!id) id = (await alto.files.open({ kind: "Blueprints" }))?.ids[0];
  } catch (e) {
    return root.render(<Problem text={`Open Blueprints from Alto. (${errorText(e)})`} />);
  }
  if (!id) return root.render(<Problem text="Open a Blueprints file from Alto's Home." />);
  initKept(id);
  try {
    setWorker(await alto.liveWorkers.open(id));
  } catch (e) {
    return root.render(<Problem text={errorText(e)} />);
  }
  root.render(<App />);
}

void start();
