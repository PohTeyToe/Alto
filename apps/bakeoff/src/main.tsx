// Bakeoff's page: a prompt and an agent to run it, the runs, and each run's page, where you read what the agent built.
// The state and commands are the file's Statewire host's (backend/src/host.ts), over cloudTransport: the runs are its
// state, and a run's output, files, commits and trace are its keyed document, which open(id) asks for. A runner on a machine
// of the owner's (runner/runner.ts) takes each queued run. Drawn with appos-ui; code in color with appos-ui/highlight;
// a run's output is its agent's trace drawn with atif-ui (trace.tsx), or for a run without one (before build 10), its
// log as a conversation drawn with assistant-ui (output.tsx). A run's files show against a base (compare.ts): the run
// it started from or last ran its prompt, or the empty repository, as appos-ui/diff draws a change.
//
// The app's name is manifest.json's (NAME below): the page says nothing else. Its id, bakeoff, stays.
import "./styles.css";
import { appos, CloudError, type LiveWorker } from "appos-client";
import { cloudTransport } from "appos-statewire/client";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger, PANEL, SEGMENT, SEGMENT_ON, SEGMENTS, cn } from "appos-ui";
import { DiffRows } from "appos-ui/diff";
import { highlight } from "appos-ui/highlight";
import { ArrowUp, Bot, ChevronDown, ChevronLeft, ChevronRight, Clock, Cpu, FileCode, Folder, Gamepad2, Gauge, GitCommitHorizontal, GitCompare, LoaderCircle, MessageSquare, Play as PlayIcon, RotateCcw, Server } from "lucide-react";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { useStatewire } from "statewire";
import manifest from "../manifest.json";
import { DETAIL_PROTOCOL, type Commands, type State } from "../backend/src/host";
import { AGENTS, EFFORTS, MODELS, defaultModel, type Agent, type Detail, type File, type Run } from "../backend/src/store";
import { baseOfQuery, compare, defaultBase, totals, type Base, type Change, type Compared } from "./compare";

/** The output's code (assistant-ui and Markdown), loaded when a run's output is first shown. */
const Output = lazy(() => import("./output").then((m) => ({ default: m.Output })));
/** A run's trace (its agent's session files, as ATIF) and atif-ui, loaded when a run with one is first shown. */
const Trace = lazy(() => import("./trace").then((m) => ({ default: m.Trace })));

const NAME = manifest.name;
document.title = NAME;

const errorText = (e: unknown) => (e instanceof CloudError || e instanceof Error ? e.message : String(e));
type Client = ReturnType<typeof useStatewire<State | undefined, Commands>>;

// --- Where the page is: / the runs, /runs/<id> one run (/runs/<id>/output its output), and ?base= the run's files are
// compared with when it isn't the default (compare.ts). Real paths, so appOS's address bar shows them and a reload or a
// copied link lands on the same run (appOS docs/backend.md, "Your page's URL").

type Place = { run?: number; output?: boolean; base?: Base };
const placeOf = (path: string, search: string): Place => {
  const m = /^\/runs\/(\d+)(\/output)?$/.exec(path);
  if (!m) return {};
  const base = baseOfQuery(search);
  return { run: Number(m[1]), output: !!m[2], ...(base !== undefined && { base }) };
};
/** A step in history to `url` (a path and query), and the popstate the page reads its place from, as back and forward give. */
const goTo = (url: string) => {
  if (url === location.pathname + location.search) return;
  history.pushState(null, "", url);
  dispatchEvent(new PopStateEvent("popstate"));
};
const go = (place: Place) => goTo(place.run === undefined ? "/" : `/runs/${place.run}${place.output ? "/output" : ""}${place.base === undefined ? "" : `?base=${place.base}`}`);
// A click on one of the page's own links moves it in place; a new tab or window (a modifier, a middle click) as usual.
window.addEventListener("click", (e) => {
  const a = e.target instanceof Element ? e.target.closest("a") : null;
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.origin !== location.origin) return;
  e.preventDefault();
  goTo(a.pathname + a.search);
});
function usePlace(): Place {
  const url = useSyncExternalStore(
    (listen) => (addEventListener("popstate", listen), () => removeEventListener("popstate", listen)),
    () => location.pathname + location.search,
  );
  const at = new URL(url, location.origin);
  return placeOf(at.pathname, at.search);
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

const STATUS: Record<Run["status"], { label: string; pill: string; dot: string }> = {
  queued: { label: "Queued", pill: "bg-foreground/[0.06] text-muted-foreground", dot: "bg-muted-foreground/60" },
  running: { label: "Running", pill: "bg-brand/10 text-brand", dot: "bg-brand animate-pulse" },
  done: { label: "Done", pill: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400", dot: "bg-emerald-500" },
  failed: { label: "Failed", pill: "bg-destructive/10 text-destructive", dot: "bg-destructive" },
};
/** The time now, again every second while `on`: for a clock that runs while a run does. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

/** A run's status; a running one says how long it has run, to the second. */
function Status({ run }: { run: Run }) {
  const s = STATUS[run.status];
  const now = useNow(run.status === "running");
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-meta font-medium", s.pill)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", s.dot)} />
      {s.label}
      {run.status === "running" && run.started !== undefined && <span className="tabular-nums">{took(run.started, Math.max(now, run.started))}</span>}
    </span>
  );
}

