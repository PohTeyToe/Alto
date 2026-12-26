// A registry file's Statewire host: the components a team added, for the page and for agents (MCP), in the file's SQLite.
//
//   State   { components }                  in the order they were added
//   Tools   list {}                         anyone on the file: each component's name, title and note
//           read { name }                   and its files and version
//           add { title, about?, files }    owner, editor: a new component; answers the name it installs as
//           save { name, version, title, about?, files }   owner, editor: refused where someone saved it since `version`
//           remove { name }                 owner, editor; one already gone answers as removed
import { resource } from "@assistant-ui/tap";
import { canWrite, statewireFile, type Sql as FileSql } from "@alto-os/sdk/statewire";
import { StatewireReject, useStatewireCommands, useStatewireState } from "statewire/host";
import { tool, useMcpServer } from "statewire/mcp";
import { draftOf, EXAMPLE, MAX, nameFor, sizeOf, type Component, type Draft } from "./item";

export type State = { components: Component[] };
export type Commands = {
  /** `id`: the page's, so the same press sent twice adds one. */
  add(id: string, draft: Draft): { name: string };
  save(id: string, version: number, draft: Draft): { version: number };
  remove(id: string): { removed: string };
};

type Sql = (query: string, ...bindings: unknown[]) => Record<string, unknown>[];

/** The file's components, in its SQLite. */
export class Store {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
    sql(`CREATE TABLE IF NOT EXISTS components (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE, title TEXT NOT NULL, about TEXT NOT NULL, files TEXT NOT NULL, version INTEGER NOT NULL)`);
  }

  all(): Component[] {
    return this.#sql(`SELECT * FROM components ORDER BY seq`).map((r) => ({ id: String(r.id), name: String(r.name), title: String(r.title), about: String(r.about), files: JSON.parse(String(r.files)), version: Number(r.version) }));
  }

  named(name: string): Component | undefined {
    return this.all().find((c) => c.name === name);
  }

  add(c: Component) {
    this.#sql(`INSERT INTO components (id, name, title, about, files, version) VALUES (?, ?, ?, ?, ?, ?)`, c.id, c.name, c.title, c.about, JSON.stringify(c.files), c.version);
  }

  save(c: Component) {
    this.#sql(`UPDATE components SET title = ?, about = ?, files = ?, version = ? WHERE id = ?`, c.title, c.about, JSON.stringify(c.files), c.version, c.id);
  }

  remove(id: string) {
    this.#sql(`DELETE FROM components WHERE id = ?`, id);
  }
}

const refuse = (text: string, code: string) => new StatewireReject(text, { code });
const checked = (draft: unknown): Draft => {
  try {
    return draftOf(draft);
  } catch (e) {
    throw refuse(e instanceof Error ? e.message : String(e), "bad-component");
  }
};

const FIELDS = {
  title: { type: "string", description: `What people call it, up to ${MAX.title} characters.` },
  about: { type: "string", description: `When to use it, up to ${MAX.about} characters.` },
  files: {
    type: "array",
    description: `Its code: React, in TypeScript or JavaScript, with CSS files if it has any. Files import each other by relative paths. ${EXAMPLE} is optional and isn't installed: JSX that uses what the files export, such as <Button>Save</Button>, to show it.`,
    items: { type: "object", properties: { path: { type: "string", description: "Such as button.tsx." }, text: { type: "string" } }, required: ["path", "text"] },
  },
} as const;

