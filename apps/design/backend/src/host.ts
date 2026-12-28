import { resource } from "@assistant-ui/tap";
import { canWrite, statewireFile, type AltoClaims, type Sql } from "@alto-os/sdk/statewire";
import { Here, type OpenIn } from "alto-ui/here-host";
import { Once } from "alto-ui/once-host";
import { useState } from "react";
import { StatewireReject, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { tool, toolResult, useMcpServer } from "statewire/mcp";
import { ZodError } from "zod";
import { apply, artboard, blank, duplicate, locate, readDesign, uid, type Design, type Op } from "../../src/model";
import { editable, parseJsx, syntax } from "../../src/jsx";
import { exportJsx } from "../../src/output";

type Change = Op[] | "undo" | "redo";
type Receipt = { revision: number; inserted: string[] };
type Page = OpenIn & { selected: string | null; at: number };
type FileState = { doc: Design; revision: number; undo: string | null; redo: string | null };
export type State = FileState & { here: Page[]; shot: { ticket: string; user: string; id: string; revision: number } | null };
export type Commands = {
  edit(revision: number, changes: Change, request: string): Receipt;
  captured(ticket: string, png: string): boolean;
};

const reject = (message: string) => new StatewireReject(message, { code: "invalid" });
type Atomic = <T>(work: () => T) => T;

class Store {
  readonly sql: (query: string, ...bindings: unknown[]) => Record<string, unknown>[];
  readonly once: Once;
  readonly atomic: Atomic;
  constructor(sql: Sql, atomic: Atomic) {
    this.sql = (query, ...bindings) => sql.exec(query, ...bindings).toArray();
    this.atomic = atomic;
    this.once = new Once(this.sql);
    this.sql("CREATE TABLE IF NOT EXISTS versions (step INTEGER PRIMARY KEY, author TEXT, body TEXT NOT NULL)");
    this.sql("CREATE TABLE IF NOT EXISTS current_design (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, step INTEGER NOT NULL)");
  }

  current(): FileState {
    const [head] = this.sql("SELECT revision, step FROM current_design");
    if (!head) return { doc: blank(), revision: 0, undo: null, redo: null };
    return this.read(Number(head.step), Number(head.revision));
  }

  read(step: number, revision: number): FileState {
    const [row] = this.sql("SELECT body, author FROM versions WHERE step = ?", step);
    if (!row) throw reject("This version is unavailable.");
    const [previous] = this.sql("SELECT step FROM versions WHERE step = ?", step - 1);
    const [next] = this.sql("SELECT author FROM versions WHERE step = ?", step + 1);
    return { doc: readDesign(JSON.parse(String(row.body))), revision, undo: previous ? String(row.author) : null, redo: next ? String(next.author) : null };
  }

  save(user: string, request: string, revision: number, changes: Change, state: FileState) {
    let saved: FileState | undefined;
    const receipt = this.atomic(() => this.once.do(user + "/" + request, [revision, changes], () => {
      if (revision !== state.revision) throw reject("The design changed. Check the new version and try again.");
      let step = Number(this.sql("SELECT step FROM current_design")[0]?.step ?? 0);
      if (Array.isArray(changes)) {
        const doc = apply(state.doc, changes);
        if (!revision) this.sql("INSERT INTO versions VALUES (0, NULL, ?)", JSON.stringify(state.doc));
        this.sql("DELETE FROM versions WHERE step > ? OR step < ?", step, step - 29);
        this.sql("INSERT INTO versions VALUES (?, ?, ?)", ++step, user, JSON.stringify(doc));
        saved = { doc, revision: revision + 1, undo: user, redo: null };
      } else {
        if ((changes !== "undo" && changes !== "redo") || state[changes] !== user) throw reject("You can only undo or redo your own latest change.");
        step += changes === "undo" ? -1 : 1;
        saved = this.read(step, revision + 1);
      }
      this.sql("INSERT OR REPLACE INTO current_design VALUES (1, ?, ?)", saved.revision, step);
      return { revision: saved.revision, inserted: Array.isArray(changes) ? changes.flatMap((op) => op.type === "insert" ? [op.node.id] : []) : [] };
    }, () => { throw reject("This edit ID was already used."); }));
    return { saved, receipt };
  }
}

const id = { type: "string", description: "Layer ID from get_tree." } as const;
const revision = { type: "integer", description: "Current revision from get_tree or the last successful write." } as const;
const read = { readOnlyHint: true } as const;
const host = resource((store: Store) => {
  const [state] = useStatewireState<State>(() => ({ ...store.current(), here: [], shot: null }));
  const [here] = useState(() => new Here<{ selected: string | null; at: number }>((pages) => void (state.here = pages)));
  const [capture] = useState<{ finish?: (png: string) => void }>(() => ({}));
  const commands = useStatewireCommands({
    edit(revision: number, changes: Change, request: string) {
      if (!canWrite(this)) throw new StatewireReject("Only owners and editors can change a design.", { code: "forbidden" });
      if (typeof request !== "string" || !/^[\w-]{1,80}$/.test(request)) throw reject("Send an edit ID.");
      try {
        const { saved, receipt } = store.save(this.caller.auth!, request, revision, changes, state);
        if (saved) Object.assign(state, saved);
        return receipt;
      } catch (e) {
        if (e instanceof ZodError) throw reject("Check " + e.issues[0]?.path.join(".") + ". " + e.issues[0]?.message);
        if (e instanceof Error) throw reject(e.message);
        throw e;
      }
    },
    captured(ticket: string, png: string) {
      if (!state.shot || state.shot.ticket !== ticket || this.caller.auth !== state.shot.user) return false;
      if (typeof png !== "string" || png.length > 850000 || (png && !/^iVBORw0KGgo[\w+/]+=*$/.test(png))) throw reject("Send a smaller PNG.");
      capture.finish?.(png);
      return true;
    },
  });
  const mcp = useMcpServer({
    name: "design",
    instructions: "A shared, responsive design. Read get_tree before writing and use each returned revision for the next edit. A batch is atomic and undoable. Use IDs to preserve other edits. " + syntax,
    tools: {
      get_selection: tool({
        description: "Your selected layer on the most recently active open page, or null.",
        parameters: { type: "object", properties: {} }, annotations: read,
        execute: (_, { caller }) => {
          const page = state.here.filter((p) => p.user === caller.auth).sort((a, b) => b.at - a.at)[0];
          return { revision: state.revision, id: page?.selected ?? null };
        },
      }),
      get_tree: tool({
        description: "Read the design, tokens and data or just one layer and its descendants, and the revision to edit.",
        parameters: { type: "object", properties: { id } }, annotations: read,
        execute: ({ id }) => ({ revision: state.revision, design: id ? locate(state.doc, id).node : state.doc }),
      }),
      get_jsx: tool({
        description: "Read editable JSX with layer IDs, names, bindings and token references.",
        parameters: { type: "object", properties: { id }, required: ["id"] }, annotations: read,
        execute: ({ id }) => ({ revision: state.revision, jsx: editable(locate(state.doc, id).node) }),
      }),
      export_jsx: tool({
        description: "React source with resolved styles and data, including linked screens, without editing metadata.",
        parameters: { type: "object", properties: { id }, required: ["id"] }, annotations: read,
        execute: ({ id }) => ({ revision: state.revision, jsx: exportJsx(state.doc, locate(state.doc, id).node) }),
      }),
      create_artboard: tool({
        description: "Add an artboard at the right with optional JSX children. Defaults to 390 by 844. Returns inserted IDs and revision.",
        parameters: { type: "object", properties: { revision, name: { type: "string" }, width: { type: "integer" }, height: { type: "integer" }, jsx: { type: "string" } }, required: ["revision", "name"] },
        execute: ({ revision, name, width, height, jsx }, { caller }) => commands.as(caller).edit(revision, [{ type: "insert", parent: null, node: artboard(state.doc, name, width, height, jsx ? parseJsx(jsx) : []) }], uid()),
      }),
      write_jsx: tool({
        description: "Append JSX to container id. To replace a subtree, pass replace=true and edit the result of get_jsx, retaining its root ID. Returns inserted IDs and revision. " + syntax,
        parameters: { type: "object", properties: { revision, id, jsx: { type: "string" }, replace: { type: "boolean" } }, required: ["revision", "id", "jsx"] },
        execute: ({ revision, id, jsx, replace }, { caller }) => {
          const nodes = parseJsx(jsx);
          if (!replace) return commands.as(caller).edit(revision, nodes.map((node) => ({ type: "insert" as const, parent: id, node })), uid());
          const { parent, index } = locate(state.doc, id);
          if (nodes.length !== 1 || nodes[0]!.id !== id) throw reject("Keep the root ID from get_jsx.");
          return commands.as(caller).edit(revision, [{ type: "remove", id }, { type: "insert", parent: parent?.id ?? null, index, node: nodes[0]! }], uid());
        },
      }),
      update_styles: tool({
        description: "Patch only named inline styles. Use camelCase keys and null to clear. Returns revision.",
        parameters: { type: "object", properties: { revision, id, style: { type: "object" } }, required: ["revision", "id", "style"] },
        execute: ({ revision, id, style }, { caller }) => commands.as(caller).edit(revision, [{ type: "style", id, style: style as Record<string, string | number | null> }], uid()),
      }),
      set_text: tool({
        description: "Change the text, placeholder or label of one layer. Returns revision.",
        parameters: { type: "object", properties: { revision, id, text: { type: "string" } }, required: ["revision", "id", "text"] },
        execute: ({ revision, id, text }, { caller }) => {
          if (locate(state.doc, id).node.bind) throw reject("This layer uses shared data. Change the value or remove its binding first.");
          return commands.as(caller).edit(revision, [{ type: "set", id, fields: { text } }], uid());
        },
      }),
      duplicate: tool({
        description: "Copy a subtree with new IDs. Places an artboard to the right. Returns inserted IDs and revision.",
        parameters: { type: "object", properties: { revision, id }, required: ["revision", "id"] },
        execute: ({ revision, id }, { caller }) => commands.as(caller).edit(revision, [duplicate(state.doc, id)], uid()),
      }),
      apply: tool({
        description: 'One undoable batch of up to 200 edits. Each is {type:"style",id,style}, {type:"set",id,fields}, {type:"move",id,parent,index}, {type:"remove",id}, {type:"insert",parent,node}, {type:"token",key,value} or {type:"data",values}. A node matches get_tree. Optional request is a stable retry ID. Returns inserted IDs and revision.',
        parameters: { type: "object", properties: { revision, ops: { type: "array", items: { type: "object" } }, request: { type: "string" } }, required: ["revision", "ops"] },
        annotations: { destructiveHint: true },
        execute: ({ revision, ops, request }, { caller }) => commands.as(caller).edit(revision, ops as Op[], request ?? uid()),
      }),
      get_screenshot: tool({
        description: "PNG of an artboard or layer rendered by your open Design page at this revision. Open it in Alto first.",
        parameters: { type: "object", properties: { id }, required: ["id"] }, annotations: read,
        execute: async ({ id }, { caller }) => {
          locate(state.doc, id);
          if (!state.here.some((p) => p.user === caller.auth)) throw reject("Open this file in Design first.");
          if (state.shot) throw reject("A screenshot is in progress. Try again shortly.");
          const revision = state.revision;
          const data = await new Promise<string>((resolve) => {
            const timer = setTimeout(() => resolve(""), 8000);
            capture.finish = (png) => { clearTimeout(timer); resolve(png); };
            state.shot = { ticket: uid(), id, user: caller.auth!, revision };
          }).finally(() => { state.shot = null; delete capture.finish; });
          if (!data || state.revision !== revision) throw reject("The page changed or did not return a picture. Open it and try again.");
          return toolResult({ content: [{ type: "image", mimeType: "image/png", data }] });
        },
      }),
    },
  });
  return {
    state, commands, mcp,
    contextChanged: (_protocol: string, said: Readonly<Record<string, unknown>>, attach: StatewireHost.Attach) =>
      here.came(said, attach, canWrite((attach.caller.claims as AltoClaims).roles), () => ({
        selected: typeof said.selected === "string" && said.selected.length <= 80 ? said.selected : null, at: Date.now(),
      })),
    detached: (attach: StatewireHost.Attach) => here.left(attach),
  };
});

export function designHost(env: unknown, sql: Sql, atomic: Atomic) {
  const store = new Store(sql, atomic);
  return statewireFile(() => host(store), env, sql);
}
