// The Developer page's assistant (pages/DevAsk.tsx): a model that makes and changes dev apps with the agent tools
// (tools.ts), the ones an outside agent gets over WebMCP.
//
// Its model calls go the way an app's do (capabilities/ai.ts serveAi, over a port of its own): the person is asked
// once whether it may use their AI, with a daily spend limit, and what it spends is metered against that limit.
import { askToRaiseLimit, askToSetUpAi, requestPermission } from "./permissions";
import { serveAi } from "./capabilities/ai";
import { runningApps } from "./logs";
import { TOOL_DEFS } from "./tool-defs";
import { createTools } from "./tools";
import { runLoop, type LoopEvents, type LoopTool, type WireMessage } from "./assistant-loop";

/**
 * Who the assistant is where an app is named (the AI question, Settings' App permissions): its AI grant, limit and
 * spend are under this id. It is part of appOS, so its publisher is appOS's host, checked.
 */
const ID = "did:web:appos.assistant-ui.workers.dev:shell:developer";
export const DEV_ASSISTANT = { id: ID, bundleId: ID, verifiedId: ID, name: "Developer's assistant", key: "developer-assistant" };

/** What it may do: everything about a dev app but putting it on the home screen, which stays the person's button. */
const TOOLS = ["list_apps", "create_dev_app", "write_file", "read_file", "list_files", "delete_file", "open_app", "get_app_logs"];

const SYSTEM = `You are the assistant on appOS's Developer page. You help the person make and change their dev apps with your tools: do the work, don't describe how.

A dev app is a folder of text files that runs in the browser with no build step: plain HTML, CSS and ES modules. /index.html at the root is its page, and /favicon.svg its icon. Files are text only, so draw pictures as SVG. Keep an app in its own files rather than loading scripts or styles from other sites. Saving a file reloads the app in the preview beside the code.

To make an app, call create_dev_app, then write_file each file whole. To change one, read_file what you will change, then write_file it whole. get_app_logs shows what the app logged since, errors included.

Answer in a few plain sentences without Markdown: what you made or changed, and what to try.`;

/** One model call over a port, as an app's: the options in, the stream's parts out. Stopped, it throws the signal's reason. */
async function* call(options: Record<string, unknown>, signal: AbortSignal): AsyncGenerator<Record<string, unknown>> {
  signal.throwIfAborted();
  const { port1, port2 } = new MessageChannel();
  type Message = { part?: Record<string, unknown>; done?: true; error?: { code: string; message: string } };
  const waiting: Message[] = [];
  let wake = () => {};
  const stop = serveAi(port1, ID, {
    allowed: () => requestPermission(DEV_ASSISTANT, "ai"),
    onNotConfigured: () => askToSetUpAi(DEV_ASSISTANT),
    onOverLimit: () => askToRaiseLimit(DEV_ASSISTANT),
  });
  port2.onmessage = (e) => {
    waiting.push(e.data as Message);
    wake();
  };
  const onAbort = () => wake();
  signal.addEventListener("abort", onAbort);
  port2.postMessage({ op: "stream", options });
  try {
    for (;;) {
      signal.throwIfAborted();
      const m = waiting.shift();
      if (!m) {
        await new Promise<void>((resolve) => (wake = resolve));
        continue;
      }
      if (m.error) throw Object.assign(new Error(m.error.message), { code: m.error.code });
      if (m.done) return;
      if (m.part) yield m.part;
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    stop();
    port2.close();
  }
}

/**
 * Answers `text`, going on from `messages` (this conversation so far, which gets the question and each step).
 * `open` is the app on screen, so "this app" means it. A new app is opened as soon as it exists.
 */
export async function askDevAssistant(
  text: string,
  messages: WireMessage[],
  { open, navigate, signal, ...events }: { open?: { id: string; name: string }; navigate: (path: string) => void; signal: AbortSignal } & LoopEvents,
): Promise<void> {
  const impls = createTools({ navigate, runningApps });
  const tools: LoopTool[] = TOOL_DEFS.filter((t) => TOOLS.includes(t.name)).map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    run: async (input) => {
      const out = await impls[t.name](input);
      if (t.name === "create_dev_app") navigate((out as { viewer: string }).viewer);
      return out;
    },
  }));
  const system = { role: "system" as const, content: `${SYSTEM}\n\n${open ? `The app open now is "${open.name}", id ${open.id}.` : "No app is open now."}` };
  if (messages[0]?.role === "system") messages[0] = system;
  else messages.unshift(system);
  messages.push({ role: "user", content: [{ type: "text", text }] });
  await runLoop(call, messages, tools, events, signal);
}
