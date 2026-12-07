// One session, read as ATIF: its raw files fetched as the file keeps them (zstd frames), decompressed, and converted by
// packages/atif. The session's own log and its small parts (sub-agents' metadata, tools' saved outputs) load first;
// a sub-agent's log loads when its action is opened, converted on its own. Thin on purpose: atif-ui replaces it, so
// everything here reads the ATIF document and nothing reads the raw files.
import { converters, type Action, type AtifTrajectoriesDocument, type ContentPart, type OutputContentPart, type Step, type TrajectoryWithSteps } from "atif";
import { CloudError, type LiveWorker } from "appos-client";
import { cn } from "appos-ui";
import { decompress } from "fzstd";
import { ChevronRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Part, Session } from "../backend/src/store";
import { agentName, projectOf, size, took, tokens, when } from "./words";

/** Steps drawn at a time, and the characters of one text before it folds. */
const PAGE = 200;
const FOLD = 4000;
const decoder = new TextDecoder();

async function fetchJson<T>(worker: LiveWorker, path: string): Promise<T> {
  const res = await worker.fetch(path);
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message ?? `${res.status}`);
  return (await res.json()) as T;
}

/** One raw file's text: its blob's frames, decompressed. */
async function raw(worker: LiveWorker, part: Part): Promise<string> {
  const res = await worker.fetch(`/api/raw/${part.key}`);
  if (!res.ok) throw new Error(`${part.path}: ${res.status}`);
  return decoder.decode(decompress(new Uint8Array(await res.arrayBuffer())));
}

const errorText = (e: unknown) => (e instanceof CloudError || e instanceof Error ? e.message : String(e));

/** What the page needs to read a session: its parts, and a fetch of any set of them as the converter's input. */
interface Loaded {
  parts: Part[];
  doc: AtifTrajectoriesDocument;
  /** The texts fetched so far, by path; a sub-agent converts with these plus its own log. */
  texts: Map<string, string>;
}

export function SessionPage({ worker, session }: { worker: LiveWorker; session: Session }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let live = true;
    void (async () => {
      const q = new URLSearchParams({ machine: session.machine, agent: session.agent, session: session.session });
      const { files: parts } = await fetchJson<{ files: Part[] }>(worker, `/api/session?${q}`);
      const converter = converters[session.agent];
      if (!converter) throw new Error(`Tracelake has no converter for ${session.agent}.`);
      // The main log and every part that isn't another log or a database; sub-agents' logs wait until opened.
      const first = parts.filter((p) => {
        const role = converter.roleOf(p.path);
        return role && (role.role === "main" || (!role.log && !/\.db(-wal)?$/.test(p.path)));
      });
      const texts = new Map<string, string>();
      for (let i = 0; i < first.length; i += 8) {
        const batch = first.slice(i, i + 8);
        (await Promise.all(batch.map((p) => raw(worker, p)))).forEach((t, j) => texts.set(batch[j]!.path, t));
      }
      const doc = converter.convert(texts);
      if (live) setLoaded({ parts, doc, texts });
    })().catch((e) => live && setProblem(errorText(e)));
    return () => {
      live = false;
    };
  }, [worker, session.machine, session.agent, session.session]);

  const main = loaded?.doc.trajectories.find((t) => t.trajectory.parent_trajectory_id === undefined) ?? loaded?.doc.trajectories[0];
  const fm = loaded?.doc.sessions?.[0]?.session.final_metrics;
  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-col gap-1 py-5">
        <h2 className="text-title">{session.title ?? session.session}</h2>
        <p className="flex flex-wrap gap-x-3 text-meta text-muted-foreground">
          <span>{[projectOf(session), agentName(session.agent), session.machine].filter(Boolean).join(" · ")}</span>
          {session.first && <span>{when(session.first)}</span>}
          {session.model && <span>{session.model}</span>}
          <span>{`${size(session.bytes)} in ${session.files} files`}</span>
          <span title="The session's own log and its sub-agents' together">{`${tokens(session.input)} in, ${tokens(session.output)} out`}</span>
          {fm?.total_cost_usd !== undefined && <span>{`$${fm.total_cost_usd.toFixed(2)}`}</span>}
          {fm?.total_duration_ms !== undefined && <span>{took(fm.total_duration_ms)}</span>}
        </p>
        {session.cwd && <p className="truncate font-mono text-meta text-muted-foreground">{session.cwd}</p>}
      </div>
      {problem ? <p className="py-10 text-center text-destructive">{problem}</p> : !loaded ? <p className="py-10 text-center text-muted-foreground">Reading the session…</p> : main ? <Trajectory t={main} ctx={{ worker, loaded, agent: session.agent }} /> : <p className="py-10 text-center text-muted-foreground">Nothing in this session yet.</p>}
    </div>
  );
}

interface Ctx {
  worker: LiveWorker;
  loaded: Loaded;
  agent: string;
}