/** A run's facts in a row: its status, agent, runner, time taken and age. */
function Facts({ run }: { run: Run }) {
  // A running run's time is in its status.
  const end = run.finished;
  const fact = "inline-flex items-center gap-1 [&_svg]:size-3.5 [&_svg]:shrink-0";
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-meta text-muted-foreground">
      <Status run={run} />
      <span className={fact}>
        <Bot aria-hidden />
        {AGENTS[run.agent]}
      </span>
      {run.model && (
        <span className={fact}>
          <Cpu aria-hidden />
          {run.model}
        </span>
      )}
      {run.effort && (
        <span className={fact}>
          <Gauge aria-hidden />
          {`${run.effort} effort`}
        </span>
      )}
      {run.runner && (
        <span className={fact}>
          <Server aria-hidden />
          {run.runner}
        </span>
      )}
      {run.started && end && (
        <span className={fact}>
          <Clock aria-hidden />
          {took(run.started, end)}
        </span>
      )}
      <span>{ago(run.created)}</span>
    </span>
  );
}

// --- The runs.

/** What a run is, in a line: its prompt, or for a convert run, what it makes. */
const titleOf = (run: Run) => (run.from === undefined ? run.prompt : `Make run ${run.from}'s output an appOS app${run.app ? `: ${run.app.name}` : ""}`);

/** The model name a run asked for, from the one it ran on ("claude-opus-…" asked for opus). */
const askedOf = (run: Run) => Object.keys(MODELS[run.agent]).find((m) => run.model?.includes(m)) ?? defaultModel(run.agent);

/** Prompts to start from, shown while the composer is empty. */
const EXAMPLES = [
  "Build me a tic-tac-toe game where I can play against AI",
  "A pomodoro timer with a task list",
  "Snake, playable with arrow keys and swipes",
  "A markdown notes app that keeps notes in the browser",
];

