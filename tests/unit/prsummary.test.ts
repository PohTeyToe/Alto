// PR Summaries' agent (apps/prsummary/src/agent.ts): pr-summary's loop on the AI SDK, with a scripted model.
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { runAgent } from "../../apps/prsummary/src/agent";

const PAGE = "# Composer: drafts survive a reload\n\n## What\nBefore, a reload lost the draft. Now it comes back.\n";

type Call = { name: string; input: Record<string, unknown> };

/** A model that answers each turn with the next scripted tool calls, and records the tool results it was sent. */
function scripted(turns: Call[][]) {
  const seen: unknown[] = [];
  let i = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      seen.push(options.prompt.at(-1));
      const calls = turns[i++] ?? [];
      return {
        content: calls.map((c, n) => ({ type: "tool-call" as const, toolCallId: `t${i}-${n}`, toolName: c.name, input: JSON.stringify(c.input) })),
        finishReason: { unified: calls.length ? ("tool-calls" as const) : ("stop" as const), raw: undefined },
        usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } },
        warnings: [],
      };
    },
  });
  return { model, seen, turns: () => i };
}

describe("PR Summaries agent", () => {
  it("runs bash over /pr and returns the page write_summary accepts", async () => {
    const { model, seen } = scripted([
      [{ name: "bash", input: { command: "cat description.md" } }],
      [{ name: "write_summary", input: { markdown: PAGE } }],
    ]);
    const out = await runAgent(model, { "/pr/description.md": "Keeps drafts." }, "Summarize o/r#1.");
    expect(out.markdown).toBe(PAGE.trim() + "\n");
    expect(JSON.stringify(seen[1])).toContain("Keeps drafts.");
  });

  it("sends a page that fails pr-summary's checks back to the model", async () => {
    const { model, seen } = scripted([
      [{ name: "write_summary", input: { markdown: "no title" } }],
      [{ name: "write_summary", input: { markdown: PAGE } }],
    ]);
    const out = await runAgent(model, {}, "Summarize o/r#1.");
    expect(out.markdown).toBe(PAGE.trim() + "\n");
    expect(JSON.stringify(seen[1])).toContain("The title must be a # heading");
  });

  it("asks again when the model stops without a page, then gives up", async () => {
    const { model, turns } = scripted([[], [{ name: "write_summary", input: { markdown: PAGE } }]]);
    expect((await runAgent(model, {}, "x")).markdown).toBe(PAGE.trim() + "\n");
    expect(turns()).toBe(2);
    await expect(runAgent(scripted([]).model, {}, "x")).rejects.toThrow(/No summary/);
  });
});