function Trajectory({ t, ctx }: { t: TrajectoryWithSteps; ctx: Ctx }) {
  const [shown, setShown] = useState(PAGE);
  if (!t.steps.length) return <p className="py-3 text-meta text-muted-foreground">No steps.</p>;
  return (
    <ol className="flex flex-col">
      {t.steps.slice(0, shown).map((s) => (
        <StepView key={s.step_id} step={s} t={t} ctx={ctx} />
      ))}
      {t.steps.length > shown && (
        <li>
          <button type="button" className="my-3 rounded-control px-2 py-1 text-meta text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground" onClick={() => setShown(shown + PAGE)}>
            {`Show ${Math.min(PAGE, t.steps.length - shown)} more of ${t.steps.length} steps`}
          </button>
        </li>
      )}
    </ol>
  );
}

const SOURCE: Record<Step["source"], string> = { user: "You", agent: "Agent", system: "System" };

function StepView({ step, t, ctx }: { step: Step; t: TrajectoryWithSteps; ctx: Ctx }) {
  if (step.compaction) {
    return (
      <li className="my-3 flex flex-col gap-1 border-y border-dashed py-2 text-meta text-muted-foreground">
        <span>{`Context compacted${step.compaction.trigger ? ` (${step.compaction.trigger})` : ""}${step.compaction.tokens_before ? `, ${tokens(step.compaction.tokens_before)} tokens before` : ""}`}</span>
        {step.compaction.summary && <Fold label="Summary" text={step.compaction.summary} />}
      </li>
    );
  }
  const actions = new Map((step.actions ?? []).map((a) => [a.action_id, a]));
  const placed = new Set((step.content ?? []).filter((c) => c.type === "action").map((c) => c.action_id));
  const m = step.metrics;
  const model = step.model?.name && step.model.name !== t.trajectory.agent?.model?.name ? step.model.name : undefined;
  return (
    <li className="flex flex-col gap-1.5 border-b border-foreground/[0.06] py-3">
      <div className="flex flex-wrap items-baseline gap-x-2 text-meta text-muted-foreground">
        <span className={cn("font-medium", step.source === "user" ? "text-foreground" : step.source === "system" && "opacity-70")}>{SOURCE[step.source]}</span>
        {step.start_time && <span>{when(step.start_time)}</span>}
        {model && <span>{model}</span>}
        {m?.duration_ms !== undefined && <span>{took(m.duration_ms)}</span>}
        {m && (m.input_tokens !== undefined || m.output_tokens !== undefined) && (
          <span title={`${m.input_tokens ?? 0} in (${m.cache_read_tokens ?? 0} cache read, ${m.cache_write_tokens ?? 0} cache write), ${m.output_tokens ?? 0} out`}>{`${tokens(m.input_tokens ?? 0)} in, ${tokens(m.output_tokens ?? 0)} out`}</span>
        )}
        {step.stop_reason && step.stop_reason !== "tools" && step.stop_reason !== "completed" && <span className="text-destructive">{step.stop_reason}</span>}
      </div>
      {step.error?.message && <p className="text-destructive">{step.error.message}</p>}
      {(step.content ?? []).map((c, i) => (c.type === "action" ? actions.has(c.action_id!) && <ActionView key={i} action={actions.get(c.action_id!)!} ctx={ctx} /> : <PartView key={i} part={c} system={step.source === "system"} />))}
      {(step.actions ?? [])
        .filter((a) => !placed.has(a.action_id))
        .map((a) => (
          <ActionView key={a.action_id} action={a} ctx={ctx} />
        ))}
    </li>
  );
}

function PartView({ part, system }: { part: ContentPart | OutputContentPart; system?: boolean }) {
  if (part.type === "text") return <Text text={part.text ?? ""} className={system ? "text-muted-foreground" : undefined} />;
  if (part.type === "reasoning") return part.reasoning?.text ? <Fold label="Thinking" text={part.reasoning.text} /> : <p className="text-meta text-muted-foreground">Thinking (hidden)</p>;
  if (part.type === "image" && part.source?.uri?.startsWith("data:image/")) return <img src={part.source.uri} alt="" className="max-h-80 max-w-full self-start rounded-md border" />;
  if (part.source) return <p className="text-meta text-muted-foreground">{`${part.type}: ${part.source.filename ?? part.source.media_type}`}</p>;
  if (part.data) return <Fold label={part.type} text={JSON.stringify(part.data, null, 2)} mono />;
  return null;
}

/** What an action did, in a few words: its canonical form when it has one, else its name. */
function summaryOf(a: Action): string {
  const c = a.canonical;
  const v =
    c?.shell_command?.command ??
    c?.file_read?.path ??
    c?.file_write?.path ??
    c?.file_search?.query ??
    c?.file_list?.glob_pattern ??
    c?.search?.query ??
    c?.web_fetch?.url ??
    c?.skill_activate?.skill_name ??
    c?.elicitation?.question ??
    c?.subagent?.prompt ??
    (c?.mcp ? `${c.mcp.server_name} · ${c.mcp.tool_name}` : undefined);
  return v ? v.split("\n")[0]! : "";
}

