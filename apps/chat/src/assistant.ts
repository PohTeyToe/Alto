// The assistant: a model that makes and changes apps with the tools below. It asks the person's model through Alto
// (aiCall: Alto asks them once, and holds the key and the limit), and works on a draft through alto.drafts, which reaches
// only the drafts Chat made. All of it is what any app may do.
//
// Its skills (how an app looks, how its icon is drawn) are in the shell's lib. A new draft starts with the kit's stylesheet
// and icons (scripts/app-kit.ts), which the first of them says how to use.
import KIT from "virtual:app-kit";
import { aiCall, alto, CloudError, type StreamPart } from "@alto-os/sdk";
import { NOT_RUN, runToolLoop, type LoopMessage, type LoopTool } from "../../../packages/sdk/src/tool-loop.ts";
import { SKILLS } from "../../../workers/dashboard/src/lib/dev-skills.ts";
import type { Mode } from "./modes";
import { MAX_KEPT, type Made, type Message, type Part } from "../backend/src/chat";

/** The most model calls one question gets: enough to write an app's files and read back what they log. */
const MAX_STEPS = 24;
/** How long a draft takes to start again after a write, before its logs say how that went. */
const STARTS_MS = 1500;

const SYSTEM = `You are Chat, the assistant in Alto. You help the person make and change apps with your tools: do the work, don't describe how. You can also just talk, when that is what they want.

This conversation is about one app at a time: a draft, which runs beside it. An app is a folder of text files that runs in the browser with no build step: plain HTML, CSS and ES modules. /index.html at the root is its page, and /favicon.svg its icon. Files are text only, so draw pictures as SVG. Keep an app in its own files rather than loading scripts or styles from other sites. Saving a file starts the draft again; one that loads a script or a stylesheet you haven't written yet is saved once that is there.

To make an app, call create_dev_app, then write_file each file whole, its icon first (the app-icon skill), styled as the kit skill says: every new app starts with the kit's /kit.css and /icons.svg, and is drawn with them unless the person asks for another look. To change it, read_file what you will change, since the person may have changed it too, then write_file it whole. What you wrote earlier may be cut short here: read it again before you change it. get_app_logs shows what the app logged, errors included, while the person has it open.

A draft is on Home only once the person adds it: the menu over it has Add to Home. You can't do that for them, nor open or delete their apps.

You have skills: how to do one kind of work well. Before doing work a skill covers, call skill with its name and do as it says. Read one once for each question that needs it. Your skills:
${SKILLS.map((s) => `- ${s.name}: ${s.description}`).join("\n")}

Before work of more than a step or two, call plan with the steps, then carry them out.

Answer in a few plain sentences without Markdown: what you made or changed, and what to try.`;

/** What the mode the person picked means for the work, and the tools there are for it. Build has all of them. */
const LOOKS = ["read_file", "list_files", "get_app_logs", "skill"];
const MODE: Record<Exclude<Mode, "build">, { say: string; tools: string[] }> = {
  edit: {
    say: "The person picked Edit: change the app this conversation is about, as far as they ask and no further, and make no other. If there is no app in it yet, say that an app is changed in the conversation it was made in, and that Build, behind the plus, makes a new one.",
    tools: [...LOOKS, "add_kit", "write_file", "delete_file", "plan"],
  },
  plan: {
    say: "The person picked Plan: work out with them what the app, or the change, should be. Ask the few things you need to know, then say in short steps what you would make. Change nothing now. Once they are happy with it, tell them to pick Build behind the plus and have you go ahead.",
    tools: LOOKS,
  },
  ask: {
    say: "The person picked Ask: answer what they want to know, reading the app where that helps. Change nothing. If they ask for a change, say that Edit or Build, behind the plus, does that.",
    tools: LOOKS,
  },
};

