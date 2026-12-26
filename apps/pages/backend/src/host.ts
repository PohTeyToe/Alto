// Pages' Statewire host: the file's page for the browser, its one command, and its MCP server for agents, all one
// instance, served by @alto-os/sdk/statewire's statewireFile (pagesHost). The page lives in the file's SQLite (Store), a
// row per block; the state is what the browser shows, read from there when the host is built and kept in step by each
// edit.
//
//   State   { title, icon, cover, coverMotion, pinned, parent, blocks: { [id]: block }, order: [id], peers: [who has it open] }
//   Tools   read {}                              anyone on the file: the title, icon, cover and pin, and the blocks in order
//           edit { title?, icon?, cover?, coverMotion?, pinned?, parent?, put?, place?, remove? }   owner, editor: an Edit (doc.ts)
//           wait_for_events { names?, cursor? }  statewire's: waits for `changed`
//   Events  changed   the page changed, in a browser or by an agent
//
// The browser sends an edit per keystroke, so `changed` is raised once a second at most (index.ts). Its events live in
// the file's SQLite too (@alto-os/sdk/statewire's fileEvents), so a cursor resumes after the LiveWorker restarts or
// upgrades. Hooks come from "react", which this package's build (apps/static-app.vite.ts) and scripts/app-stub.mjs read
// as tap's react-shim, so a hook inside the resource below runs as tap's.
import { resource } from "@assistant-ui/tap";
import { canWrite, statewireFile, type AltoClaims, type FileEvents, type Sql as FileSql } from "@alto-os/sdk/statewire";
import { StatewireReject, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { useEffect, useState } from "react";
import { tool, useMcpEvent, useMcpServer } from "statewire/mcp";
import { apply, readEdit, type Block, type Edit, type Page } from "./doc";
import { EDIT, GUIDE, READ } from "./tools";

/**
 * A page that has the file open now: `id` is the page's own name for itself (a tab), `user` the person it is open as
 * (their id in this app, as LiveWorker.profiles() names them), `write` whether they can change it. One person with it
 * open twice is two of these. None of it is kept: it is who is attached.
 */
export type Peer = { id: string; user: string; color: string; write: boolean };
export type State = Page & { peers: Peer[] };
/** A color each for the people on a page, the ones Canvas gives its own. */
const PEER_COLORS = ["#0090ff", "#8e4ec6", "#12a594", "#f76b15", "#e93d82", "#30a46c"];
/** What a list of the person's pages shows of one: the LiveWorker's `about`. */
export type About = Pick<Page, "title" | "icon" | "pinned" | "parent">;
export type Commands = {
  edit(edit: Edit): { blocks: number };
};

type Sql = (query: string, ...bindings: unknown[]) => Record<string, unknown>[];

/** The file's page, in its SQLite: a row per block, and one row for the title, the icon, the cover, the pin and the blocks' order. */
export class Store {
  readonly #sql: Sql;
  /** That one row as last kept, so typing in a block writes that block alone. */
  #kept = "";

  constructor(sql: Sql) {
    this.#sql = sql;
    sql(`CREATE TABLE IF NOT EXISTS page (id INTEGER PRIMARY KEY CHECK (id = 1), title TEXT NOT NULL, icon TEXT NOT NULL, cover TEXT NOT NULL, motion INTEGER NOT NULL, pinned INTEGER NOT NULL, ids TEXT NOT NULL)`);
    sql(`CREATE TABLE IF NOT EXISTS blocks (id TEXT PRIMARY KEY, data TEXT NOT NULL)`);
    // A file made before pages had subpages has no column for its parent: it gets one, and is a page of its own.
    // And one made before pages had details has none of theirs: no tags, hidden, and not known when or by whom.
    for (const column of ["parent TEXT NOT NULL DEFAULT ''", "details INTEGER NOT NULL DEFAULT 0", "tags TEXT NOT NULL DEFAULT '[]'", "created INTEGER NOT NULL DEFAULT 0", "author TEXT NOT NULL DEFAULT ''"]) {
      try {
        sql(`ALTER TABLE page ADD COLUMN ${column}`);
      } catch {
        // It has the column.
      }
    }
  }

  title(): string {
    return String(this.#sql(`SELECT title FROM page`)[0]?.title ?? "");
  }

  /** What a list of pages shows of this one. */
  about(): About {
    const [row] = this.#sql(`SELECT title, icon, pinned, parent FROM page`);
    return { title: String(row?.title ?? ""), icon: String(row?.icon ?? ""), pinned: !!row?.pinned, parent: String(row?.parent ?? "") };
  }

  read(): Page {
    const [row] = this.#sql(`SELECT title, icon, cover, motion, pinned, parent, details, tags, created, author, ids FROM page`);
    const blocks = Object.fromEntries(this.#sql(`SELECT id, data FROM blocks`).map((r) => [String(r.id), JSON.parse(String(r.data)) as Block]));
    return { title: String(row?.title ?? ""), icon: String(row?.icon ?? ""), cover: String(row?.cover ?? ""), coverMotion: !!row?.motion, pinned: !!row?.pinned, parent: String(row?.parent ?? ""), details: !!row?.details, tags: JSON.parse(String(row?.tags ?? "[]")) as string[], created: Number(row?.created ?? 0), author: String(row?.author ?? ""), blocks, order: (JSON.parse(String(row?.ids ?? "[]")) as string[]).filter((id) => blocks[id]) };
  }

  /** Keeps what an edit changed: `page` is the page after it. */
  write(page: Page, edit: Edit): void {
    for (const block of edit.put ?? []) this.#sql(`INSERT OR REPLACE INTO blocks (id, data) VALUES (?, ?)`, block.id, JSON.stringify(block));
    for (const id of edit.remove ?? []) this.#sql(`DELETE FROM blocks WHERE id = ?`, id);
    const row = [page.title, page.icon, page.cover, Number(page.coverMotion), Number(page.pinned), page.parent, Number(page.details), JSON.stringify(page.tags), page.created, page.author, JSON.stringify(page.order)];
    if (this.#kept === row.join("\n")) return;
    this.#sql(`INSERT OR REPLACE INTO page (id, title, icon, cover, motion, pinned, parent, details, tags, created, author, ids) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, ...row);
    this.#kept = row.join("\n");
  }
}

/** The file as the host reads and writes it. Pages (index.ts) gives it. */
interface PagesFile {
  page: Store;
  /** The file's events (@alto-os/sdk/statewire's fileEvents). */
  events: FileEvents;
  /** Tells agents the page changed (`changed`), `by` whoever changed it. */
  changed(page: Page, by: StatewireHost.Caller): void;
}

const PagesHost = resource((file: PagesFile) => {
  const [state] = useStatewireState<State>(() => ({ ...file.page.read(), peers: [] }));
  // Who has the page open, from each page saying so as it attaches (Statewire's context, not a command: nothing of it
  // is kept, and it goes when the page does). The state's list is brought in step a moment later, once for all that
  // came together.
  const [here] = useState(() => ({ peers: new Map<StatewireHost.Attach, Peer>(), timer: undefined as ReturnType<typeof setTimeout> | undefined }));
  const tell = () => {
    here.timer ??= setTimeout(() => {
      here.timer = undefined;
      const now = [...here.peers.values()];
      for (let i = state.peers.length - 1; i >= 0; i--) if (!now.some((p) => p.id === state.peers[i]!.id)) state.peers.splice(i, 1);
      for (const peer of now) if (!state.peers.some((p) => p.id === peer.id)) state.peers.push(peer);
    }, 0);
  };
  const contextChanged = (_protocol: string, said: Readonly<Record<string, unknown>>, attach: StatewireHost.Attach) => {
    const was = here.peers.get(attach);
    const taken = [...here.peers.values()].map((p) => p.color);
    const color = was?.color ?? PEER_COLORS.map((c) => ({ c, n: taken.filter((t) => t === c).length })).reduce((a, b) => (b.n < a.n ? b : a)).c;
    const id = was?.id ?? (typeof said.tab === "string" && /^[\w-]{1,64}$/.test(said.tab) && ![...here.peers.values()].some((p) => p.id === said.tab) ? said.tab : crypto.randomUUID());
    here.peers.set(attach, { id, user: attach.caller.auth ?? "", color, write: canWrite((attach.caller.claims as AltoClaims).roles) });
    tell();
  };
  const detached = (attach: StatewireHost.Attach) => {
    if (here.peers.delete(attach)) tell();
  };
  const changed = useMcpEvent({
    description: "The page changed, in a browser or by an agent. Once a second at most: read it again.",
    payload: { type: "object", properties: { title: { type: "string" }, blocks: { type: "integer", description: "How many blocks it has now." } }, required: ["title", "blocks"] },
  });
  const { emit } = changed;
  useEffect(() => file.events.attach({ changed: emit }), [file, emit]);

  const commands = useStatewireCommands({
    edit(input: Edit) {
      if (!canWrite(this)) throw new StatewireReject("Only the file's owner and editors change the page.", { code: "forbidden" });
      let edit: Edit;
      try {
        edit = readEdit(input, state);
      } catch (e) {
        throw new StatewireReject((e as Error).message, { code: "invalid" });
      }
      apply(state, edit);
      // The first edit is when the page was made, and whoever makes it its author: an edit can't say either.
      if (!state.created) state.created = Date.now();
      if (!state.author && this.caller.auth) state.author = this.caller.auth;
      file.page.write(state, edit);
      file.changed(state, this.caller);
      return { blocks: state.order.length };
    },
  });

  const mcp = useMcpServer({
    name: "pages",
    instructions: `${GUIDE} wait_for_events waits for changed, an edit from a browser or another agent.`,
    tools: {
      read: tool({
        ...READ,
        annotations: { readOnlyHint: true },
        execute: () => ({ title: state.title, icon: state.icon, cover: state.cover, coverMotion: state.coverMotion, pinned: state.pinned, parent: state.parent, details: state.details, tags: state.tags, created: state.created, author: state.author, blocks: state.order.map((id) => state.blocks[id]) }),
      }),
      edit: tool({
        ...EDIT,
        annotations: { idempotentHint: true },
        execute: (edit, { caller }) => commands.as(caller).edit(edit as Edit),
      }),
    },
    events: { changed },
    eventStore: file.events.store,
  });
  return { state, commands, mcp, contextChanged, detached };
});

/**
 * The file's Statewire host as one fetch handler (@alto-os/sdk/statewire's statewireFile): its state for the browser at /sw,
 * and its MCP server for onMcp's request. Built once per LiveWorker, on its first request; `env` is the LiveWorker's.
 */
export const pagesHost = (file: PagesFile, env: unknown, sql: FileSql): ((request: Request) => Promise<Response>) => statewireFile(() => PagesHost(file), env, sql);