function ActionView({ action, ctx }: { action: Action; ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  const span = action.start_time && action.end_time ? Date.parse(action.end_time) - Date.parse(action.start_time) : undefined;
  const sub = action.canonical?.subagent;
  return (
    <div className={cn("rounded-md border text-meta", action.errored && "border-destructive/40")}>
      <button type="button" className="flex w-full min-w-0 items-center gap-2 px-2.5 py-1.5 text-left hover:bg-foreground/[0.03]" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
        <span className="shrink-0 font-medium">{action.name ?? action.canonical?.type ?? "action"}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">{summaryOf(action)}</span>
        {action.errored && <span className="shrink-0 text-destructive">error</span>}
        {span !== undefined && Number.isFinite(span) && <span className="shrink-0 text-muted-foreground tabular-nums">{took(span)}</span>}
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t px-2.5 py-2">
          {action.arguments && <Fold label="Input" text={JSON.stringify(action.arguments, null, 2)} mono open />}
          {action.error?.message && !action.output?.length && <p className="text-destructive">{action.error.message}</p>}
          {action.output?.length ? (
            <div className="flex flex-col gap-1.5">
              <span className={action.errored ? "text-destructive" : "text-muted-foreground"}>{action.errored ? "Output (failed)" : "Output"}</span>
              {action.output.map((p, i) => (p.type === "text" ? <Text key={i} text={p.text ?? ""} mono /> : <PartView key={i} part={p} />))}
            </div>
          ) : (
            !action.end_time && <p className="text-muted-foreground">No output.</p>
          )}
          {sub?.trajectory_id && <SubAgent id={sub.trajectory_id} ctx={ctx} />}
        </div>
      )}
    </div>
  );
}

/** A sub-agent's trajectory, converted from its own log when first opened. */
function SubAgent({ id, ctx }: { id: string; ctx: Ctx }) {
  const [t, setT] = useState<TrajectoryWithSteps | null>();
  const [problem, setProblem] = useState<string>();
  const log = ctx.loaded.parts.find((p) => p.path.endsWith(`/agent-${id}.jsonl`) && converters[ctx.agent]?.roleOf(p.path)?.log);
  const load = async () => {
    setT(null);
    try {
      const files = new Map(ctx.loaded.texts);
      for (const [path] of files) if (converters[ctx.agent]!.roleOf(path)?.role === "main") files.delete(path);
      files.set(log!.path, await raw(ctx.worker, log!));
      setT(converters[ctx.agent]!.convert(files).trajectories.find((x) => x.trajectory_id === id) ?? undefined);
    } catch (e) {
      setProblem(errorText(e));
      setT(undefined);
    }
  };
  if (!log) return <p className="text-muted-foreground">{`Sub-agent ${id}: its log isn't in Tracelake.`}</p>;
  if (problem) return <p className="text-destructive">{problem}</p>;
  if (t === undefined)
    return (
      <button type="button" className="self-start rounded-control border px-2 py-1 hover:bg-foreground/[0.05]" onClick={() => void load()}>
        {`Open sub-agent (${size(log.size)})`}
      </button>
    );
  if (t === null) return <p className="text-muted-foreground">Reading the sub-agent…</p>;
  return (
    <div className="border-l-2 pl-3">
      <p className="text-muted-foreground">{[t.trajectory.agent?.role, t.trajectory.agent?.model?.name, `${t.steps.length} steps`, t.trajectory.final_metrics?.total_duration_ms !== undefined && took(t.trajectory.final_metrics.total_duration_ms)].filter(Boolean).join(" · ")}</p>
      <Trajectory t={t} ctx={ctx} />
    </div>
  );
}

function Text({ text, mono, className }: { text: string; mono?: boolean; className?: string }) {
  const [all, setAll] = useState(false);
  const long = text.length > FOLD;
  return (
    <div className={cn("min-w-0", className)}>
      <p className={cn("whitespace-pre-wrap break-words", mono && "max-h-[32rem] overflow-auto rounded-md bg-foreground/[0.04] p-2 font-mono text-meta")}>{long && !all ? `${text.slice(0, FOLD)}…` : text}</p>
      {long && (
        <button type="button" className="text-meta text-muted-foreground hover:text-foreground" onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show all ${text.length.toLocaleString("en")} characters`}
        </button>
      )}
    </div>
  );
}

function Fold({ label, text, mono, open }: { label: ReactNode; text: string; mono?: boolean; open?: boolean }) {
  return (
    <details open={open} className="group text-meta">
      <summary className="cursor-pointer list-none text-muted-foreground hover:text-foreground">
        <ChevronRight aria-hidden className="mr-1 inline size-3.5 transition-transform group-open:rotate-90" />
        {label}
      </summary>
      <div className="mt-1 pl-4">
        <Text text={text} mono={mono} className={mono ? undefined : "text-muted-foreground"} />
      </div>
    </details>
  );
}
