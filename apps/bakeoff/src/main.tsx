// Bakeoff's page: a prompt and an agent to run it, the runs, and each run's page, where you read what the agent built.
// The state and commands are the file's Statewire host's (backend/src/host.ts), over cloudTransport: the runs are its
// state, and a run's output, files and commits are its keyed document, which open(id) asks for. A runner on a machine
// of the owner's (runner/runner.ts) takes each queued run. Drawn with appos-ui; code in color with appos-ui/highlight.
//
// The app's name is manifest.json's (NAME below): the page says nothing else. Its id, bakeoff, stays.
import "./styles.css";
import { appos, CloudError, type LiveWorker } from "appos-client";
import { cloudTransport } from "appos-statewire/client";
import { Button, SEGMENT, SEGMENT_ON, SEGMENTS, Textarea, cn } from "appos-ui";
import { highlight } from "appos-ui/highlight";
import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire } from "statewire";
import manifest from "../manifest.json";
import { DETAIL_PROTOCOL, type Commands, type State } from "../backend/src/host";
import { AGENTS, type Agent, type Detail, type Entry, type File, type Run } from "../backend/src/store";

const NAME = manifest.name;
document.title = NAME;

const errorText = (e: unknown) => (e instanceof CloudError || e instanceof Error ? e.message : String(e));
type Client = ReturnType<typeof useStatewire<State | undefined, Commands>>;

// --- Where the page is: #/ the runs, #/runs/<id> one run (#/runs/<id>/output its output).

type Place = { run?: number; output?: boolean };
const placeOf = (hash: string): Place => {
  const m = /^#\/runs\/(\d+)(\/output)?$/.exec(hash);
  return m ? { run: Number(m[1]), output: !!m[2] } : {};
};
const go = (place: Place) => {
  location.hash = place.run === undefined ? "#/" : `#/runs/${place.run}${place.output ? "/output" : ""}`;
};
function usePlace(): Place {
  const hash = useSyncExternalStore(
    (listen) => (addEventListener("hashchange", listen), () => removeEventListener("hashchange", listen)),
    () => location.hash,
  );
  return placeOf(hash);
}

// --- Words for times and sizes.

const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;
function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(at).toLocaleDateString("en", { month: "short", day: "numeric" });
}
function took(from: number, to: number): string {
  const s = Math.round((to - from) / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

const STATUS: Record<Run["status"], { label: string; dot: string }> = {
  queued: { label: "Queued", dot: "bg-muted-foreground/50" },
  running: { label: "Running", dot: "bg-brand" },
  done: { label: "Done", dot: "bg-emerald-500" },
  failed: { label: "Failed", dot: "bg-destructive" },
};
function Status({ run }: { run: Run }) {
  const s = STATUS[run.status];
  return (
    <span className="inline-flex items-center gap-1.5 text-meta text-muted-foreground">
      <span aria-hidden className={cn("size-2 rounded-full", s.dot)} />
      {s.label}
    </span>
  );
}

// --- The runs.

function NewRun({ client, initial = "" }: { client: Client; initial?: string }) {
  const [prompt, setPrompt] = useState(initial);
  const [agent, setAgent] = useState<Agent>("claude-code");
  const [problem, setProblem] = useState<string>();
  function start(e: FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    client.commands.start(prompt, agent).then(
      ({ id }) => go({ run: id }),
      (err: unknown) => setProblem(errorText(err)),
    );
  }
  return (
    <form aria-label="New run" className="flex flex-col gap-2 py-4" onSubmit={start}>
      <Textarea
        aria-label="Prompt"
        placeholder="Build me a tic-tac-toe game where I can play against AI"
        value={prompt}
        rows={3}
        className="min-h-20 resize-y"
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) start(e);
        }}
      />
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-meta text-muted-foreground">
          Agent
          <select aria-label="Agent" value={agent} onChange={(e) => setAgent(e.target.value as Agent)} className="h-control rounded-control border bg-background px-2 text-sm text-foreground">
            {Object.entries(AGENTS).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <span className="flex-1" />
        {problem && <span className="text-meta text-destructive">{problem}</span>}
        <Button type="submit" disabled={!prompt.trim()}>
          Run
        </Button>
      </div>
    </form>
  );
}