const RegistryHost = resource((store: Store) => {
  const [state] = useStatewireState<State>(() => ({ components: store.all() }));
  const room = (files: Draft["files"], but?: string) => {
    if (state.components.reduce((sum, c) => sum + (c.id === but ? 0 : sizeOf(c.files)), sizeOf(files)) > MAX.all) throw refuse("This registry is full. Remove a component first, or start another registry.", "full");
  };

  const commands = useStatewireCommands({
    add(id: string, draft: Draft) {
      if (!canWrite(this)) throw refuse("Only the registry's owner and editors add components.", "forbidden");
      if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id)) throw refuse("A component's id is 1 to 64 letters, digits, - or _.", "bad-component");
      const was = state.components.find((c) => c.id === id);
      if (was) return { name: was.name };
      const made = checked(draft);
      if (state.components.length >= MAX.components) throw refuse(`A registry holds at most ${MAX.components} components.`, "full");
      room(made.files);
      const component = { ...made, id, name: nameFor(made.title, state.components.map((c) => c.name)), version: 1 };
      store.add(component);
      state.components.push(component);
      return { name: component.name };
    },
    save(id: string, version: number, draft: Draft) {
      if (!canWrite(this)) throw refuse("Only the registry's owner and editors change components.", "forbidden");
      const i = state.components.findIndex((c) => c.id === id);
      const was = state.components[i];
      if (!was) throw refuse("Somebody removed this component.", "not-found");
      const made = checked(draft);
      const same = was.title === made.title && was.about === made.about && JSON.stringify(was.files) === JSON.stringify(made.files);
      // The same save sent twice, too.
      if (same) return { version: was.version };
      if (was.version !== version) throw refuse("Somebody else saved this component. Read it again, then save.", "stale");
      room(made.files, id);
      const component = { ...made, id, name: was.name, version: version + 1 };
      store.save(component);
      state.components[i] = component;
      return { version: component.version };
    },
    remove(id: string) {
      if (!canWrite(this)) throw refuse("Only the registry's owner and editors remove components.", "forbidden");
      store.remove(String(id));
      state.components = state.components.filter((c) => c.id !== id);
      return { removed: id };
    },
  });

  const named = (name: unknown) => {
    const found = state.components.find((c) => c.name === name);
    if (!found) throw refuse("There is no component of that name. list has them all.", "not-found");
    return found;
  };
  const mcp = useMcpServer({
    name: "registry",
    instructions: "A team's React components, which people install with shadcn's command. list names them, read gives one's code, add adds one, save changes one, remove removes one for everyone.",
    tools: {
      list: tool({
        description: "The registry's components, without their code: read has it.",
        parameters: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: () => ({ components: state.components.map(({ name, title, about, version }) => ({ name, title, about, version })) }),
      }),
      read: tool({
        description: "One component by its name: its title, note, files and version.",
        parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
        annotations: { readOnlyHint: true },
        execute: ({ name }) => {
          const { id: _, ...component } = named(name);
          return component;
        },
      }),
      add: tool({
        description: "Adds a component. Answers the name it installs as, made from its title.",
        parameters: { type: "object", properties: FIELDS, required: ["title", "files"] },
        execute: ({ title, about, files }, { caller }) => commands.as(caller).add(crypto.randomUUID(), { title, about: about ?? "", files: files as Draft["files"] }),
      }),
      save: tool({
        description: "Replaces a component's title, note and all its files. Send the version read gave you: it is refused where somebody saved it since. Answers the new version. Its name stays.",
        parameters: { type: "object", properties: { name: { type: "string" }, version: { type: "integer" }, ...FIELDS }, required: ["name", "version", "title", "files"] },
        annotations: { idempotentHint: true },
        execute: ({ name, version, title, about, files }, { caller }) => {
          const was = named(name);
          return commands.as(caller).save(was.id, version, { title, about: about ?? was.about, files: files as Draft["files"] });
        },
      }),
      remove: tool({
        description: "Removes a component by its name, for everyone on the file. One already gone answers as removed.",
        parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
        annotations: { destructiveHint: true, idempotentHint: true },
        execute: ({ name }, { caller }) => {
          commands.as(caller).remove(state.components.find((c) => c.name === name)?.id ?? "");
          return { removed: name };
        },
      }),
    },
  });
  return { state, commands, mcp };
});

export const registryHost = (store: Store, env: unknown, sql: FileSql): ((request: Request) => Promise<Response>) => statewireFile(() => RegistryHost(store), env, sql);