/** One of the composer's pickers: a pill with its icon and the picked value, opening a menu of the choices. */
function Picker({ label, icon: Icon, value, options, onPick }: { label: string; icon: typeof Bot; value: string; options: Record<string, string>; onPick: (value: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${label}: ${options[value] ?? value}`}
        className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full px-2.5 text-meta font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-foreground/[0.06] data-[state=open]:text-foreground"
      >
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{options[value] ?? value}</span>
        <ChevronDown aria-hidden className="size-3 shrink-0 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        <DropdownMenuLabel className="text-caption text-muted-foreground">{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={onPick}>
          {Object.entries(options).map(([id, name]) => (
            <DropdownMenuRadioItem key={id} value={id}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The agents the file's runners run (state.agents), the ones the composer offers; Claude Code before any runner said. */
const offeredAgents = (said: readonly Agent[] | undefined): Partial<Record<Agent, string>> =>
  Object.fromEntries((said?.length ? said : (["claude-code"] as const)).filter((a) => a in AGENTS).map((a) => [a, AGENTS[a]]));

/** The composer: the prompt, growing with it, and under it the agent, model and effort pickers and the send button. */
function NewRun({ client, from }: { client: Client; from?: Run }) {
  const offered = offeredAgents(client.state?.agents);
  const first = (from && from.agent in offered ? from.agent : (Object.keys(offered)[0] as Agent)) ?? "claude-code";
  const same = from?.agent === first;
  const [prompt, setPrompt] = useState(from?.prompt ?? "");
  const [agent, setAgent] = useState<Agent>(first);
  const [model, setModel] = useState(same ? askedOf(from!) : defaultModel(first));
  const [effort, setEffort] = useState(same && from?.effort ? from.effort : EFFORTS[first].default);
  const [problem, setProblem] = useState<string>();
  const box = useRef<HTMLTextAreaElement>(null);
  // As tall as its text, up to a cap where it scrolls.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [prompt]);
  const ready = !!prompt.trim();
  function start(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    client.commands.start(prompt, agent, model, effort).then(
      ({ id }) => go({ run: id }),
      (err: unknown) => setProblem(errorText(err)),
    );
  }
  return (
    <form aria-label="New run" className="flex flex-col gap-3 py-4" onSubmit={start}>
      <div className="flex cursor-text flex-col rounded-bubble border border-foreground/[0.12] bg-background shadow-xs transition-[border-color,box-shadow] focus-within:border-foreground/25 focus-within:shadow-sm dark:bg-foreground/[0.04]" onClick={(e) => e.target === e.currentTarget && box.current?.focus()}>
        <textarea
          ref={box}
          aria-label="Prompt"
          placeholder="What should the agent build?"
          value={prompt}
          rows={2}
          className="max-h-[40vh] min-h-16 w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-message outline-none placeholder:text-muted-foreground"
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) start(e);
          }}
        />
        <div className="flex items-end gap-0.5 px-2 pb-2">
          <div className="flex min-w-0 flex-wrap items-center gap-0.5">
            <Picker
              label="Agent"
              icon={Bot}
              value={agent}
              options={offered}
              onPick={(id) => {
                const next = id as Agent;
                setAgent(next);
                setModel(defaultModel(next));
                setEffort(EFFORTS[next].default);
              }}
            />
            <Picker label="Model" icon={Cpu} value={model} options={MODELS[agent]} onPick={setModel} />
            <Picker label="Effort" icon={Gauge} value={effort} options={Object.fromEntries(EFFORTS[agent].levels.map((l) => [l, `${l[0]!.toUpperCase()}${l.slice(1)} effort`]))} onPick={setEffort} />
          </div>
          <span className="flex-1" />
          <button
            type="submit"
            aria-label="Run"
            title="Run (⌘↵)"
            disabled={!ready}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background outline-none transition-[background-color,color,transform] hover:bg-foreground/85 focus-visible:ring-2 focus-visible:ring-ring/50 active:scale-95 disabled:bg-foreground/[0.08] disabled:text-muted-foreground/60"
          >
            <ArrowUp aria-hidden className="size-4" strokeWidth={2.25} />
          </button>
        </div>
      </div>
      {problem && <p className="px-1 text-meta text-destructive">{problem}</p>}
      {!prompt && (
        <ul aria-label="Examples" className="flex flex-wrap gap-2">
          {EXAMPLES.map((text) => (
            <li key={text}>
              <button
                type="button"
                className="rounded-full border border-foreground/[0.1] px-3 py-1.5 text-left text-meta text-muted-foreground outline-none transition-colors hover:border-foreground/20 hover:bg-foreground/[0.03] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                onClick={() => {
                  setPrompt(text);
                  box.current?.focus();
                }}
              >
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

function Runs({ client, runs }: { client: Client; runs: Run[] }) {
  return (
    <div className="mx-auto max-w-3xl">
      <NewRun client={client} />
      <ul aria-label="Runs" className="border-t">
        {runs.map((run) => (
          <li key={run.id} className="border-b">
            <a href={`/runs/${run.id}`} className="-mx-2 flex flex-col gap-1.5 rounded-control px-2 py-3 outline-none hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.05]">
              <span className="line-clamp-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{titleOf(run)}</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted-foreground">
                <Status run={run} />
                <span>{AGENTS[run.agent]}</span>
                {run.model && <span>{run.model}</span>}
                {run.status === "done" || run.status === "failed" ? <span>{`${plural(run.files, "file")}, ${plural(run.lines, "line")}`}</span> : null}
                <span>{ago(run.created)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
      {!runs.length && <p className="py-6 text-center text-muted-foreground">No runs yet. Write a prompt and an agent builds it in an empty repository.</p>}
    </div>
  );
}

// --- A run.

/** Run `id`'s document, once the page asked for it: its output, files and commits, as the runner reports them. */
function useDetail(client: Client, id: number | undefined): Detail | undefined {
  const { documents, connection } = client;
  const live = connection.status === "connected";
  useEffect(() => {
    if (live && id !== undefined) void client.commands.open(id).catch(() => {});
  }, [client.commands, id, live]);
  return useSyncExternalStore(
    (listen) => documents?.subscribe(listen) ?? (() => {}),
    () => (id === undefined ? undefined : (documents?.get(DETAIL_PROTOCOL, [String(id)]) as Detail | undefined)),
  );
}

// --- Play: a finished run's output as an appOS app. A convert run (from: the run) has an agent make it one, and the
// runner packs and signs it with a key made for that run alone; Play hands its bundle to appOS, which asks, installs
// and opens it (appos.install).

/** The convert run that makes `run` playable: the newest that hasn't failed. */
const conversionOf = (run: Run, runs: Run[]) => runs.find((r) => r.from === run.id && r.status !== "failed");

/** Fetches a convert run's app from the file and hands it to appOS to install and open. */
async function install(worker: LiveWorker, run: Run): Promise<void> {
  const res = await worker.fetch(`/runs/${run.id}/app.swbn`);
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? `The app didn't load (${res.status}).`);
  await appos.install(await res.arrayBuffer());
}

/**
 * The run's Play button. A finished run: Play starts its convert run, or follows it while it goes, or installs the app
 * it made. A convert run: plays its app once it has one.
 */
function Play({ client, worker, run, runs }: { client: Client; worker: LiveWorker; run: Run; runs: Run[] }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const made = run.from === undefined ? conversionOf(run, runs) : run;
  if (run.status !== "done") return null;
  const act = (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    work()
      .catch((e: unknown) => {
        if (!(e instanceof CloudError && e.code === "declined")) setProblem(errorText(e));
      })
      .finally(() => setBusy(false));
  };
  if (made && made !== run && made.status !== "done") {
    return (
      <Button asChild variant="outline" size="sm">
        <a href={`/runs/${made.id}/output`}>
          <LoaderCircle className="animate-spin" />
          Making it playable
        </a>
      </Button>
    );
  }
  if (run.from !== undefined && !run.app) return null;
  return (
    <span className="flex items-center gap-2">
      {problem && <span className="hidden max-w-64 truncate text-meta text-destructive sm:inline" title={problem}>{problem}</span>}
      <Button
        size="sm"
        disabled={busy}
        title={made?.app ? `Install ${made.app.name} in appOS and open it` : "Have an agent make this an appOS app you can play"}
        onClick={() => act(async () => (made?.app ? install(worker, made) : go({ run: (await client.commands.play(run.id)).id, output: true })))}
      >
        {busy ? <LoaderCircle className="animate-spin" /> : <PlayIcon aria-hidden />}
        Play
      </Button>
    </span>
  );
}

/** Where a run and its convert run point at each other. */
function Related({ run, runs }: { run: Run; runs: Run[] }) {
  const made = run.from === undefined ? conversionOf(run, runs) : undefined;
  if (run.from === undefined && !made) return null;
  const link = "font-medium text-foreground underline decoration-foreground/20 underline-offset-2 hover:decoration-foreground/60";
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-meta text-muted-foreground">
      <Gamepad2 aria-hidden className="size-3.5" />
      {run.from !== undefined ? (
        <span>
          {"Makes "}
          <a href={`/runs/${run.from}`} className={link}>{`run ${run.from}`}</a>
          {` an appOS app${run.app ? `: ${run.app.name}, ${size(run.app.size)}, signed as ${run.app.did.slice(0, 16)}…` : "."}`}
        </span>
      ) : (
        <span>
          {"Made playable in "}
          <a href={`/runs/${made!.id}`} className={link}>{`run ${made!.id}`}</a>
          {made!.app ? `: ${made!.app.name}` : ""}
        </span>
      )}
    </p>
  );
}

function RunPage({ client, run, runs, output, picked, again }: { client: Client; run: Run; runs: Run[]; output: boolean; picked?: Base; again: boolean }) {
  const detail = useDetail(client, run.id);
  // The base asked for in the URL, if it's one there is; else the run's default.
  const asked = picked === "empty" || runs.some((r) => r.id === picked && r.id !== run.id) ? picked : undefined;
  const fallback = defaultBase(run, runs);
  const base = asked ?? fallback;
  const baseRun = base === "empty" ? undefined : runs.find((r) => r.id === base);
  // The base's files, read only while the files show.
  const baseDetail = useDetail(client, output ? undefined : baseRun?.id);
  const tabs = [
    { label: "Files", icon: FileCode, on: false, count: detail?.files.length },
    { label: "Output", icon: MessageSquare, on: true, count: undefined },
  ];
  return (
    <>
      <section aria-label="Prompt" className={cn(PANEL, "mt-4 flex flex-col gap-3")}>
        {run.from === undefined ? (
          <p className="text-message whitespace-pre-wrap [overflow-wrap:anywhere]">{run.prompt}</p>
        ) : (
          <details className="group">
            <summary className="cursor-pointer list-none text-message marker:hidden [&::-webkit-details-marker]:hidden">
              {`Make run ${run.from}'s output an appOS app`}
              <span className="ml-2 text-meta text-muted-foreground group-open:hidden">What the agent was told</span>
            </summary>
            <p className="mt-2 text-meta whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{run.prompt}</p>
          </details>
        )}
        <Facts run={run} />
        <Related run={run} runs={runs} />
        {run.error && <p className="text-meta text-destructive">{run.error}</p>}
      </section>
      {again && <NewRun client={client} from={run} />}
      <nav aria-label="Show" className={cn(SEGMENTS, "mt-5 w-fit")}>
        {tabs.map(({ label, icon: Icon, on, count }) => (
          <button key={label} type="button" aria-pressed={output === on} className={cn(SEGMENT, "inline-flex items-center gap-1.5", output === on && SEGMENT_ON)} onClick={() => go({ run: run.id, output: on, base: asked })}>
            <Icon aria-hidden className="size-3.5" />
            {label}
            {count !== undefined && <span className="text-muted-foreground tabular-nums">{count}</span>}
          </button>
        ))}
      </nav>
      {!detail ? null : output ? (
        <Suspense>
          {detail.trace.length ? <Trace run={run} trace={detail.trace} /> : <Output log={detail.log} status={run.status} />}
        </Suspense>
      ) : (
        <Files
          run={run}
          runs={runs}
          detail={detail}
          base={base}
          fallback={fallback}
          baseRun={baseRun}
          baseFiles={base === "empty" ? EMPTY : baseDetail?.files}
          onBase={(b) => go({ run: run.id, ...(b !== fallback && { base: b }) })}
        />
      )}
    </>
  );
}

// --- A run's files, against its base (compare.ts): the run's files beside the snapshot they're compared with.

/** The empty repository's files, one list for good (compare's memo keys on it). */
const EMPTY: File[] = [];

/** Lockfiles by name: a package manager writes them, and nobody reads them through. */
const LOCKFILES = new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb", "Cargo.lock", "poetry.lock", "uv.lock", "Gemfile.lock", "go.sum", "composer.lock"]);
/** A file that says in its first lines that a tool wrote it. */
const GENERATED = /@generated|\bauto-?generated\b|\bgenerated by\b|\bdo not edit\b/i;
/** Past this many lines a file starts collapsed: about a screen and a half of scrolling, past which it buries the rest. */
const LONG_LINES = 400;

/** Why a file starts collapsed, or undefined when it starts open. The one rule for it. */
function collapsedBecause(c: Compared): "unchanged" | "lockfile" | "generated" | "large" | undefined {
  if (c.change === "same") return "unchanged";
  const text = c.file.text ?? c.before?.text;
  if (text === undefined) return undefined;
  if (LOCKFILES.has(c.path.slice(c.path.lastIndexOf("/") + 1))) return "lockfile";
  if (GENERATED.test(text.split("\n", 5).join("\n"))) return "generated";
  if ((c.diff?.length ?? c.file.lines) > LONG_LINES) return "large";
  return undefined;
}

/** A file's lines added and removed, in green and red. */
function Counts({ c, className }: { c: Compared; className?: string }) {
  if (c.change === "same") return null;
  return (
    <span className={cn("shrink-0 tabular-nums", className)}>
      {c.change !== "removed" && <span className="text-emerald-600 dark:text-emerald-400">{`+${c.add.toLocaleString("en")}`}</span>}
      {c.change !== "added" && <span className="ml-1 text-red-600 dark:text-red-400">{`−${c.del.toLocaleString("en")}`}</span>}
    </span>
  );
}

/** The run's files as a tree beside each file's change, PR style: added whole, changed and removed as their diff. */
function Files({ run, runs, detail, base, fallback, baseRun, baseFiles, onBase }: { run: Run; runs: Run[]; detail: Detail; base: Base; fallback: Base; baseRun?: Run; baseFiles?: File[]; onBase: (base: Base) => void }) {
  /** The files opened or closed by hand; the rest are as collapsedBecause says. */
  const [toggled, setToggled] = useState<Map<string, boolean>>(() => new Map());
  const compared = useMemo(() => baseFiles && compare(detail.files, baseFiles), [detail.files, baseFiles]);
  const running = run.status === "running";
  const bar = <BaseBar run={run} runs={runs} base={base} fallback={fallback} baseRun={baseRun} compared={compared} onBase={onBase} />;
  if (!compared) {
    return (
      <>
        {bar}
        <p className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
          <LoaderCircle aria-hidden className="size-4 animate-spin" />
          {`Loading run ${String(base)}'s files…`}
        </p>
      </>
    );
  }
  if (!compared.length) {
    return (
      <>
        {bar}
        <p className="py-10 text-center text-muted-foreground">
          {running ? "No files yet. They show here as the agent writes them." : run.status === "queued" ? "The run waits for a runner." : "The agent left no files."}
        </p>
      </>
    );
  }
  const isOpen = (c: Compared) => toggled.get(c.path) ?? !collapsedBecause(c);
  const set = (path: string, open: boolean) => setToggled((m) => new Map(m).set(path, open));
  const show = (c: Compared) => {
    set(c.path, true);
    requestAnimationFrame(() => document.getElementById(anchor(c.path))?.scrollIntoView({ block: "start" }));
  };
  return (
    <>
      {bar}
      {running && (
        <p role="status" className="mt-1 flex items-center gap-2 rounded-surface bg-brand/[0.07] px-3 py-2 text-meta text-foreground/80">
          <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin text-brand" />
          The agent is still working: these are its files so far, and they follow as it writes. Its last commit replaces them when it ends.
        </p>
      )}
      <div className="grid gap-6 py-4 md:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label="Files" className="flex flex-col gap-4 md:sticky md:top-[calc(var(--bar-h)+1rem)] md:max-h-[calc(100vh-var(--bar-h)-2rem)] md:self-start md:overflow-y-auto">
          <Tree files={compared} onPick={show} />
          {detail.commits.length > 0 && (
            <div>
              <p className="px-2 pb-1.5 text-meta text-muted-foreground">Commits</p>
              <ol className="flex flex-col gap-1.5 px-2 text-meta">
                {detail.commits.map((c) => (
                  <li key={c.sha} className="flex items-start gap-2">
                    <GitCommitHorizontal aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", c.by === "runner" && "text-muted-foreground")}>{c.subject}</span>
                    <span className="shrink-0 font-mono text-caption text-muted-foreground">{c.sha.slice(0, 7)}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </nav>
        <div className="flex min-w-0 flex-col gap-4">
          {inOrder(treeOf(compared)).map((c) => (
            <FileBox key={c.path} c={c} open={isOpen(c)} onToggle={() => set(c.path, !isOpen(c))} />
          ))}
        </div>
      </div>
    </>
  );
}

const CHANGE_WORDS: Record<Change, string> = { added: "added", changed: "changed", removed: "removed", same: "unchanged" };

/**
 * What the files are compared with, and the pick of another base: the run's own starting point by default (why, in a
 * word), any other run, or the empty repository. Then the change in short, and the base run's facts, those that differ
 * from this run's in full ink.
 */
function BaseBar({ run, runs, base, fallback, baseRun, compared, onBase }: { run: Run; runs: Run[]; base: Base; fallback: Base; baseRun?: Run; compared?: Compared[]; onBase: (base: Base) => void }) {
  const others = runs.filter((r) => r.id !== run.id && r.status !== "queued");
  const why = base !== fallback ? undefined : base === "empty" ? "where every run starts" : run.from !== undefined ? "where this run started" : "the last run of this prompt";
  const t = compared && totals(compared);
  const differs = (a: unknown, b: unknown) => (a !== b ? "text-foreground" : undefined);
  return (
    <div className="flex flex-col gap-1 pt-4 text-meta text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="inline-flex items-center gap-1">
          Compared with
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Compared with ${base === "empty" ? "an empty repository" : `run ${base}`}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border border-foreground/[0.12] px-2.5 font-medium text-foreground outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-foreground/[0.06]"
            >
              <GitCompare aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              {base === "empty" ? "Empty repository" : `Run ${base}`}
              <ChevronDown aria-hidden className="size-3 shrink-0 opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-[60vh] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto">
              <DropdownMenuLabel className="text-caption text-muted-foreground">Compare with</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={String(base)} onValueChange={(v) => onBase(v === "empty" ? "empty" : Number(v))}>
                <DropdownMenuRadioItem value="empty">
                  <span className="flex min-w-0 flex-col">
                    <span>Empty repository</span>
                    <span className="truncate text-caption text-muted-foreground">Every file added</span>
                  </span>
                </DropdownMenuRadioItem>
                {others.map((r) => (
                  <DropdownMenuRadioItem key={r.id} value={String(r.id)}>
                    <span className="flex min-w-0 flex-col">
                      <span>
                        {`Run ${r.id}`}
                        {r.id === fallback && <span className="ml-1.5 text-caption text-muted-foreground">default</span>}
                      </span>
                      <span className="truncate text-caption text-muted-foreground">{titleOf(r)}</span>
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
        {why && <span>{why}</span>}
        {t && (
          <span className="flex flex-wrap items-center gap-x-2">
            {(["added", "changed", "removed", "same"] as const).map((k) => t[k] > 0 && <span key={k}>{`${t[k].toLocaleString("en")} ${CHANGE_WORDS[k]}`}</span>)}
            <span className="tabular-nums">
              {t.add > 0 && <span className="text-emerald-600 dark:text-emerald-400">{`+${t.add.toLocaleString("en")}`}</span>}
              {t.del > 0 && <span className="ml-1 text-red-600 dark:text-red-400">{`−${t.del.toLocaleString("en")}`}</span>}
            </span>
          </span>
        )}
      </div>
      {baseRun && (
        <p className="flex flex-wrap items-center gap-x-2">
          <a href={`/runs/${baseRun.id}`} className="underline decoration-foreground/20 underline-offset-2 hover:decoration-foreground/60">{`Run ${baseRun.id}`}</a>
          <span className={differs(baseRun.agent, run.agent)}>{AGENTS[baseRun.agent]}</span>
          {baseRun.model && <span className={differs(baseRun.model, run.model)}>{baseRun.model}</span>}
          {baseRun.effort && <span className={differs(baseRun.effort, run.effort)}>{`${baseRun.effort} effort`}</span>}
          {baseRun.started && baseRun.finished && <span>{`took ${took(baseRun.started, baseRun.finished)}`}</span>}
          {baseRun.status !== "done" && <span className="text-foreground">{STATUS[baseRun.status].label.toLowerCase()}</span>}
          {baseRun.id !== run.from && baseRun.prompt !== run.prompt && <span className="text-foreground">another prompt</span>}
        </p>
      )}
    </div>
  );
}

type Folder = { name: string; folders: Map<string, Folder>; files: Compared[] };
function treeOf(files: Compared[]): Folder {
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
/** A folder's files in the tree's order: its folders' first, by name, then its own. */
const inOrder = (folder: Folder): Compared[] => [
  ...[...folder.folders.values()].sort((a, b) => a.name.localeCompare(b.name)).flatMap(inOrder),
  ...folder.files.sort((a, b) => a.path.localeCompare(b.path)),
];
const anchor = (path: string) => `file-${encodeURIComponent(path)}`;

function Tree({ files, onPick }: { files: Compared[]; onPick: (file: Compared) => void }) {
  const indent = (depth: number) => ({ paddingLeft: `calc(${depth} * 0.875rem + 0.5rem)` });
  const show = (folder: Folder, depth: number): ReactNode => (
    <>
      {[...folder.folders.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((sub) => (
          <li key={`d:${sub.name}`}>
            <span className="flex h-7 items-center gap-1.5 truncate text-muted-foreground" style={indent(depth)}>
              <Folder aria-hidden className="size-3.5 shrink-0" />
              {sub.name}
            </span>
            <ul>{show(sub, depth + 1)}</ul>
          </li>
        ))}
      {folder.files
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((c) => (
          <li key={c.path}>
            <button
              type="button"
              title={`${c.path}: ${CHANGE_WORDS[c.change]}`}
              className={cn("flex h-7 w-full items-center gap-1.5 rounded-control pr-2 text-left outline-none hover:bg-foreground/[0.05] focus-visible:bg-foreground/[0.07]", c.change === "same" && "text-muted-foreground")}
              style={indent(depth)}
              onClick={() => onPick(c)}
            >
              <FileCode aria-hidden className={cn("size-3.5 shrink-0", MARK[c.change])} />
              <span className={cn("min-w-0 flex-1 truncate", c.change === "removed" && "line-through decoration-foreground/40")}>{c.path.slice(c.path.lastIndexOf("/") + 1)}</span>
              <Counts c={c} className="text-caption" />
            </button>
          </li>
        ))}
    </>
  );
  return <ul className="text-meta">{show(treeOf(files), 0)}</ul>;
}

/** A file's icon's color by its change. */
const MARK: Record<Change, string> = { added: "text-emerald-600 dark:text-emerald-400", changed: "text-amber-600 dark:text-amber-400", removed: "text-red-600 dark:text-red-400", same: "text-muted-foreground" };

/** Past this, a file shows plain: highlighting it would hold up the page. */
const HIGHLIGHT_MAX = 200_000;

function FileBox({ c, open, onToggle }: { c: Compared; open: boolean; onToggle: () => void }) {
  const why = collapsedBecause(c);
  return (
    <section id={anchor(c.path)} aria-label={c.path} className="scroll-mt-[calc(var(--bar-h)+0.75rem)] overflow-hidden rounded-surface border">
      <button type="button" aria-expanded={open} className={cn("flex w-full items-center gap-2 bg-foreground/[0.025] px-3 py-2 text-left outline-none hover:bg-foreground/[0.045] focus-visible:bg-foreground/[0.06]", open && "border-b")} onClick={onToggle}>
        <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
        <span className={cn("min-w-0 flex-1 truncate font-mono text-meta font-medium", c.change === "removed" && "line-through decoration-foreground/40")}>{c.path}</span>
        {c.change !== "same" && c.change !== "changed" && <span className={cn("shrink-0 text-caption", MARK[c.change])}>{CHANGE_WORDS[c.change]}</span>}
        {why && <span className="shrink-0 rounded-full bg-foreground/[0.06] px-1.5 py-px text-caption text-muted-foreground">{why === "large" ? `${LONG_LINES}+ lines` : why}</span>}
        <Counts c={c} className="font-mono text-meta" />
        <span className="hidden shrink-0 text-meta text-muted-foreground sm:inline">{size(c.file.size)}</span>
      </button>
      {open && (c.diff ? <DiffRows lines={c.diff} /> : c.change === "changed" ? <Unshown file={c.file} was={c.before!} /> : <FileBody file={c.file} />)}
    </section>
  );
}

/** A changed file whose texts aren't kept on both sides (binary, too large): what is known of the change. */
function Unshown({ file, was }: { file: File; was: File }) {
  const what = file.skipped === "binary" || was.skipped === "binary" ? "A binary file" : "Too large to show here";
  return <p className="px-4 py-3 text-meta text-muted-foreground">{`${what}: ${size(was.size)} before, ${size(file.size)} now.`}</p>;
}

function FileBody({ file }: { file: File }) {
  const [html, setHtml] = useState<string>();
  useEffect(() => {
    let live = true;
    setHtml(undefined);
    if (file.text !== undefined && file.text.length <= HIGHLIGHT_MAX) void highlight(file.text, file.path).then((h) => live && setHtml(h), () => {});
    return () => {
      live = false;
    };
  }, [file.text, file.path]);
  if (file.text === undefined) return <p className="px-4 py-3 text-meta text-muted-foreground">{file.skipped === "binary" ? "A binary file." : "Too large to show here."}</p>;
  if (!file.text) return <p className="px-4 py-3 text-meta text-muted-foreground">This file is empty.</p>;
  const numbers = Array.from({ length: file.text.endsWith("\n") ? file.lines : file.lines + 1 }, (_, i) => i + 1).join("\n");
  return (
    <div className="flex overflow-x-auto font-mono text-meta leading-5">
      <pre aria-hidden className="sticky left-0 shrink-0 bg-background py-3 pr-3 pl-4 text-right text-muted-foreground/60 select-none">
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
  );
}

// --- The page.

function Bakeoff({ worker }: { worker: LiveWorker }) {
  const [transport] = useState(() => cloudTransport<State, Commands>(worker));
  const client = useStatewire<State | undefined, Commands>({ transport });
  const place = usePlace();
  const [again, setAgain] = useState(false);
  useEffect(() => setAgain(false), [place.run]);
  const runs = client.state?.runs;
  const run = place.run === undefined ? undefined : runs?.find((r) => r.id === place.run);
  return (
    <>
      {place.run === undefined ? (
        <Bar>
          <h1 className="text-title">{NAME}</h1>
        </Bar>
      ) : (
        <Bar>
          <Button asChild variant="ghost" size="icon" className="-ml-2 text-muted-foreground">
            <a href="/" aria-label={NAME} title={NAME}>
              <ChevronLeft />
            </a>
          </Button>
          <h1 className="min-w-0 flex-1 truncate text-title">{`Run ${place.run}`}</h1>
          {run && runs && <Play client={client} worker={worker} run={run} runs={runs} />}
          {run && run.from === undefined && (
            <Button variant="outline" size="sm" aria-expanded={again} aria-label="Run again" title="Run again" onClick={() => setAgain((a) => !a)}>
              <RotateCcw />
              <span className="max-sm:hidden">Run again</span>
            </Button>
          )}
        </Bar>
      )}
      <main className="mx-auto max-w-6xl px-gutter pb-10">
        {!runs ? (
          <Waiting client={client} worker={worker} />
        ) : place.run === undefined ? (
          <Runs client={client} runs={runs} />
        ) : run ? (
          <RunPage client={client} run={run} runs={runs} output={!!place.output} picked={place.base} again={again} />
        ) : (
          <p className="py-10 text-center text-muted-foreground">No such run.</p>
        )}
      </main>
    </>
  );
}

/**
 * Before the file's state comes: that it's on its way, or why it can't come, and Try again. A stream that stopped says
 * only its HTTP status, so the file's own answer (_info) says why: deleted, not shared with you, its host away. A stop
 * is reported to appOS (appos.reportError) with the words shown.
 */
function Waiting({ client, worker }: { client: Client; worker: LiveWorker }) {
  const connection = client.connection;
  const stopped = connection.status === "stopped";
  const [why, setWhy] = useState<string>();
  useEffect(() => {
    setWhy(undefined);
    if (!stopped) return;
    let live = true;
    const stream = connection.message;
    worker.info().then(
      () => appos.reportError("runs-didnt-load", stream),
      (e: unknown) => {
        appos.reportError("runs-didnt-load", e);
        if (live) setWhy(errorText(e));
      },
    );
    return () => {
      live = false;
    };
  }, [stopped, worker]);
  if (!connection.degraded) {
    return (
      <p className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
        <LoaderCircle aria-hidden className="size-4 animate-spin" />
        Loading the runs…
      </p>
    );
  }
  const said = connection.status === "stopped" ? (why ?? connection.message) : (connection.message ?? connection.lastError);
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center">
      <p>{stopped ? "The runs didn't load." : "Can't reach this file. Trying again…"}</p>
      {said && <p className="text-meta text-muted-foreground">{said}</p>}
      <Button className="mt-1" variant="outline" size="sm" onClick={() => connection.reconnect()}>
        <RotateCcw />
        Try again
      </Button>
    </div>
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
          <p className="py-10 text-center text-muted-foreground">{problem}</p>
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
    appos.reportError("file-didnt-open", e);
    return { problem: errorText(e) };
  }
}

void start().then((shown) => createRoot(document.getElementById("root")!).render(<Page {...shown} />));
