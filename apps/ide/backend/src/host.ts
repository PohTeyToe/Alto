// IDE's Statewire host: the project's state for the page, its commands, and its MCP server for agents, all one
// instance, served by @alto-os/sdk/statewire's statewireFile (ideHost). The project's files live in the Alto file's
// SQLite (Store); the state is what the page shows, read from there when the host is built and kept in step by each
// command.
//
//   State   { files: [{ id, path, text }] }
//   Tools   list {}                    anyone on the project: each file's path and length
//           read { path }              anyone on the project: one file's text
//           write { path, text }       owner, editor: makes the file, or replaces its text
//           rename { from, to }        owner, editor; one already at `to` answers as renamed
//           remove { path }            owner, editor; one already gone answers as removed
//           wait_for_events { names?, cursor? }   statewire's: waits for `changed`
//   Events  changed   a file written, renamed or removed, from the page or an agent
//
// The page names a file by its id, which it makes, so a file added twice is added once and a rename keeps its tab. An
// agent names one by its path. Its events live in the file's SQLite too (@alto-os/sdk/statewire's fileEvents), so a
// cursor resumes after the LiveWorker restarts or upgrades. A command names its caller (`by`), so the MCP session that
// wrote a file doesn't hear it back. Hooks come from "react", which this package's build (apps/static-app.vite.ts) and
// scripts/app-stub.mjs read as tap's react-shim, so a hook inside the resource below runs as tap's.
import { resource } from "@assistant-ui/tap";
import { canWrite, statewireFile, type FileEvents, type Sql as FileSql } from "@alto-os/sdk/statewire";
import { StatewireReject, useStatewireCommands, useStatewireState } from "statewire/host";
import { useEffect } from "react";
import { tool, useMcpEvent, useMcpServer } from "statewire/mcp";

type File = { id: string; path: string; text: string };
export type State = { files: File[] };
export type Commands = {
  create(id: string, path: string, text?: string): { id: string; path: string };
  write(id: string, text: string): { id: string; path: string };
  rename(id: string, path: string): { id: string; path: string };
  remove(id: string): { removed: string };
};

/** The most files a project keeps, the longest one and the longest path, in characters, and the most text in all: the page holds every file. */
const MAX_FILES = 500;
const MAX_CHARS = 200_000;
const MAX_PATH = 200;
const MAX_TOTAL = 2_000_000;

const ID = /^[A-Za-z0-9_-]{1,64}$/;

type Sql = (query: string, ...bindings: unknown[]) => Record<string, unknown>[];

/** The project's files, in its SQLite. */
export class Store {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
    sql(`CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, text TEXT NOT NULL)`);
  }

  all(): File[] {
    return this.#sql(`SELECT id, path, text FROM files ORDER BY path`).map((r) => ({ id: String(r.id), path: String(r.path), text: String(r.text) }));
  }

  add(file: File) {
    this.#sql(`INSERT INTO files (id, path, text) VALUES (?, ?, ?)`, file.id, file.path, file.text);
  }

  write(id: string, text: string) {
    this.#sql(`UPDATE files SET text = ? WHERE id = ?`, text, id);
  }

  rename(id: string, path: string) {
    this.#sql(`UPDATE files SET path = ? WHERE id = ?`, path, id);
  }

  remove(id: string) {
    this.#sql(`DELETE FROM files WHERE id = ?`, id);
  }
}

/** The project as the host reads and writes it. IDE (index.ts) gives it. */
interface Project {
  files: Store;
  /** The file's events (@alto-os/sdk/statewire's fileEvents): every change raises its own through it. */
  events: FileEvents;
}

/** A path as it is kept: names with a slash between them, no name empty, `.` or `..`. */
function pathOf(path: unknown): string {
  const clean = typeof path === "string" ? path.trim() : "";
  if (!clean) throw new StatewireReject("Name the file.", { code: "empty" });
  if (clean.length > MAX_PATH) throw new StatewireReject(`A path is at most ${MAX_PATH} characters.`, { code: "too-long" });
  if (/[\\\u0000-\u001f\u007f]/.test(clean) || clean.split("/").some((name) => !name || name === "." || name === ".." || name !== name.trim()))
    throw new StatewireReject("A path is names with a slash between them, such as src/main.ts.", { code: "bad-path" });
  return clean;
}

const CHANGED = {
  type: "object",
  properties: {
    path: { type: "string", description: "Where the file is now, or was when it was removed." },
    change: { type: "string", enum: ["written", "renamed", "removed"] },
    from: { type: "string", description: "A renamed file's path before." },
  },
  required: ["path", "change"],
} as const;