/** What a new draft shows until its page is written. */
const START = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>New app</title><link rel="stylesheet" href="/kit.css"></head><body><div class="alone" role="status" aria-label="Being made"><span class="skeleton" style="width:180px"></span><span class="skeleton" style="width:240px"></span><span class="skeleton" style="width:120px"></span></div></body></html>`;

const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: "object", properties, required, additionalProperties: false });
const PATH = { type: "string", description: 'File path inside the app, e.g. "/index.html" or "src/main.js".' };

/** Where a file of the app is, by a path the file `at` names it by. */
const pathOf = (path: string, at = "/") => URL.parse(path, `https://app.invalid${at}`);
/** The app's own scripts and stylesheets that a page or a script of it loads. */
function needs(at: string, text: string): string[] {
  const page = /\.html?$/i.test(at);
  if (!page && !/\.m?js$/i.test(at)) return [];
  const named = [...(page ? text.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi) : []), ...text.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.{0,2}\/[^"'\n]+)["']/g)];
  return named.flatMap(([, path]) => {
    const to = pathOf(path!, at);
    return to?.host === "app.invalid" && /\.(?:m?js|css)$/i.test(to.pathname) ? [to.pathname] : [];
  });
}

/** The paths of files as a bundle has them, whichever way the model wrote one. */
const same = (a: string, b: string) => a.replace(/^\/+/, "") === b.replace(/^\/+/, "");

/** The draft the conversation is about, as the tools read and change it. */
export interface Work {
  made: Made | undefined;
  /** A draft was made: the conversation is about it now. */
  make(made: Made): void;
}

/** `save`: saves what waits for a file that never came, as it is. */
function toolsOf(work: Work): { tools: LoopTool[]; save: () => Promise<void> } {
  let written = 0;
  const draft = () => {
    if (!work.made) throw new Error("There is no app in this conversation yet. create_dev_app makes one.");
    return work.made.id;
  };
  /** A call on the draft: one that isn't in this browser says what that means here. */
  const on = async <T>(call: (id: string) => Promise<T>): Promise<T> => {
    try {
      return await call(draft());
    } catch (e) {
      if (!(e instanceof CloudError) || e.code !== "no-draft") throw e;
      throw new Error(`The draft "${work.made!.name}" isn't in this browser: it was deleted, or made in another one. Tell the person, and offer to make it again here.`);
    }
  };
  /** Written, and not saved yet: each loads a file that isn't there, so the app would start without it. */
  let held: Record<string, string> = {};
  const files = async () => ({ ...(await on((id) => alto.drafts.read(id))), ...held });
  /** Saves what is held, in one go: all of it, or what has the files it loads. */
  const save = async (all = true) => {
    if (!Object.keys(held).length) return;
    const there = await files();
    const waits = new Set<string>();
    if (!all) for (let more = true; more; ) {
      const next = Object.entries(held).filter(([path, text]) => !waits.has(path) && needs(path, text).some((to) => !(to in there) || waits.has(to)));
      for (const [path] of next) waits.add(path);
      more = next.length > 0;
    }
    const ready = Object.fromEntries(Object.entries(held).filter(([path]) => !waits.has(path)));
    held = Object.fromEntries(Object.entries(held).filter(([path]) => waits.has(path)));
    if (!Object.keys(ready).length) return;
    try {
      await on((id) => alto.drafts.write(id, ready));
    } catch (e) {
      throw new Error(`${e instanceof Error ? e.message : String(e)} Not saved: ${Object.keys(ready).join(", ")}.`);
    }
    written = Date.now();
  };
  const tools: LoopTool[] = [
    {
      name: "create_dev_app",
      description: "Makes a new app, a draft, and shows it. This conversation is about it from then on.",
      inputSchema: object({ name: { type: "string", description: "Display name." } }),
      execute: async ({ name }: { name: string }) => {
        await save();
        const id = await alto.drafts.create(name, { "/index.html": START, ...KIT });
        work.make({ id, name });
        return { made: name, files: ["/index.html", ...Object.keys(KIT)], icon: "None yet. Write /favicon.svg as the app-icon skill says, unless the person gave an icon or asked for none." };
      },
    },
    {
      name: "add_kit",
      description: "Puts the kit's /kit.css and /icons.svg in an app that was made without them, or brings them up to date. A new app has them.",
      inputSchema: object({}),
      execute: async () => {
        held = { ...held, ...KIT };
        await save(false);
        return { files: Object.keys(KIT) };
      },
    },
    {
      name: "write_file",
      description: "Creates or replaces a text file of the app, which starts again. A file that loads one that isn't there yet waits for it (`waits`), and is saved with it.",
      inputSchema: object({ path: PATH, content: { type: "string", description: "Full file text." } }),
      execute: async ({ path, content }: { path: string; content: string }) => {
        const [text, at] = [String(content ?? ""), pathOf(`/${path.replace(/^\/+/, "")}`)!.pathname];
        held = { ...held, [at]: text };
        await save(false);
        const there = at in held ? await files() : {};
        return { ok: true, size: text.length, ...(at in held && { saved: false, waits: `Saved once the files it loads are there. Missing: ${needs(at, text).filter((to) => !(to in there)).join(", ") || "what those load"}.` }) };
      },
    },
    {
      name: "read_file",
      description: "Reads a text file of the app.",
      inputSchema: object({ path: PATH }),
      execute: async ({ path }: { path: string }) => {
        const file = Object.entries(await files()).find(([p]) => same(p, path));
        if (!file) throw new Error(`There is no file ${path}.`);
        return file[1];
      },
    },
    {
      name: "list_files",
      description: "Lists the app's files with their sizes.",
      inputSchema: object({}),
      execute: async () => Object.entries(await files()).map(([path, text]) => ({ path, size: text.length })),
    },
    {
      name: "delete_file",
      description: "Deletes a file of the app.",
      inputSchema: object({ path: PATH }),
      execute: async ({ path }: { path: string }) => {
        held = Object.fromEntries(Object.entries(held).filter(([p]) => !same(p, path)));
        await on((id) => alto.drafts.write(id, { [path]: null }));
        return { ok: true };
      },
    },
    {
      name: "get_app_logs",
      description: "Console output, uncaught errors and failed loads of the app, oldest first. `since`: the last seq you saw, for only what came after.",
      inputSchema: object({ since: { type: "number" } }, []),
      execute: async ({ since }: { since?: number }) => {
        await save();
        await new Promise((r) => setTimeout(r, Math.max(0, written + STARTS_MS - Date.now())));
        try {
          return { logs: await on((id) => alto.drafts.logs(id, since)) };
        } catch (e) {
          if (e instanceof CloudError && e.code === "not-running") return { logs: [], hint: "The person doesn't have the app open in this window, so it isn't running." };
          throw e;
        }
      },
    },
    {
      name: "skill",
      description: "Reads one of your skills: the instructions for a kind of work. Call it before doing that work.",
      inputSchema: object({ name: { type: "string", enum: SKILLS.map((s) => s.name) } }),
      execute: ({ name }: { name: string }) => {
        const skill = SKILLS.find((s) => s.name === name);
        if (!skill) throw new Error(`There is no skill named ${String(name)}. Your skills: ${SKILLS.map((s) => s.name).join(", ")}.`);
        return skill.body;
      },
    },
    {
      name: "plan",
      description: "Shows the person the steps you are about to take, before you take them.",
      inputSchema: object({ steps: { type: "array", items: { type: "string" }, description: "The steps in order, a short line each." } }),
      execute: () => "Shown. Carry the steps out now, as far as your tools allow.",
    },
  ];
  return { tools, save };
}

/** Text cut to what is kept of a step, saying so. */
export const cutTo = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}\n[cut here: ${text.length} characters in all]` : text);
export const cut = (text: string) => cutTo(text, MAX_KEPT);
/** Whether something of a step was cut. */
export const isCut = (v: unknown): boolean => (typeof v === "string" ? /\n\[cut here: \d+ characters in all\]$/.test(v) : !!v && typeof v === "object" && Object.values(v).some(isCut));
export const cutAll = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "string" ? cut(x) : x]));

/** What came back from a step, as it is kept. */
export function cutOutput(output: unknown): unknown {
  const back = typeof output === "string" ? cut(output) : (output ?? null);
  const text = JSON.stringify(back);
  return text.length > 2 * MAX_KEPT ? cut(text) : back;
}

/** The most of pictures one question sends along: Alto takes 4 MB in all. */
const MAX_PICTURES = 2_500_000;

/** The conversation as the model reads it (the AI SDK's messages): a step with what came back after it. Only the newest pictures go. */
function toWire(messages: readonly Message[]): LoopMessage[] {
  const wire: LoopMessage[] = [];
  let room = MAX_PICTURES;
  const sent = new Set<object>();
  for (const f of messages.flatMap((m) => (m.from === "person" ? (m.files ?? []) : [])).reverse()) if (f.type === "image" && (room -= f.data.length) >= 0) sent.add(f);
  for (const m of messages) {
    if (m.from === "person") {
      const files = (m.files ?? []).map((f) => {
        if (f.type === "image" && !sent.has(f)) return { type: "text", text: `[A picture was here: ${f.name}. It is no longer sent along; ask for it again if you need it.]` };
        const picture = f.type === "image" ? /^data:([^;,]+);base64,(.*)$/s.exec(f.data) : null;
        return picture ? { type: "file", mediaType: picture[1], data: { type: "data", data: picture[2] } } : { type: "text", text: `<attachment name=${JSON.stringify(f.name)}>\n${f.data}\n</attachment>` };
      });
      const content = [...(m.text ? [{ type: "text", text: m.text }] : []), ...files];
      if (content.length) wire.push({ role: "user", content });
      continue;
    }
    let said: unknown[] = [];
    let results: unknown[] = [];
    const end = () => {
      if (said.length) wire.push({ role: "assistant", content: said });
      if (results.length) wire.push({ role: "tool", content: results });
      [said, results] = [[], []];
    };
    m.parts.forEach((p, i) => {
      if (p.type === "text") {
        if (results.length) end();
        if (p.text.trim()) said.push({ type: "text", text: p.text });
        return;
      }
      const call = { toolCallId: `${m.id}-${i}`, toolName: p.name };
      said.push({ type: "tool-call", ...call, input: p.input });
      const output = p.error !== undefined ? { type: "error-text", value: p.error } : p.output === undefined ? { type: "error-text", value: NOT_RUN } : typeof p.output === "string" ? { type: "text", value: p.output } : { type: "json", value: p.output };
      results.push({ type: "tool-result", ...call, output });
    });
    end();
  }
  return wire;
}

/** A stream's parts (not every browser iterates a ReadableStream). */
async function* parts(stream: ReadableStream<StreamPart>): AsyncGenerator<StreamPart> {
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

/** What an answer is so far. `doing`: the tool being called now, whose input may still be on its way. `stepped`: a step just ended. */
export interface Progress {
  parts: Part[];
  doing?: string;
  model?: string;
  stepped?: true;
}

/** Answers the last of `messages`, telling how far it is; throws why it couldn't go on, or the signal's reason. */
export async function answer({ messages, model, mode, work, front, signal, tell }: { messages: readonly Message[]; model: string; mode: Mode; work: Work; /** What the person has in front, in Alto's words. */ front?: string; signal: AbortSignal; tell: (now: Progress) => void }): Promise<void> {
  const now: Part[] = [];
  let doing: string | undefined;
  let answered: string | undefined;
  const say = (stepped?: true) => tell({ parts: [...now], ...(doing && { doing }), ...(answered && { model: answered }), ...(stepped && { stepped }) });
  const about = work.made ? `The app this conversation is about is "${work.made.name}".` : "There is no app in this conversation yet.";
  const only = mode === "build" ? undefined : MODE[mode];
  const { tools, save } = toolsOf(work);
  await runToolLoop({
    call: (options, signal) => parts(aiCall(options, model, signal)),
    options: { maxOutputTokens: 16_000 },
    messages: [{ role: "system", content: [SYSTEM, about, only?.say, front].filter(Boolean).join("\n\n") }, ...toWire(messages)],
    tools: tools.filter((t) => !only || only.tools.includes(t.name)),
    signal,
    maxSteps: MAX_STEPS,
    failed: (code, message) => new CloudError(code, message),
    tooMany: () => new CloudError("too-many-steps", "That took more steps than one question gets. Ask again to carry on."),
    onText: (delta) => {
      doing = undefined;
      const last = now[now.length - 1];
      if (last?.type === "text") now[now.length - 1] = { type: "text", text: last.text + delta };
      else now.push({ type: "text", text: delta });
      say();
    },
    onPart: (p) => {
      if (p.type === "response-metadata" && typeof p.modelId === "string") answered = p.modelId;
      if (p.type === "tool-input-start" || p.type === "tool-call") {
        doing = String(p.toolName);
        say();
      }
    },
    onTool: ({ name, input, output, error }) => {
      doing = undefined;
      now.push({ type: "step", name, input: cutAll((input ?? {}) as Record<string, unknown>), ...(error !== undefined ? { error: cut(error) } : { output: cutOutput(output) }) });
      say(true);
    },
  });
  // One that was stopped leaves the app as it was, rather than with a page that can't start.
  await save();
}
