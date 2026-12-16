// A model's tool loop, for an assistant the shell runs itself (dev-assistant.ts): model calls until one answers
// without calling a tool, as appos.LanguageModel runs them for an app (packages/appos-client/src/language-model.ts).
// The messages and the stream parts are the AI SDK's (LanguageModelV4). No imports: the caller brings the model call
// and the tools.

export type WireMessage = { role: "system" | "user" | "assistant" | "tool"; content: unknown };

export interface LoopTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (input: Record<string, unknown>) => Promise<unknown>;
}

export interface LoopEvents {
  /** A piece of the answer's text. */
  text: (delta: string) => void;
  /** A tool the model called, once it ran: `error` is why it failed. */
  tool: (call: { name: string; input: Record<string, unknown>; error?: string }) => void;
}

/** The most model calls one question gets: enough to write an app's files and read back what they log. */
const MAX_STEPS = 24;

/**
 * Answers the last message of `messages`, which gets each step (the model's text and calls, the tools' results), so
 * the next question goes on from them. `call` is one model call: its options in, its stream parts out; a stopped call
 * throws the signal's reason.
 */
export async function runLoop(
  call: (options: Record<string, unknown>, signal: AbortSignal) => AsyncIterable<Record<string, unknown>>,
  messages: WireMessage[],
  tools: LoopTool[],
  events: LoopEvents,
  signal: AbortSignal,
): Promise<void> {
  const options = {
    maxOutputTokens: 16_000,
    tools: tools.map((t) => ({ type: "function", name: t.name, description: t.description, inputSchema: t.inputSchema })),
  };
  for (let step = 0; step < MAX_STEPS; step++) {
    const calls: { toolCallId: string; toolName: string; input: Record<string, unknown> }[] = [];
    let text = "";
    for await (const p of call({ ...options, prompt: messages }, signal)) {
      if (p.type === "text-delta") {
        text += p.delta as string;
        events.text(p.delta as string);
      } else if (p.type === "tool-call") {
        let input: Record<string, unknown> = {};
        try {
          input = JSON.parse((p.input as string) || "{}");
        } catch {}
        calls.push({ toolCallId: p.toolCallId as string, toolName: p.toolName as string, input });
      } else if (p.type === "error") throw p.error;
    }
    signal.throwIfAborted();
    const said: unknown[] = text ? [{ type: "text", text }] : [];
    for (const c of calls) said.push({ type: "tool-call", ...c });
    if (said.length) messages.push({ role: "assistant", content: said });
    if (!calls.length) return;

    const results: unknown[] = [];
    for (const c of calls) {
      let output: { type: string; value: unknown };
      let error: string | undefined;
      try {
        const tool = tools.find((t) => t.name === c.toolName);
        if (!tool) throw new Error(`There is no tool named ${c.toolName}.`);
        const value = await tool.run(c.input);
        output = { type: "json", value: value === undefined ? null : JSON.parse(JSON.stringify(value)) };
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        output = { type: "error-text", value: error };
      }
      results.push({ type: "tool-result", toolCallId: c.toolCallId, toolName: c.toolName, output });
      events.tool({ name: c.toolName, input: c.input, ...(error && { error }) });
    }
    // The results go in even when stopped between tools, so the conversation never ends on a call without one.
    messages.push({ role: "tool", content: results });
    signal.throwIfAborted();
  }
  throw new Error("That took more steps than one question gets. Ask again to carry on.");
}
