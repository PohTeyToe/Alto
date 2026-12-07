// TraceHub's page: one host's repositories, each repository's traces, and a trace read as tracehub.aui.dev shows it
// (frame.ts). The host is the file's LiveWorker (backend/index.ts); the tracehub CLI uploads to the file's address.
// Drawn with appos-ui, as nomOS and the Board are. Addresses: #/<owner>/<repo> and #/<owner>/<repo>/<trace id>.
import "./styles.css";
import { appos, CloudError, type LiveWorker } from "appos-client";
import { Button, PANEL } from "appos-ui";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { TraceDocument } from "../upstream/src/protocol/pages";
import { traceDocument, type StoredTrace } from "../upstream/tracehub/src/storage/traces";
import type { HostSummary, Person, TraceSummary } from "./api";
import { tracePageHtml } from "./frame";
import { gunzip } from "./gzip";

const errorText = (e: unknown) => (e instanceof CloudError || e instanceof Error ? e.message : String(e));
const MUTED = "text-muted-foreground";

type Place = { owner?: string; repo?: string; trace?: string };
const place = (): Place => {
  const [owner, repo, trace] = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  return { ...(owner && repo ? { owner, repo } : {}), ...(owner && repo && trace ? { trace } : {}) };
};
const usePlace = () => useSyncExternalStore((f) => (addEventListener("hashchange", f), () => removeEventListener("hashchange", f)), () => location.hash);
const go = (...parts: string[]) => (location.hash = parts.length ? `/${parts.map(encodeURIComponent).join("/")}` : "");

async function read<T>(worker: LiveWorker, path: string): Promise<T> {
  const res = await worker.fetch(`api${path}`);
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `The host answered ${res.status}.`);
  return (await res.json()) as T;
}

let githubAsked: Promise<unknown> | undefined;
/**
 * The host, once this person's GitHub can be asked: it shows a repository's traces to people with write access to it
 * there (backend/access.ts). One GitHub call from the page first has appOS offer Connect GitHub when none is connected,
 * and ask whether TraceHub may use it, an answer the host and the CLI follow from then on.
 */
async function hostOf(worker: LiveWorker): Promise<HostSummary> {
  await (githubAsked ??= appos.github.fetch("/user").catch((e: unknown) => {
    githubAsked = undefined;
    throw e;
  }));
  return read<HostSummary>(worker, "/host");
}

const when = (at: string) => new Intl.DateTimeFormat([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(at));
const nameOf = (people: Person[], id: string) => people.find((p) => p.id === id)?.name ?? "Someone";

function Connect({ address }: { address?: string }) {
  return (
    <div className={`${PANEL} my-4 text-meta`}>
      <p className="mb-2 font-medium text-body">Upload traces here from the tracehub CLI</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>
          Run <code className="font-mono">npx --yes tracehub@latest setup</code>.
        </li>
        <li>
          When it asks for the TraceHub host, give it this file's address{address ? ":" : " (Copy link in Files)."}
          {address && (
            <code aria-label="Host address" className="mt-1 block font-mono break-all select-all">
              {address}
            </code>
          )}
        </li>
        <li>Allow the CLI in the browser. Your next push uploads the traces of its commits here.</li>
      </ol>
      <p className={`mt-2 ${MUTED}`}>Of the people this file is shared with, those with write access to a repository on GitHub read and upload its traces.</p>
    </div>
  );
}

function Repos({ host, address }: { host: HostSummary; address?: string }) {
  return (
    <>
      {host.repos.map((r) => (
        <button key={`${r.owner}/${r.repo}`} className="-mx-2 flex w-[calc(100%+1rem)] items-baseline gap-3 border-b px-2 py-2.5 text-left hover:bg-foreground/[0.03]" onClick={() => go(r.owner, r.repo)}>
          <span className="min-w-0 flex-1 truncate font-medium">
            {r.owner}/{r.repo}
          </span>
          <span className={`text-meta ${MUTED}`}>
            {r.traces} {r.traces === 1 ? "trace" : "traces"} · {when(r.latest)}
          </span>
        </button>
      ))}
      {!host.repos.length && <p className={`pt-6 ${MUTED}`}>No traces here yet.</p>}
      <Connect {...(address ? { address } : {})} />
    </>
  );
}

function Traces({ worker, host, owner, repo }: { worker: LiveWorker; host: HostSummary; owner: string; repo: string }) {
  const [traces, setTraces] = useState<TraceSummary[]>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    read<TraceSummary[]>(worker, `/repos/${owner}/${repo}/traces`).then(setTraces, (e) => setProblem(errorText(e)));
  }, [worker, owner, repo]);
  if (problem) return <p className="py-6 text-destructive">{problem}</p>;
  if (!traces) return null;
  return (
    <>
      {traces.map((t) => (
        <button key={t.traceId} className="-mx-2 block w-[calc(100%+1rem)] border-b px-2 py-2.5 text-left hover:bg-foreground/[0.03]" onClick={() => go(owner, repo, t.traceId)}>
          <span className="block truncate font-medium">{t.title ?? `Trace ${t.traceId}`}</span>
          <span className={`block text-meta ${MUTED}`}>
            {t.uploaders.map((u) => nameOf(host.people, u)).join(", ")} · {t.agents.join(", ")} · {t.sessions} {t.sessions === 1 ? "session" : "sessions"}
            {t.commits.length > 0 && <span className="font-mono"> · {t.commits.map((c) => c.slice(0, 7)).join(" ")}</span>} · {when(t.committedAt)}
          </span>
        </button>
      ))}
      {!traces.length && <p className={`pt-6 ${MUTED}`}>No traces of {owner}/{repo} here.</p>}
    </>
  );
}

