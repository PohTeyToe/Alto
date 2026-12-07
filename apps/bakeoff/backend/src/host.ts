// Bakeoff's Statewire host: the file's state for the page, its commands, and its MCP server for runners and agents,
// all one instance, served by appos-statewire's statewireFile (bakeoffHost). The runs live in the file's SQLite (Store).
//
//   State      { runs: Run[], agents: Agent[] }      newest first: each run's row (store.ts); the agents the runners
//                                                    heard from lately run (each says its own at every claim)
//   Documents  ["<run id>"] (keyed, protocol "default")   a run's Detail: its output, files, commits and trace. The page asks
//              for one with open(id); it follows that run's changes from then on, for as long as it stays attached.
//   Tools      list {}                               anyone on the file: the runs
//              get { id }                            anyone: one run with its output, files and commits
//              start { prompt, agent?, model?, effort? }   owner, editor: queues a run; answers its id
//              play { id }                           owner, editor: a finished run's convert run, queued now if it
//                                                    has none that hasn't failed; answers its id
//              claim { runner, agents, kinds? }      owner, editor (a runner): the oldest queued run for its agents
//                                                    and kinds (build unless it says convert too), now running
//                                                    there, or none; the runs it left running fail first
//              log { id, entries, model? }           the runner: the agent's output, as it comes: what it said, its
//                                                    tool calls and their results, and notes; and the model the
//                                                    agent says it runs on
//              add_files { id, files, removed? }     the runner: the run's files that are new or changed, and the
//                                                    paths gone, since its last send, in batches under 1 MB: while
//                                                    it runs, the working tree so far; at its end, its last commit
//              add_trace { id, parts }               the runner: the agent's own session files as they grow, each
//                                                    part { path, at, text } the text at character `at` of that
//                                                    file (0 starts it over), in batches under 1 MB
//              add_app { id, part, data, app? }      the runner: a convert run's signed bundle, base64, part by part
//                                                    (the first replaces, each next appends); with the last, app
//                                                    { name, did }: the run's app, which its page can play
//              finish { id, status, commits, error? }   the runner: the run ends
//              copy { id, run?, commits?, log?, files?, trace?, app?, end? }   the owner: a run of another file
//                                                    of theirs, as it was there, in pieces under 1 MB: first the run
//                                                    (its id, times and commits), then its output, files, trace and app's
//                                                    bundle, then end; how a file's runs move to a file on another host
//              wait_for_events { names?, cursor? }   statewire's: waits for `queued`, a new run
//              (and the event queued, which a runner follows on events/stream)
//
// A runner (runner/runner.ts) is an agent on the file like any other, signed in as its owner: it waits for `queued`,
// claims a run, runs the agent in a container, and sends what came of it.
import { resource } from "@assistant-ui/tap";
import { statewireFile, type AppOSClaims, type FileEvents } from "appos-statewire/server";
import { StatewireReject, getStateHost, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { useEffect, useState } from "react";
import { useMcpEvent, useMcpServer, waitForEvents } from "statewire/mcp";
import { tool } from "toolport";
import { AGENTS, EFFORTS, KINDS, LIMITS, MODELS, appKey, convertPrompt, defaultModel, isAgent, isEffort, isModel, type Agent, type Commit, type Detail, type Entry, type File, type Kind, type Run, type Store, type TraceChunk, type TracePart } from "./store";

/** runs: newest first. agents: what the runners heard from lately run (the page offers only those). */
export type State = { runs: Run[]; agents: Agent[] };
export type Commands = {
  start(prompt: string, agent?: Agent, model?: string, effort?: string): { id: number };
  open(id: number): Record<string, never>;
  play(id: number): { id: number };
  claim(runner: string, agents: Agent[], kinds?: Kind[]): { run: Run | null };
  addApp(id: number, part: number, data: string, app?: { name: string; did: string }): { size: number };
  log(id: number, entries: Omit<Entry, "at">[], model?: string): { entries: number };
  addFiles(id: number, files: File[], removed?: string[]): { files: number };
  addTrace(id: number, parts: TracePart[]): { chars: number };
  finish(id: number, status: "done" | "failed", commits: Commit[], error?: string): Run;
  copy(id: number, piece: Piece): { run: Run };
};

/**
 * A piece of a run copied from another file (copy): the run itself first (as `get` answers it there, with its
 * commits), then any of its output (each entry with its time), its files and its app's bundle (base64, part by part),
 * then end.
 */
export type Piece = { run?: Run; commits?: Commit[]; log?: Entry[]; files?: File[]; trace?: TraceChunk[]; app?: { part: number; data: string }; end?: boolean };

/** The protocol a run's Detail document is keyed under: Statewire's default, the one the page attaches with. */
export const DETAIL_PROTOCOL = "default";

/** The LiveWorker's blob storage (env.appos.blobs), as far as the host uses it. */
export interface Blobs {
  put(key: string, bytes: Uint8Array, options?: { type?: string; append?: boolean }): Promise<{ size: number }>;
}

/** The file as the host reads and writes it. Bakeoff (index.ts) gives it. */
export interface BakeoffFile {
  runs: Store;
  events: FileEvents;
  /** Where convert runs' bundles go; undefined on a host without blob storage. */
  blobs(): Blobs | undefined;
}

const canWrite = (ctx: StatewireHost.Ctx) => {
  const { roles } = ctx.caller.claims as AppOSClaims;
  return roles.includes("owner") || roles.includes("editor");
};

const reject = (message: string, code: string): never => {
  throw new StatewireReject(message, { code });
};
const writer = (ctx: StatewireHost.Ctx, what: string) => canWrite(ctx) || reject(`Only the file's owner and editors ${what}.`, "forbidden");
const owner = (ctx: StatewireHost.Ctx, what: string) => (ctx.caller.claims as AppOSClaims).roles.includes("owner") || reject(`Only the file's owner ${what}.`, "forbidden");
const whole = (value: unknown, what: string) => (Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : reject(`${what} is a whole number.`, "bad-run"));
const DID_KEY = /^did:key:z[1-9A-HJ-NP-Za-km-z]{1,100}$/;
const text = (value: unknown, max: number, what: string) =>
  typeof value === "string" && [...value].length <= max ? value : reject(`${what} is text of at most ${max} characters.`, "bad-text");
/** A relative path with no way out of where it is. */
const relativePath = (p: unknown, where: string, code: string) => {
  text(p, LIMITS.path, "A path");
  if (!p || (p as string).startsWith("/") || (p as string).split("/").includes("..")) reject(`${JSON.stringify(p)} isn't a path in ${where}.`, code);
  return p as string;
};

const RUN = {
  type: "object",
  properties: {
    id: { type: "integer" },
    prompt: { type: "string" },
    agent: { type: "string", enum: Object.keys(AGENTS) },
    model: { type: "string" },
    effort: { type: "string" },
    status: { type: "string", enum: ["queued", "running", "done", "failed"] },
    created: { type: "integer" },
    started: { type: "integer" },
    finished: { type: "integer" },
    runner: { type: "string" },
    error: { type: "string" },
    files: { type: "integer" },
    lines: { type: "integer" },
    from: { type: "integer" },
    app: { type: "object", properties: { name: { type: "string" }, did: { type: "string" }, size: { type: "integer" } } },
  },
  required: ["id", "prompt", "agent", "status", "created", "files", "lines"],
} as const;

const BakeoffHost = resource((file: BakeoffFile) => {
  const [state] = useStatewireState<State>(() => ({ runs: file.runs.all(), agents: file.runs.agents() }));
  /** The runs whose Detail is mounted (someone opened them), kept in step with the file as the runner reports. */
  const [mounted] = useState(() => new Map<number, Detail>());
  const queued = useMcpEvent({ description: "A new run, queued for a runner.", payload: RUN });
  const { emit } = queued;
  useEffect(() => file.events.attach({ queued: emit }), [file, emit]);

  const runOf = (id: unknown) => (Number.isSafeInteger(id) && file.runs.get(id as number)) || reject("No such run.", "not-found");
  const running = (id: unknown) => {
    const run = runOf(id);
    return run.status === "running" ? run : reject(`Run ${run.id} is ${run.status}, not running.`, "not-running");
  };
  const show = (run: Run) => {
    const i = state.runs.findIndex((r) => r.id === run.id);
    if (i >= 0) state.runs.splice(i, 1, run);
    else state.runs.unshift(run);
  };
  const remount = (id: number, detail: Detail) => {
    mounted.set(id, detail);
    getStateHost(state)!.mount(DETAIL_PROTOCOL, detail, { key: [String(id)] });
  };

  /** Output for run `id`, checked, within what a run keeps. */
  const cleanEntries = (id: number, entries: unknown): Omit<Entry, "at">[] => {
    if (!Array.isArray(entries)) reject("entries is a list.", "bad-entries");
    const clean = (entries as Entry[]).map((e): Omit<Entry, "at"> => ({
      kind: e && KINDS.includes(e.kind) ? e.kind : reject(`An entry's kind is ${KINDS.join(", ")}.`, "bad-entries"),
      text: text(e.text, LIMITS.entry, "An entry"),
      ...(e.call !== undefined && { call: text(e.call, LIMITS.call, "A call's id") }),
      ...(e.error === true && { error: true as const }),
      ...(e.title !== undefined && { title: text(e.title, LIMITS.title, "A tool call's title") }),
    }));
    if (file.runs.entries(id) + clean.length > LIMITS.entries) reject(`A run keeps at most ${LIMITS.entries} entries of output.`, "full");
    return clean;
  };

  /** Files for run `id` and the paths it loses, checked, within what a run keeps; answers how many it then has. */
  const putFiles = (id: number, files: unknown, removed: unknown = []): number => {
    if (!Array.isArray(files)) reject("files is a list.", "bad-files");
    if (!Array.isArray(removed) || removed.length > LIMITS.files) reject(`removed is a list of at most ${LIMITS.files} paths.`, "bad-files");
    const path = (p: unknown) => relativePath(p, "the repository", "bad-files");
    for (const p of removed as unknown[]) path(p);
    const clean = (files as File[]).map((f): File => {
      if (!f || typeof f !== "object") return reject("A file is { path, size, lines, text? | skipped? }.", "bad-files");
      path(f.path);
      if (!Number.isSafeInteger(f.size) || f.size < 0 || !Number.isSafeInteger(f.lines) || f.lines < 0) reject("A file's size and lines are whole numbers.", "bad-files");
      if (f.text !== undefined) return { path: f.path, size: f.size, lines: f.lines, text: text(f.text, LIMITS.fileText, "A file's text") };
      if (f.skipped !== "binary" && f.skipped !== "too-large") reject("A file without text says why: skipped is binary or too-large.", "bad-files");
      return { path: f.path, size: f.size, lines: f.lines, skipped: f.skipped };
    });
    // What stays: the run's other files, those not replaced or removed.
    const totals = file.runs.fileTotals(id, [...clean.map((f) => f.path), ...(removed as string[])]);
    if (totals.files + clean.length > LIMITS.files) reject(`A run keeps at most ${LIMITS.files} files.`, "full");
    if (totals.chars + clean.reduce((n, f) => n + (f.text?.length ?? 0), 0) > LIMITS.runText) reject(`A run keeps at most ${LIMITS.runText} characters of files.`, "full");
    file.runs.putFiles(id, clean, removed as string[]);
    return totals.files + clean.length;
  };

  /** A trace's pieces, checked: each a path in the agent's store and text within a piece's size. */
  const cleanChunks = (chunks: unknown): TraceChunk[] => {
    if (!Array.isArray(chunks)) reject("A trace is a list of parts.", "bad-trace");
    return (chunks as TraceChunk[]).map((c) => {
      if (!c || typeof c !== "object") return reject("A trace part is { path, at, text }.", "bad-trace");
      return { path: relativePath(c.path, "the agent's store", "bad-trace"), text: text(c.text, LIMITS.traceChunk, "A trace part") };
    });
  };
  /** Room for `more` characters of trace in run `id`, past `held` of it (what stays). */
  const traceRoom = (held: number, more: number) => held + more <= LIMITS.trace || reject(`A run keeps at most ${LIMITS.trace} characters of trace.`, "full");

  /**
   * Parts of run `id`'s trace files: each at the character its file holds (appended), at 0 (the file starts over), or
   * one this file has already (a resend after a lost answer: skipped). Answers the pieces added and the paths started over.
   */
  const putTrace = (id: number, parts: unknown): { added: TraceChunk[]; replaced: string[] } => {
    const chunks = cleanChunks(parts);
    const held = new Map<string, number>();
    const added: TraceChunk[] = [];
    const replaced: string[] = [];
    let total = file.runs.traceChars(id);
    for (const [i, c] of chunks.entries()) {
      const at = whole((parts as TracePart[])[i]!.at, "A trace part's at");
      const has = held.get(c.path) ?? file.runs.traceChars(id, c.path);
      if (at === 0) {
        if (has) replaced.push(c.path);
        total -= has;
        added.splice(0, added.length, ...added.filter((a) => a.path !== c.path));
      } else if (at + c.text.length <= has) continue;
      else if (at !== has) reject(`${c.path} holds ${has} characters, so a part goes at ${has}, not ${at}.`, "bad-offset");
      traceRoom(total, c.text.length);
      total += c.text.length;
      held.set(c.path, (at === 0 ? 0 : has) + c.text.length);
      added.push(c);
    }
    file.runs.addTrace(id, added, replaced);
    return { added, replaced };
  };

  /** A part of run `id`'s app bundle, base64: the first replaces, each next appends. Answers its size so far. */
  const putApp = async (id: number, part: unknown, data: unknown): Promise<number> => {
    if (!Number.isSafeInteger(part) || (part as number) < 0 || (part as number) > LIMITS.app / ((LIMITS.appPart * 3) / 4)) reject("part counts from 0.", "bad-part");
    if (typeof data !== "string" || data.length > LIMITS.appPart || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) reject(`data is base64 of at most ${LIMITS.appPart} characters.`, "bad-part");
    const blobs = file.blobs() ?? reject("This host keeps no files for apps.", "no-blobs");
    const bytes = Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0));
    const { size } = await blobs.put(appKey(id), bytes, { type: "application/octet-stream", append: (part as number) > 0 });
    if (size > LIMITS.app) reject(`An app is at most ${LIMITS.app} bytes.`, "too-big");
    return size;
  };

  const cleanCommits = (commits: unknown): Commit[] => {
    if (!Array.isArray(commits) || commits.length > LIMITS.commits) reject(`commits is a list of at most ${LIMITS.commits}.`, "bad-commits");
    return (commits as Commit[]).map((c) => ({
      sha: typeof c?.sha === "string" && /^[0-9a-f]{7,64}$/.test(c.sha) ? c.sha : reject("A commit's sha is hex.", "bad-commits"),
      subject: text(c.subject, LIMITS.subject, "A commit's subject"),
      by: c.by === "runner" ? ("runner" as const) : ("agent" as const),
    }));
  };

  /** A run as another file had it, checked: ended, with what a run may hold. */
  const copiedRun = (id: number, run: Run): Run => {
    if (!run || typeof run !== "object" || run.id !== id) reject("run is the run being copied, with its id.", "bad-run");
    if (file.runs.get(id)) reject(`This file has a run ${id} already.`, "exists");
    if (run.status !== "done" && run.status !== "failed") reject(`Run ${id} is ${String(run.status)}; only ended runs are copied.`, "not-ended");
    text(run.prompt, LIMITS.prompt, "A prompt");
    if (!isAgent(run.agent)) reject(`No agent ${String(run.agent)}. Bakeoff runs ${Object.keys(AGENTS).join(", ")}.`, "bad-agent");
    const app = run.app;
    if (app !== undefined && (typeof app !== "object" || !DID_KEY.test(String(app.did)))) reject("An app is { name, did (a did:key), size }.", "bad-app");
    return {
      id,
      prompt: run.prompt,
      agent: run.agent,
      ...(run.model !== undefined && { model: text(run.model, 100, "A model") }),
      ...(run.effort !== undefined && { effort: text(run.effort, 100, "An effort") }),
      status: run.status,
      created: whole(run.created, "created"),
      ...(run.started !== undefined && { started: whole(run.started, "started") }),
      ...(run.finished !== undefined && { finished: whole(run.finished, "finished") }),
      ...(run.runner !== undefined && { runner: text(run.runner, 100, "A runner's name") }),
      ...(run.error !== undefined && { error: text(run.error, LIMITS.error, "An error") }),
      files: whole(run.files, "files"),
      lines: whole(run.lines, "lines"),
      ...(run.from !== undefined && { from: whole(run.from, "from") }),
      ...(app !== undefined && { app: { name: text(app.name, 100, "An app's name"), did: app.did, size: whole(app.size, "An app's size") } }),
    };
  };

  const commands = useStatewireCommands({
    start(prompt: string, agent: Agent = "claude-code", model?: string, effort?: string) {
      writer(this, "start runs");
      text(prompt, LIMITS.prompt, "A prompt");
      if (!prompt.trim()) reject("Write a prompt.", "empty");
      if (!isAgent(agent)) reject(`No agent ${String(agent)}. Bakeoff runs ${Object.keys(AGENTS).join(", ")}.`, "bad-agent");
      if (model !== undefined && !isModel(agent, model)) reject(`No model ${String(model)} for ${AGENTS[agent]}: ${Object.keys(MODELS[agent]).join(", ")}.`, "bad-model");
      if (effort !== undefined && !isEffort(agent, effort)) reject(`No effort ${String(effort)} for ${AGENTS[agent]}: ${EFFORTS[agent].levels.join(", ")}.`, "bad-effort");
      const run = file.runs.add(prompt, agent, model ?? defaultModel(agent), effort ?? EFFORTS[agent].default);
      show(run);
      file.events.emit("queued", { ...run }, this.caller);
      return { id: run.id };
    },
    open(id: number) {
      const run = runOf(id);
      if (!mounted.has(run.id)) remount(run.id, file.runs.detail(run.id));
      this.attach.include(DETAIL_PROTOCOL, [String(run.id)]);
      return {};
    },
    play(id: number) {
      writer(this, "play runs");
      const run = runOf(id);
      if (run.from !== undefined) reject(`Run ${run.id} makes an app already; play it from its page.`, "convert");
      if (run.status !== "done") reject(`Run ${run.id} is ${run.status}; only a finished run can be played.`, "not-done");
      const made = file.runs.conversion(run.id);
      if (made) return { id: made.id };
      const queued = file.runs.add(convertPrompt(run), run.agent, defaultModel(run.agent), EFFORTS[run.agent].default, run.id);
      show(queued);
      file.events.emit("queued", { ...queued }, this.caller);
      return { id: queued.id };
    },
    claim(runner: string, agents: Agent[], kinds: Kind[] = ["build"]) {
      writer(this, "run runs");
      text(runner, 100, "A runner's name");
      if (!runner.trim()) reject("Name the runner.", "empty");
      if (!Array.isArray(agents) || !agents.every(isAgent)) reject(`agents is a list of ${Object.keys(AGENTS).join(", ")}.`, "bad-agent");
      if (!Array.isArray(kinds) || !kinds.every((k) => k === "build" || k === "convert")) reject("kinds is a list of build, convert.", "bad-kind");
      const { run, abandoned } = file.runs.claim(runner, agents, kinds);
      const now = file.runs.agents();
      if (now.join() !== state.agents.join()) state.agents.splice(0, state.agents.length, ...now);
      for (const r of abandoned) show(r);
      if (run) show(run);
      return { run: run ?? null };
    },
    log(id: number, entries: Omit<Entry, "at">[], model?: string) {
      writer(this, "report on runs");
      let run = running(id);
      const clean = cleanEntries(run.id, entries);
      if (model !== undefined && text(model, 100, "A model").trim() && model !== run.model) show((run = file.runs.setModel(run.id, model)));
      const added = file.runs.log(run.id, clean);
      const detail = mounted.get(run.id);
      if (detail) remount(run.id, { ...detail, log: [...detail.log, ...added] });
      return { entries: detail ? detail.log.length + added.length : file.runs.entries(run.id) };
    },
    addFiles(id: number, files: File[], removed: string[] = []) {
      writer(this, "report on runs");
      const run = running(id);
      const count = putFiles(run.id, files, removed);
      if (mounted.has(run.id)) remount(run.id, file.runs.detail(run.id));
      return { files: count };
    },
    addTrace(id: number, parts: TracePart[]) {
      writer(this, "report on runs");
      const run = running(id);
      const { added, replaced } = putTrace(run.id, parts);
      const detail = mounted.get(run.id);
      if (detail) remount(run.id, replaced.length ? file.runs.detail(run.id) : { ...detail, trace: [...detail.trace, ...added] });
      return { chars: file.runs.traceChars(run.id) };
    },
    async addApp(id: number, part: number, data: string, app?: { name: string; did: string }) {
      writer(this, "report on runs");
      const run = running(id);
      if (run.from === undefined) reject(`Run ${run.id} builds; only a convert run makes an app.`, "not-convert");
      if (app !== undefined) {
        text(app?.name, 100, "An app's name");
        if (typeof app.did !== "string" || !DID_KEY.test(app.did)) reject("An app's did is a did:key.", "bad-app");
      }
      const size = await putApp(run.id, part, data);
      if (app) show(file.runs.setApp(run.id, { name: app.name.trim() || "App", did: app.did, size }));
      return { size };
    },
    finish(id: number, status: "done" | "failed", commits: Commit[], error?: string) {
      writer(this, "report on runs");
      const run = running(id);
      if (status !== "done" && status !== "failed") reject("A run finishes done or failed.", "bad-status");
      const clean = cleanCommits(commits);
      if (error !== undefined) text(error, LIMITS.error, "An error");
      const done = file.runs.finish(run.id, status, clean, error);
      show(done);
      if (mounted.has(run.id)) remount(run.id, file.runs.detail(run.id));
      return done;
    },
    async copy(id: number, piece: Piece) {
      owner(this, "copies runs in");
      if (!Number.isSafeInteger(id) || id < 1) reject("id is a run's id.", "bad-run");
      if (!piece || typeof piece !== "object") reject("A piece is { run?, commits?, log?, files?, trace?, app?, end? }.", "bad-run");
      let run: Run;
      if (piece.run !== undefined) {
        run = file.runs.copyIn(copiedRun(id, piece.run), cleanCommits(piece.commits ?? []));
        show(run);
      } else {
        run = runOf(id);
        if (!file.runs.copying(run.id)) reject(`Run ${run.id} isn't being copied in.`, "not-copying");
      }
      if (piece.log !== undefined) {
        const entries = cleanEntries(run.id, piece.log);
        file.runs.append(
          run.id,
          entries.map((e, i) => ({ ...e, at: whole(piece.log![i]!.at, "An entry's at") })),
        );
      }
      if (piece.files !== undefined) putFiles(run.id, piece.files);
      if (piece.trace !== undefined) {
        const chunks = cleanChunks(piece.trace);
        traceRoom(file.runs.traceChars(run.id), chunks.reduce((n, c) => n + c.text.length, 0));
        file.runs.addTrace(run.id, chunks);
      }
      if (piece.app !== undefined) {
        if (!run.app) reject(`Run ${run.id} has no app.`, "no-app");
        await putApp(run.id, piece.app?.part, piece.app?.data);
      }
      if (piece.end === true) show((run = file.runs.endCopy(run.id)));
      if (mounted.has(run.id)) remount(run.id, file.runs.detail(run.id));
      return { run };
    },
  });

  const mcp = useMcpServer(
    { state, commands },
    {
      name: "bakeoff",
      instructions:
        "Bakeoff runs coding agents on prompts, each in a fresh empty repository, and keeps what each built. start queues a run; list and get read them; play makes a finished run's output an appOS app (a convert run). A runner waits for queued (wait_for_events), takes a run with claim, reports the agent's output with log, sends the repository's files with add_files, the agent's own session files with add_trace, a convert run's signed app with add_app, and ends the run with finish.",
      tools: {
        list: tool({
          description: "Every run, newest first, without output or files; and agents, the agents the file's runners run.",
          parameters: { type: "object", properties: {} },
          annotations: { readOnlyHint: true },
          execute: () => ({ runs: state.runs, agents: state.agents }),
        }),
        get: tool({
          description: "One run, with the agent's output, the repository's files at its end, its commits and its trace (the agent's own session files, in pieces: a file's text is its pieces in order).",
          parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
          annotations: { readOnlyHint: true },
          execute: ({ id }) => ({ run: runOf(id), ...file.runs.detail(id) }),
        }),
        start: tool({
          description: `Queues a run: the agent (claude-code if none) gets exactly this prompt (up to ${LIMITS.prompt} characters) in an empty repository, on the model and effort asked for (${(Object.keys(AGENTS) as Agent[]).map((a) => `${AGENTS[a]}: ${Object.keys(MODELS[a]).join(", ")}, ${defaultModel(a)} if none; effort ${EFFORTS[a].levels.join(", ")}, ${EFFORTS[a].default} if none`).join(". ")}). A runner takes it only if it runs that agent: list's agents says which do. Answers its id.`,
          parameters: {
            type: "object",
            properties: {
              prompt: { type: "string" },
              agent: { type: "string", enum: Object.keys(AGENTS) },
              model: { type: "string", enum: [...new Set(Object.values(MODELS).flatMap(Object.keys))] },
              effort: { type: "string", enum: [...new Set(Object.values(EFFORTS).flatMap((e) => e.levels))] },
            },
            required: ["prompt"],
          },
          execute: ({ prompt, agent, model, effort }, { commands }) => commands.start(prompt, agent as Agent | undefined, model, effort),
        }),
        play: tool({
          description: "Makes a finished run's output an app you can play: queues a convert run, in which an agent turns the output into an appOS app and the runner packs and signs it. Answers the convert run's id; a run that has one already (not failed) answers that one.",
          parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
          execute: ({ id }, { commands }) => commands.play(id),
        }),
        claim: tool({
          description: "For a runner: takes the oldest queued run for one of its agents and kinds, now running there, or answers run: null. The runs this runner left running fail first.",
          parameters: {
            type: "object",
            properties: {
              runner: { type: "string", description: "This runner's name, the same at every start." },
              agents: { type: "array", items: { type: "string", enum: Object.keys(AGENTS) } },
              kinds: { type: "array", items: { type: "string", enum: ["build", "convert"] }, description: "The kinds of run it runs: build (the default), and convert (a run with from: make that run's output an appOS app)." },
            },
            required: ["runner", "agents"],
          },
          execute: ({ runner, agents, kinds }, { commands }) => commands.claim(runner, agents as Agent[], kinds as Kind[] | undefined),
        }),
        add_app: tool({
          description: `For a runner: a running convert run's signed app bundle (.swbn), base64, in parts of at most ${LIMITS.appPart} characters, in order from part 0 (which replaces any before it). With the last part, app { name, did }.`,
          parameters: {
            type: "object",
            properties: {
              id: { type: "integer" },
              part: { type: "integer" },
              data: { type: "string" },
              app: { type: "object", properties: { name: { type: "string" }, did: { type: "string" } }, required: ["name", "did"] },
            },
            required: ["id", "part", "data"],
          },
          execute: ({ id, part, data, app }, { commands }) => commands.addApp(id, part, data, app as { name: string; did: string } | undefined),
        }),
        log: tool({
          description: `For a runner: appends the agent's output to a running run (each entry up to ${LIMITS.entry} characters), and with model, the model the agent says it runs on.`,
          parameters: {
            type: "object",
            properties: {
              id: { type: "integer" },
              entries: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    kind: { type: "string", enum: [...KINDS] },
                    text: { type: "string", description: "What the agent said; a tool's name, a space and its main argument; what a tool answered; or a note." },
                    call: { type: "string", description: "The agent's id for a tool call, on the call and on its result." },
                    error: { type: "boolean", description: "On a result: the tool failed." },
                    title: { type: "string", description: "On a tool call: its own summary of itself, such as Bash's description." },
                  },
                  required: ["kind", "text"],
                },
              },
              model: { type: "string" },
            },
            required: ["id", "entries"],
          },
          execute: ({ id, entries, model }, { commands }) => commands.log(id, entries as Omit<Entry, "at">[], model),
        }),
        add_files: tool({
          description: `For a runner: adds or replaces files of a running run's repository, and removes the paths in removed: while the agent works, its working tree so far; at its end, the repository at its last commit. A file has its text, or skipped (binary, or past ${LIMITS.fileText} characters). Send them in batches under 1 MB.`,
          parameters: {
            type: "object",
            properties: {
              id: { type: "integer" },
              files: {
                type: "array",
                items: {
                  type: "object",
                  properties: { path: { type: "string" }, size: { type: "integer" }, lines: { type: "integer" }, text: { type: "string" }, skipped: { type: "string", enum: ["binary", "too-large"] } },
                  required: ["path", "size", "lines"],
                },
              },
              removed: { type: "array", items: { type: "string" }, description: "Paths gone since the last send." },
            },
            required: ["id", "files"],
          },
          execute: ({ id, files, removed }, { commands }) => commands.addFiles(id, files as File[], removed as string[] | undefined),
        }),
        add_trace: tool({
          description: `For a runner: the agent's own session files as they grow (Claude Code's, by their path under ~/.claude/projects; Antigravity's, under ~/.gemini/antigravity-cli). Each part is text at character at of its file: at is what the file holds so far, to append, or 0 to start the file over; a part the file has already is skipped. Each part up to ${LIMITS.traceChunk} characters, ${LIMITS.trace} for the whole trace; send them in batches under 1 MB.`,
          parameters: {
            type: "object",
            properties: {
              id: { type: "integer" },
              parts: { type: "array", items: { type: "object", properties: { path: { type: "string" }, at: { type: "integer" }, text: { type: "string" } }, required: ["path", "at", "text"] } },
            },
            required: ["id", "parts"],
          },
          execute: ({ id, parts }, { commands }) => commands.addTrace(id, parts as TracePart[]),
        }),
        finish: tool({
          description: "For a runner: ends a running run, done or failed, with the repository's commits (the agent's, then the runner's of what was left uncommitted).",
          parameters: {
            type: "object",
            properties: {
              id: { type: "integer" },
              status: { type: "string", enum: ["done", "failed"] },
              commits: { type: "array", items: { type: "object", properties: { sha: { type: "string" }, subject: { type: "string" }, by: { type: "string", enum: ["agent", "runner"] } }, required: ["sha", "subject", "by"] } },
              error: { type: "string" },
            },
            required: ["id", "status", "commits"],
          },
          execute: ({ id, status, commits, error }, { commands }) => commands.finish(id, status as "done" | "failed", commits as Commit[], error),
        }),
        copy: tool({
          description: `For the file's owner, moving runs from another file of theirs (on another host, say): copies one ended run in as it was there, in pieces under 1 MB each. First { id, run, commits }, the run and its commits as get answers them there (its id, times, runner and app kept); then any number of { id, log } (entries with their at), { id, files }, { id, trace } (its pieces in order) and { id, app: { part, data } } (the app's bundle, base64 in parts of at most ${LIMITS.appPart} characters from part 0); then { id, end: true }. A run of that id here already is refused.`,
          parameters: {
            type: "object",
            properties: {
              id: { type: "integer" },
              run: RUN,
              commits: { type: "array", items: { type: "object", properties: { sha: { type: "string" }, subject: { type: "string" }, by: { type: "string", enum: ["agent", "runner"] } }, required: ["sha", "subject", "by"] } },
              log: { type: "array", items: { type: "object", properties: { kind: { type: "string", enum: [...KINDS] }, text: { type: "string" }, at: { type: "integer" }, call: { type: "string" }, error: { type: "boolean" }, title: { type: "string" } }, required: ["kind", "text", "at"] } },
              files: { type: "array", items: { type: "object", properties: { path: { type: "string" }, size: { type: "integer" }, lines: { type: "integer" }, text: { type: "string" }, skipped: { type: "string", enum: ["binary", "too-large"] } }, required: ["path", "size", "lines"] } },
              trace: { type: "array", items: { type: "object", properties: { path: { type: "string" }, text: { type: "string" } }, required: ["path", "text"] } },
              app: { type: "object", properties: { part: { type: "integer" }, data: { type: "string" } }, required: ["part", "data"] },
              end: { type: "boolean" },
            },
            required: ["id"],
          },
          execute: ({ id, ...piece }, { commands }) => commands.copy(id, piece as Piece),
        }),
        wait_for_events: waitForEvents(),
      },
      events: { queued },
      eventStore: file.events.store,
    },
  );
  return { state, commands, mcp };
});

/** The file's Statewire host as one fetch handler: its state for the page at /sw, and its MCP server at /mcp. */
export const bakeoffHost = (file: BakeoffFile, env: unknown): ((request: Request) => Promise<Response>) => statewireFile(() => BakeoffHost(file), env);
