import { resource } from "@assistant-ui/tap";
import { canWrite, statewireFile, type AltoClaims, type Sql } from "@alto-os/sdk/statewire";
import { Here, type OpenIn } from "alto-ui/here-host";
import { Once } from "alto-ui/once-host";
import { useState } from "react";
import { StatewireReject, useStatewireCommands, useStatewireState, type StatewireHost } from "statewire/host";
import { tool, toolResult, useMcpServer } from "statewire/mcp";
import { ZodError } from "zod";
import { apply, artboard, blank, drawing, duplicate, locate, maxScreenshot, picture as imageData, readDesign, uid, type Design, type Op, type Style, type Layer } from "../../src/model";
import { editable, parseJsx, prepare, syntax } from "../../src/jsx";
import { exportJsx } from "../../src/output";

type Change = Op[] | "undo" | "redo";
type Receipt = { revision: number; inserted: string[] };
type Page = OpenIn & { selected: string | null; at: number };
type FileState = { doc: Design; revision: number; undo: string | null; redo: string | null };
export type State = FileState & { drawing: ReturnType<typeof drawing> | null; here: Page[]; shot: { ticket: string; user: string; id: string; revision: number; image?: string } | null };
export type Commands = {
  edit(revision: number, changes: Change, request: string, generated?: boolean): Receipt;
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
    this.atomic(() => {
      if (this.sql("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'assets'").length) return;
      this.sql("CREATE TABLE assets (id INTEGER PRIMARY KEY, data TEXT UNIQUE NOT NULL)");
      for (const { step } of this.sql("SELECT step FROM versions")) {
        const [row] = this.sql("SELECT body FROM versions WHERE step = ?", step);
        const doc = readDesign(JSON.parse(String(row!.body)));
        this.sql("UPDATE versions SET body = ? WHERE step = ?", this.encode(doc), step);
      }
    });
  }

  private encode(doc: Design) {
    const assets: Record<string, number> = {};
    for (const [ref, data] of Object.entries(doc.assets)) {
      const [row] = this.sql("SELECT id FROM assets WHERE data = ?", data);
      assets[ref] = Number((row ?? this.sql("INSERT INTO assets (data) VALUES (?) RETURNING id", data)[0]!).id);
    }
    return JSON.stringify({ ...doc, assets });
  }

  private decode(body: string) {
    const doc = JSON.parse(body);
    for (const [ref, id] of Object.entries(doc.assets)) {
      const [row] = this.sql("SELECT data FROM assets WHERE id = ?", id);
      if (!row) throw reject("An asset is missing from this version.");
      doc.assets[ref] = row.data;
    }
    return readDesign(doc);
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
    return { doc: this.decode(String(row.body)), revision, undo: previous ? String(row.author) : null, redo: next ? String(next.author) : null };
  }

  save(user: string, request: string, revision: number, changes: Change, state: FileState) {
    let saved: FileState | undefined;
    const receipt = this.atomic(() => this.once.do(user + "/" + request, [revision, changes], () => {
      if (revision !== state.revision) throw reject("The design changed. Check the new version and try again.");
      let step = Number(this.sql("SELECT step FROM current_design")[0]?.step ?? 0);
      if (Array.isArray(changes)) {
        const doc = apply(state.doc, changes);
        if (!revision) this.sql("INSERT INTO versions VALUES (0, NULL, ?)", this.encode(state.doc));
        this.sql("DELETE FROM versions WHERE step > ? OR step < ?", step, step - 29);
        this.sql("INSERT INTO versions VALUES (?, ?, ?)", ++step, user, this.encode(doc));
        this.sql("DELETE FROM assets WHERE id NOT IN (SELECT j.value FROM versions, json_each(versions.body, '$.assets') AS j)");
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
const resources = {
  tokens: { type: "object", description: "Paper variable names mapped to literal values, with or without leading --. Existing tokens win." },
  pictures: { type: "object", description: "Optional inline image data keyed by Paper layer ID. Otherwise open the file in Design to import Paper images." },
} as const;
const host = resource((store: Store) => {
  const [state] = useStatewireState<State>(() => ({ ...store.current(), here: [], shot: null, drawing: null }));
  const [here] = useState(() => new Here<{ selected: string | null; at: number }>((pages) => void (state.here = pages)));
  const [capture] = useState<{ finish?: (png: string) => void }>(() => ({}));
  async function picture(user: string, id: string, revision: number, image?: string) {
    if (!state.here.some((p) => p.user === user)) throw reject("Open this file in Design first.");
    if (state.shot) throw reject("A picture is in progress. Try again shortly.");
    const data = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => resolve(""), 10000);
      capture.finish = (result) => { clearTimeout(timer); resolve(result); };
      state.shot = { ticket: uid(), id, user, revision, ...image && { image } };
    }).finally(() => { state.shot = null; delete capture.finish; });
    if (!data || state.revision !== revision) throw reject("The page changed or did not return a picture. Open it and try again.");
    return data;
  }
  function imported(caller: { auth?: string | null; claims?: unknown }, revision: number, nodes: Layer[], tokens = {}, pictures: Record<string, string> = {}) {
    if (!canWrite((caller.claims as AltoClaims).roles)) throw reject("Only editors can import layers.");
    if (state.revision !== revision) throw reject("The design changed. Read it again.");
    return prepare(state.doc, nodes, tokens as Style, async (url, id) =>
      Object.hasOwn(pictures, id) ? pictures[id]! : picture(caller.auth!, id, revision, url));
  }
  const commands = useStatewireCommands({
    edit(revision: number, changes: Change, request: string, generated?: boolean) {
      if (!canWrite(this)) throw new StatewireReject("Only owners and editors can change a design.", { code: "forbidden" });
      if (typeof request !== "string" || !/^[\w-]{1,80}$/.test(request)) throw reject("Send an edit ID.");
      try {
        const { saved, receipt } = store.save(this.caller.auth!, request, revision, changes, state);
        if (saved) Object.assign(state, saved, { drawing: generated === true && Array.isArray(changes) ? drawing(request, changes) : null });
        return receipt;
      } catch (e) {
        if (e instanceof ZodError) throw reject("Check " + e.issues[0]?.path.join(".") + ". " + e.issues[0]?.message);
        if (e instanceof Error) throw reject(e.message);
        throw e;
      }
    },
    captured(ticket: string, png: string) {
      if (!state.shot || state.shot.ticket !== ticket || this.caller.auth !== state.shot.user) return false;
      if (state.shot.image && !canWrite(this)) return false;
      const valid = state.shot.image
        ? imageData.safeParse(png).success
        : typeof png === "string" && png.length <= maxScreenshot && /^iVBORw0KGgo[\w+/]+=*$/.test(png);
      if (!valid) {
        capture.finish?.("");
        return false;
      }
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
        description: "Read the design or one subtree, with the revision to edit. Image src, fill and font weights reference the full design's assets. Use get_jsx for portable inline pictures.",
        parameters: { type: "object", properties: { id } }, annotations: read,
        execute: ({ id }) => ({ revision: state.revision, design: id ? locate(state.doc, id).node : state.doc }),
      }),
      get_jsx: tool({
        description: "Read editable JSX with layer IDs, names, bindings and token references.",
        parameters: { type: "object", properties: { id }, required: ["id"] }, annotations: read,
        execute: ({ id }) => ({ revision: state.revision, jsx: editable(locate(state.doc, id).node, state.doc.assets) }),
      }),
      export_jsx: tool({
        description: "React source with resolved styles and data, including linked screens, without editing metadata.",
        parameters: { type: "object", properties: { id }, required: ["id"] }, annotations: read,
        execute: ({ id }) => ({ revision: state.revision, jsx: exportJsx(state.doc, locate(state.doc, id).node) }),
      }),
      create_artboard: tool({
        description: "Add an artboard at the right with optional JSX children. Defaults to 390 by 844. Returns inserted IDs and revision.",
        parameters: { type: "object", properties: { ...resources, revision, name: { type: "string" }, width: { type: "integer" }, height: { type: "integer" }, jsx: { type: "string" } }, required: ["revision", "name"] },
        execute: async ({ revision, name, width, height, jsx, tokens, pictures }, { caller }) => {
          const nodes = jsx ? parseJsx(jsx) : [];
          const ops = await imported(caller, revision, nodes, tokens, pictures as Record<string, string>);
          const node = artboard(state.doc, name, width, height, nodes);
          return commands.as(caller).edit(revision, [...ops, { type: "insert", parent: null, node }], uid(), true);
        },
      }),
      write_jsx: tool({
        description: "Append JSX to container id. To replace a subtree, pass replace=true and edit the result of get_jsx, retaining its root ID. Returns inserted IDs and revision. " + syntax,
        parameters: { type: "object", properties: { ...resources, revision, id, jsx: { type: "string" }, replace: { type: "boolean" } }, required: ["revision", "id", "jsx"] },
        execute: async ({ revision, id, jsx, replace, tokens, pictures }, { caller }) => {
          const nodes = parseJsx(jsx);
          const ops = await imported(caller, revision, nodes, tokens, pictures as Record<string, string>);
          if (!replace) return commands.as(caller).edit(revision, [...ops, ...nodes.map((node) => ({ type: "insert" as const, parent: id, node }))], uid(), true);
          const { parent, index } = locate(state.doc, id);
          if (nodes.length !== 1 || nodes[0]!.id !== id) throw reject("Keep the root ID from get_jsx.");
          return commands.as(caller).edit(revision, [...ops, { type: "remove", id }, { type: "insert", parent: parent?.id ?? null, index, node: nodes[0]! }], uid(), true);
        },
      }),
      update_styles: tool({
        description: "Patch only named inline styles. Use camelCase keys and null to clear. Returns revision.",
        parameters: { type: "object", properties: { revision, id, style: { type: "object" } }, required: ["revision", "id", "style"] },
        execute: ({ revision, id, style }, { caller }) => commands.as(caller).edit(revision, [{ type: "style", id, style: style as Record<string, string | number | null> }], uid(), true),
      }),
      set_text: tool({
        description: "Change the text, placeholder or label of one layer. Returns revision.",
        parameters: { type: "object", properties: { revision, id, text: { type: "string" } }, required: ["revision", "id", "text"] },
        execute: ({ revision, id, text }, { caller }) => {
          if (locate(state.doc, id).node.bind) throw reject("This layer uses shared data. Change the value or remove its binding first.");
          return commands.as(caller).edit(revision, [{ type: "set", id, fields: { text } }], uid(), true);
        },
      }),
      duplicate: tool({
        description: "Copy a subtree with new IDs. Places an artboard to the right. Returns inserted IDs and revision.",
        parameters: { type: "object", properties: { revision, id }, required: ["revision", "id"] },
        execute: ({ revision, id }, { caller }) => commands.as(caller).edit(revision, [duplicate(state.doc, id)], uid(), true),
      }),
      apply: tool({
        description: 'One undoable batch of up to 200 edits. Each is {type:"style",id,style}, {type:"set",id,fields}, {type:"move",id,parent,index}, {type:"remove",id}, {type:"insert",parent,node}, {type:"token",key,value} {type:"data",values} or {type:"font",family,weight:"500",value:"data:font/woff2;base64,..."} (null to remove). A node matches get_tree. Optional request is a stable retry ID. Returns inserted IDs and revision.',
        parameters: { type: "object", properties: { revision, ops: { type: "array", items: { type: "object" } }, request: { type: "string" } }, required: ["revision", "ops"] },
        annotations: { destructiveHint: true },
        execute: ({ revision, ops, request }, { caller }) => commands.as(caller).edit(revision, ops as Op[], request ?? uid(), true),
      }),
      get_screenshot: tool({
        description: "PNG of an artboard or layer rendered by your open Design page at this revision. Open it in Alto first.",
        parameters: { type: "object", properties: { id }, required: ["id"] }, annotations: read,
        execute: async ({ id }, { caller }) => {
          locate(state.doc, id);
          const data = await picture(caller.auth!, id, state.revision);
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