function Runs({ client, runs }: { client: Client; runs: Run[] }) {
  return (
    <>
      <NewRun client={client} />
      <ul aria-label="Runs" className="border-t">
        {runs.map((run) => (
          <li key={run.id} className="border-b">
            <a href={`#/runs/${run.id}`} className="flex flex-col gap-1 py-3 outline-none hover:bg-foreground/[0.02] focus-visible:bg-foreground/[0.04]">
              <span className="line-clamp-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{run.prompt}</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted-foreground">
                <Status run={run} />
                <span>{AGENTS[run.agent]}</span>
                {run.status === "done" || run.status === "failed" ? <span>{`${plural(run.files, "file")}, ${plural(run.lines, "line")}`}</span> : null}
                <span>{ago(run.created)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
      {!runs.length && <p className="py-6 text-center text-muted-foreground">No runs yet. Write a prompt and an agent builds it in an empty repository.</p>}
    </>
  );
}

// --- A run.

/** The run's document, once the page asked for it: its output, files and commits, as the runner reports them. */
function useDetail(client: Client, id: number): Detail | undefined {
  const { documents, connection } = client;
  const live = connection.status === "connected";
  useEffect(() => {
    if (live) void client.commands.open(id).catch(() => {});
  }, [client.commands, id, live]);
  return useSyncExternalStore(
    (listen) => documents?.subscribe(listen) ?? (() => {}),
    () => documents?.get(DETAIL_PROTOCOL, [String(id)]) as Detail | undefined,
  );
}

function RunPage({ client, run, output }: { client: Client; run: Run; output: boolean }) {
  const detail = useDetail(client, run.id);
  const [again, setAgain] = useState(false);
  const end = run.finished ?? (run.status === "running" ? Date.now() : undefined);
  return (
    <>
      <div className="flex flex-col gap-2 py-4">
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{run.prompt}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted-foreground">
          <Status run={run} />
          <span>{AGENTS[run.agent]}</span>
          {run.runner && <span>{`on ${run.runner}`}</span>}
          {run.started && end && <span>{took(run.started, end)}</span>}
          <span>{ago(run.created)}</span>
          <span className="flex-1" />
          <Button variant="ghost" size="sm" onClick={() => setAgain((a) => !a)}>
            Run again
          </Button>
        </div>
        {run.error && <p className="text-meta text-destructive">{run.error}</p>}
        {again && <NewRun client={client} initial={run.prompt} />}
      </div>
      <div className="flex items-center gap-2 border-b pb-2">
        <span role="group" aria-label="Show" className={SEGMENTS}>
          {(
            [
              ["Files", false],
              ["Output", true],
            ] as const
          ).map(([label, on]) => (
            <button key={label} type="button" aria-pressed={output === on} className={cn(SEGMENT, output === on && SEGMENT_ON)} onClick={() => go({ run: run.id, output: on })}>
              {label}
              {!on && detail ? ` ${detail.files.length}` : ""}
            </button>
          ))}
        </span>
      </div>
      {!detail ? null : output ? <Output log={detail.log} running={run.status === "running"} /> : <Files run={run} detail={detail} />}
    </>
  );
}

function Output({ log, running }: { log: Entry[]; running: boolean }) {
  if (!log.length) return <p className="py-6 text-center text-muted-foreground">{running ? "The agent is starting." : "No output."}</p>;
  return (
    <ol aria-label="Output" className="flex flex-col gap-2 py-4">
      {log.map((e, i) => (
        <li
          key={i}
          className={cn(
            "whitespace-pre-wrap [overflow-wrap:anywhere]",
            e.kind === "tool" && "font-mono text-meta text-muted-foreground",
            e.kind === "note" && "text-meta text-muted-foreground italic",
          )}
        >
          {e.text}
        </li>
      ))}
    </ol>
  );
}

/** The repository's files, as a tree beside every file shown whole, PR style. From an empty start, they are the diff. */
function Files({ run, detail }: { run: Run; detail: Detail }) {
  if (!detail.files.length) {
    return <p className="py-6 text-center text-muted-foreground">{run.status === "queued" || run.status === "running" ? "The files come when the run ends." : "The agent left no files."}</p>;
  }
  const lines = detail.files.reduce((n, f) => n + f.lines, 0);
  return (
    <div className="grid gap-4 py-4 md:grid-cols-[14rem_1fr]">
      <nav aria-label="Files" className="md:sticky md:top-[calc(var(--bar-h)+1rem)] md:max-h-[calc(100vh-var(--bar-h)-2rem)] md:self-start md:overflow-y-auto">
        <p className="pb-2 text-meta text-muted-foreground">{`${plural(detail.files.length, "file")} added, +${lines.toLocaleString("en")}`}</p>
        <Tree files={detail.files} />
        {detail.commits.length > 0 && (
          <>
            <p className="pt-4 pb-1 text-meta text-muted-foreground">Commits</p>
            <ol className="flex flex-col gap-1 text-meta">
              {detail.commits.map((c) => (
                <li key={c.sha} className="flex gap-2">
                  <span className="font-mono text-muted-foreground">{c.sha.slice(0, 7)}</span>
                  <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", c.by === "runner" && "text-muted-foreground")}>{c.subject}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </nav>
      <div className="flex min-w-0 flex-col gap-4">
        {detail.files.map((f) => (
          <FileBox key={f.path} file={f} />
        ))}
      </div>
    </div>
  );
}

type Folder = { name: string; folders: Map<string, Folder>; files: File[] };
function treeOf(files: File[]): Folder {
  const root: Folder = { name: "", folders: new Map(), files: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let at = root;
    for (const part of parts.slice(0, -1)) {
      let next = at.folders.get(part);
      if (!next) at.folders.set(part, (next = { name: part, folders: new Map(), files: [] }));
      at = next;
    }
    at.files.push(f);
  }
  return root;
}
const anchor = (path: string) => `file-${encodeURIComponent(path)}`;

function Tree({ files }: { files: File[] }) {
  const show = (folder: Folder, depth: number): ReactNode => (
    <>
      {[...folder.folders.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((sub) => (
          <li key={`d:${sub.name}`}>
            <span className="block truncate py-0.5 text-muted-foreground" style={{ paddingLeft: `${depth * 0.75}rem` }}>{`${sub.name}/`}</span>
            <ul>{show(sub, depth + 1)}</ul>
          </li>
        ))}
      {folder.files
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((f) => (
          <li key={f.path}>
            <button
              type="button"
              className="flex w-full items-baseline gap-2 rounded-sm py-0.5 text-left hover:bg-foreground/[0.04]"
              style={{ paddingLeft: `${depth * 0.75}rem` }}
              onClick={() => document.getElementById(anchor(f.path))?.scrollIntoView({ block: "start" })}
            >
              <span className="min-w-0 flex-1 truncate">{f.path.slice(f.path.lastIndexOf("/") + 1)}</span>
              <span className="shrink-0 pr-1 text-emerald-600 dark:text-emerald-400">{`+${f.lines}`}</span>
            </button>
          </li>
        ))}
    </>
  );
  return <ul className="font-mono text-meta">{show(treeOf(files), 0)}</ul>;
}

/** Past this, a file shows plain: highlighting it would hold up the page. */
const HIGHLIGHT_MAX = 200_000;

function FileBox({ file }: { file: File }) {
  const [html, setHtml] = useState<string>();
  useEffect(() => {
    let live = true;
    setHtml(undefined);
    if (file.text !== undefined && file.text.length <= HIGHLIGHT_MAX) void highlight(file.text, file.path).then((h) => live && setHtml(h), () => {});
    return () => {
      live = false;
    };
  }, [file.text, file.path]);
  const numbers = file.text === undefined ? "" : Array.from({ length: file.text.endsWith("\n") ? file.lines : file.lines + 1 }, (_, i) => i + 1).join("\n");
  return (
    <section id={anchor(file.path)} aria-label={file.path} className="scroll-mt-[calc(var(--bar-h)+0.5rem)] overflow-hidden rounded-surface border">
      <header className="flex items-center gap-2 border-b bg-foreground/[0.02] px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-meta font-medium">{file.path}</span>
        <span className="shrink-0 font-mono text-meta text-emerald-600 dark:text-emerald-400">{`+${file.lines}`}</span>
        <span className="shrink-0 text-meta text-muted-foreground">{size(file.size)}</span>
      </header>
      {file.text === undefined ? (
        <p className="px-4 py-3 text-meta text-muted-foreground">{file.skipped === "binary" ? "A binary file." : "Too large to show here."}</p>
      ) : !file.text ? (
        <p className="px-4 py-3 text-meta text-muted-foreground">This file is empty.</p>
      ) : (
        <div className="flex overflow-x-auto font-mono text-meta leading-5">
          <pre aria-hidden className="sticky left-0 shrink-0 bg-background py-3 pr-3 pl-4 text-right text-muted-foreground/70 select-none">
            {numbers}
          </pre>
          {html !== undefined ? (
            <pre className="flex-1 py-3 pr-4" dangerouslySetInnerHTML={{ __html: `<code>${html}</code>` }} />
          ) : (
            <pre className="flex-1 py-3 pr-4">
              <code>{file.text}</code>
            </pre>
          )}
        </div>
      )}
    </section>
  );
}

// --- The page.

function Bakeoff({ worker }: { worker: LiveWorker }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const client = useStatewire<State | undefined, Commands>({ transport });
  const place = usePlace();
  const runs = client.state?.runs;
  const run = place.run === undefined ? undefined : runs?.find((r) => r.id === place.run);
  return (
    <>
      <Bar>
        {place.run !== undefined && (
          <a href="#/" className="text-muted-foreground hover:text-foreground">
            {NAME}
          </a>
        )}
        {place.run !== undefined && <span className="text-muted-foreground">/</span>}
        <h1 className="text-title">{place.run === undefined ? NAME : `Run ${place.run}`}</h1>
      </Bar>
      <main className="mx-auto max-w-6xl px-gutter">
        {!runs ? null : place.run === undefined ? <Runs client={client} runs={runs} /> : run ? <RunPage client={client} run={run} output={!!place.output} /> : <p className="py-6 text-center text-muted-foreground">No such run.</p>}
      </main>
    </>
  );
}

function Bar({ children }: { children: ReactNode }) {
  return <header className="sticky top-0 z-10 flex h-bar items-center gap-2 border-b bg-background px-gutter">{children}</header>;
}

function Page({ worker, problem }: { worker?: LiveWorker; problem?: string }) {
  return (
    <div className="text-body">
      {worker ? (
        <Bakeoff worker={worker} />
      ) : (
        <>
          <Bar>
            <h1 className="text-title">{NAME}</h1>
          </Bar>
          <p className="py-6 text-center text-muted-foreground">{problem}</p>
        </>
      )}
    </div>
  );
}

/** The file appOS opened the app on, or the person's home file. */
async function start(): Promise<{ worker?: LiveWorker; problem?: string }> {
  let id: string | undefined;
  try {
    id = (await appos.liveFile())?.actor ?? (await appos.files.open({ kind: "Bakeoff" }))?.ids[0];
  } catch (e) {
    return { problem: `Open ${NAME} from appOS. (${errorText(e)})` };
  }
  if (!id) return { problem: `Open a ${NAME} file from appOS's Home.` };
  try {
    return { worker: await appos.liveWorkers.open(id) };
  } catch (e) {
    return { problem: errorText(e) };
  }
}

void start().then((shown) => createRoot(document.getElementById("root")!).render(<Page {...shown} />));