const IdeHost = resource((project: Project) => {
  const [state] = useStatewireState<State>(() => ({ files: project.files.all() }));
  const changed = useMcpEvent({ description: "A file written, renamed or removed, on the page or by an agent.", payload: CHANGED });
  const { emit } = changed;
  useEffect(() => project.events.attach({ changed: emit }), [project, emit]);

  const byId = (id: unknown) => (typeof id === "string" ? state.files.find((f) => f.id === id) : undefined);
  /** Refuses text the project has no room for. `before`: the length of the text it replaces. */
  function fits(text: unknown, before = 0): asserts text is string {
    if (typeof text !== "string") throw new StatewireReject("Send the file's text.", { code: "empty" });
    if (text.length > MAX_CHARS) throw new StatewireReject(`A file is at most ${MAX_CHARS} characters.`, { code: "too-long" });
    if (state.files.reduce((sum, f) => sum + f.text.length, text.length - before) > MAX_TOTAL)
      throw new StatewireReject(`A project keeps at most ${MAX_TOTAL} characters in all. Remove some files first.`, { code: "full" });
  }

  const commands = useStatewireCommands({
    create(id: string, path: string, text = "") {
      if (!canWrite(this)) throw new StatewireReject("Only the project's owner and editors add files.", { code: "forbidden" });
      if (typeof id !== "string" || !ID.test(id)) throw new StatewireReject("A file's id is 1 to 64 letters, digits, - or _.", { code: "bad-id" });
      // A file already made answers as made: sent twice, it is added once.
      const made = byId(id);
      if (made) return { id, path: made.path };
      const at = pathOf(path);
      if (state.files.some((f) => f.path === at)) throw new StatewireReject(`${at} is here already.`, { code: "taken" });
      if (state.files.length >= MAX_FILES) throw new StatewireReject(`A project keeps at most ${MAX_FILES} files. Remove some first.`, { code: "full" });
      fits(text);
      const file = { id, path: at, text };
      project.files.add(file);
      state.files.push(file);
      project.events.emit("changed", { path: at, change: "written" }, this.caller);
      return { id, path: at };
    },
    write(id: string, text: string) {
      if (!canWrite(this)) throw new StatewireReject("Only the project's owner and editors write files.", { code: "forbidden" });
      const file = byId(id);
      if (!file) throw new StatewireReject("No such file.", { code: "not-found" });
      if (file.text === text) return { id, path: file.path };
      fits(text, file.text.length);
      project.files.write(id, text);
      file.text = text;
      project.events.emit("changed", { path: file.path, change: "written" }, this.caller);
      return { id, path: file.path };
    },
    rename(id: string, path: string) {
      if (!canWrite(this)) throw new StatewireReject("Only the project's owner and editors rename files.", { code: "forbidden" });
      const file = byId(id);
      if (!file) throw new StatewireReject("No such file.", { code: "not-found" });
      const to = pathOf(path);
      if (file.path === to) return { id, path: to };
      if (state.files.some((f) => f.path === to)) throw new StatewireReject(`${to} is here already.`, { code: "taken" });
      const from = file.path;
      project.files.rename(id, to);
      file.path = to;
      project.events.emit("changed", { path: to, change: "renamed", from }, this.caller);
      return { id, path: to };
    },
    remove(id: string) {
      if (!canWrite(this)) throw new StatewireReject("Only the project's owner and editors remove files.", { code: "forbidden" });
      // A file already gone answers as removed: the tool is idempotent, so a retry after a lost answer isn't an error.
      const file = byId(id);
      if (!file) return { removed: String(id) };
      project.files.remove(file.id);
      state.files = state.files.filter((f) => f.id !== file.id);
      project.events.emit("changed", { path: file.path, change: "removed" }, this.caller);
      return { removed: file.id };
    },
  });

  const at = (path: unknown) => {
    const clean = pathOf(path);
    return state.files.find((f) => f.path === clean);
  };
  const none = (path: unknown) => new StatewireReject(`No file at ${pathOf(path)}. list answers the paths there are.`, { code: "not-found" });

  const mcp = useMcpServer({
    name: "ide",
    instructions:
      "A project of text files, each at a path such as src/main.ts. list answers the paths, read one file's text, write makes a file or replaces its whole text, rename moves one and remove removes one. A folder is only the part of a path before a slash: writing src/main.ts makes src. wait_for_events waits for changed, a file written, renamed or removed on the page or by another agent.",
    tools: {
      list: tool({
        description: "The project's files by path, A to Z, each with its length in characters.",
        parameters: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: () => ({ files: state.files.map((f) => ({ path: f.path, chars: f.text.length })).sort((a, b) => (a.path < b.path ? -1 : 1)) }),
      }),
      read: tool({
        description: "One file's text, by its path.",
        parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
        annotations: { readOnlyHint: true },
        execute: ({ path }) => {
          const file = at(path);
          if (!file) throw none(path);
          return { path: file.path, text: file.text };
        },
      }),
      write: tool({
        description: `Makes the file at a path, or replaces the whole text of the one there. Up to ${MAX_CHARS} characters, ${MAX_FILES} files. Answers its path.`,
        parameters: { type: "object", properties: { path: { type: "string" }, text: { type: "string" } }, required: ["path", "text"] },
        annotations: { idempotentHint: true },
        execute: async ({ path, text }, { caller }) => {
          const file = at(path);
          const { path: written } = await (file ? commands.as(caller).write(file.id, text) : commands.as(caller).create(crypto.randomUUID(), path, text));
          return { path: written };
        },
      }),
      rename: tool({
        description: "Moves the file at `from` to the path `to`, where no file is. Answers its new path.",
        parameters: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] },
        annotations: { idempotentHint: true },
        execute: async ({ from, to }, { caller }) => {
          const file = at(from);
          // Already moved answers as renamed: a retry after a lost answer isn't an error.
          if (!file && at(to)) return { path: pathOf(to) };
          if (!file) throw none(from);
          return { path: (await commands.as(caller).rename(file.id, to)).path };
        },
      }),
      remove: tool({
        description: "Removes the file at a path, for everyone on the project.",
        parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
        annotations: { destructiveHint: true, idempotentHint: true },
        execute: async ({ path }, { caller }) => {
          const file = at(path);
          if (file) await commands.as(caller).remove(file.id);
          return { removed: pathOf(path) };
        },
      }),
    },
    events: { changed },
    eventStore: project.events.store,
  });
  return { state, commands, mcp };
});

/**
 * The project's Statewire host as one fetch handler (@alto-os/sdk/statewire's statewireFile): its state for the page at
 * /sw, and its MCP server for onMcp's request. Built once per LiveWorker, on its first request; `env` is the LiveWorker's.
 */
export const ideHost = (project: Project, env: unknown, sql: FileSql): ((request: Request) => Promise<Response>) => statewireFile(() => IdeHost(project), env, sql);