/** A trace's document, built here from its sessions (each read on its own: a request through appOS carries 1 MB). */
async function traceOf(worker: LiveWorker, owner: string, repo: string, traceId: string): Promise<TraceDocument> {
  const { names } = await read<{ names: string[] }>(worker, `/repos/${owner}/${repo}/traces/${traceId}`);
  const sessions = await Promise.all(
    names.map(async (name) => {
      const res = await worker.fetch(`api/repos/${owner}/${repo}/traces/${traceId}/sessions/${encodeURIComponent(name)}`);
      if (!res.ok) throw new Error(`The host answered ${res.status} for ${name}.`);
      return JSON.parse((await gunzip(new Uint8Array(await res.arrayBuffer())))!) as StoredTrace;
    }),
  );
  const latest = sessions.map((s) => ("retractedAt" in s ? (s.retractedAt as string) : s.uploadedAt)).sort().at(-1) ?? new Date().toISOString();
  return traceDocument({ owner, repo }, traceId, sessions, new Date(latest));
}

function Trace({ worker, host, owner, repo, trace }: { worker: LiveWorker; host: HostSummary; owner: string; repo: string; trace: string }) {
  const [html, setHtml] = useState<string>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    setHtml(undefined);
    traceOf(worker, owner, repo, trace).then(
      (doc) => (doc.sessions.length ? setHtml(tracePageHtml(owner, repo, doc, host.people)) : setProblem("Its author retracted this trace.")),
      (e) => setProblem(errorText(e)),
    );
  }, [worker, host, owner, repo, trace]);
  if (problem) return <p className="mx-auto max-w-3xl px-gutter py-6 text-destructive">{problem}</p>;
  // allow-popups: links out (GitHub) open in a tab. No allow-same-origin: the page runs apart from the app.
  return html ? <iframe title={`Trace ${trace}`} className="block h-full w-full border-0" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcDoc={html} /> : null;
}

/** A file's address, not the stand-in (appos:file:…) of a file that has none yet. */
const real = (address: string | undefined) => (address && /^https?:\/\//.test(address) ? address : undefined);

/** The file's address, the host URL the CLI asks for: its own entry when it is the person's only host, else the one opened last. */
async function addressOf(): Promise<string | undefined> {
  try {
    const mine = await appos.files.list();
    if (mine.length === 1) return real(mine[0]!.address);
    return real((await appos.files.recent({ limit: 1 }))[0]?.address);
  } catch {
    return undefined;
  }
}

function Host({ worker }: { worker: LiveWorker }) {
  usePlace();
  const { owner, repo, trace } = place();
  const [host, setHost] = useState<HostSummary>();
  const [address, setAddress] = useState<string>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    hostOf(worker).then(setHost, (e) => setProblem(errorText(e)));
    void addressOf().then(setAddress);
  }, [worker, owner, repo]);
  return (
    <div className="flex h-dvh flex-col text-body">
      <header className="flex h-bar shrink-0 items-center gap-2 border-b bg-background px-gutter">
        <button className="text-title" onClick={() => go()}>
          TraceHub
        </button>
        {owner && repo && (
          <>
            <span className={MUTED}>/</span>
            <button className={trace ? MUTED : ""} onClick={() => go(owner, repo)}>
              {owner}/{repo}
            </button>
          </>
        )}
        {trace && (
          <>
            <span className={MUTED}>/</span>
            <span className="font-mono text-meta">{trace}</span>
            <a className={`ml-auto text-meta ${MUTED}`} href={`https://github.com/${owner}/${repo}`} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </>
        )}
      </header>
      {problem ? (
        <p className="mx-auto max-w-3xl px-gutter py-6 text-destructive">{problem}</p>
      ) : !host ? null : owner && repo && trace ? (
        <main className="min-h-0 flex-1">
          <Trace worker={worker} host={host} owner={owner} repo={repo} trace={trace} />
        </main>
      ) : (
        <main className="mx-auto w-full max-w-3xl flex-1 overflow-auto px-gutter">
          {owner && repo ? <Traces worker={worker} host={host} owner={owner} repo={repo} /> : <Repos host={host} {...(address ? { address } : {})} />}
        </main>
      )}
    </div>
  );
}

function Start({ problem }: { problem: string }) {
  return (
    <div className="mx-auto max-w-3xl px-gutter py-10 text-body">
      <h1 className="text-title">TraceHub</h1>
      <p className={`py-3 ${MUTED}`}>{problem}</p>
      <Button variant="secondary" onClick={() => void appos.newLiveFile()}>
        New TraceHub host
      </Button>
    </div>
  );
}

/** The file appOS opened the app on, or one the person picks. */
async function start(): Promise<{ worker?: LiveWorker; problem?: string }> {
  let id: string | undefined;
  try {
    id = (await appos.liveFile())?.actor ?? (await appos.files.open({ kind: "Host" }))?.ids[0];
  } catch (e) {
    return { problem: `Open TraceHub from appOS. (${errorText(e)})` };
  }
  if (!id) return { problem: "Each TraceHub host is a file in appOS, on a server: make one, or open one shared with you." };
  try {
    return { worker: await appos.liveWorkers.open(id) };
  } catch (e) {
    return { problem: errorText(e) };
  }
}

void start().then((s) => createRoot(document.getElementById("root")!).render(s.worker ? <Host worker={s.worker} /> : <Start problem={s.problem ?? ""} />));
