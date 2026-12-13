// pr-summary's agent (its src/agent.ts) on the AI SDK: Claude with one bash tool over an in-memory filesystem holding
// the PR (just-bash, in the page), and write_summary, which runs pr-summary's page checks. The model is appOS's AI
// capability, so every call runs on the person's own Anthropic key under the app's daily spend limit.
import { generateText, jsonSchema, stepCountIs, tool, type LanguageModel, type ModelMessage } from "ai";
import { Bash } from "just-bash";
import { MAX_OUTPUT_TOKENS } from "../../../workers/dashboard/src/lib/ai-spend";
import { checkSummary } from "../vendor/src/check";
import { BLOCKS_DOC } from "../vendor/src/docs";
import { fetchPr, type PrRef } from "../vendor/src/github";
import { SYSTEM_PROMPT } from "../vendor/src/prompt";

export const MODEL = "claude-opus-5-5";

const MAX_TOOL_OUTPUT = 30_000;
const MAX_STEPS = 40;
/** Times the model is asked again when it stops without a page. */
const NUDGES = 2;

export type Progress = (line: string) => void;
export type Summary = { markdown: string; title: string; url: string; headSha: string; steps: number };

function truncate(s: string): string {
  return s.length <= MAX_TOOL_OUTPUT ? s : `${s.slice(0, MAX_TOOL_OUTPUT)}\n… (${s.length - MAX_TOOL_OUTPUT} more bytes cut; narrow the command with head, sed -n or grep)`;
}

/** Runs the agent over files already laid out as /pr; answers the accepted page. */
export async function runAgent(
  model: LanguageModel,
  files: Record<string, string>,
  task: string,
  { log = () => {}, signal }: { log?: Progress; signal?: AbortSignal } = {},
): Promise<{ markdown: string; steps: number }> {
  const bash = new Bash({ files: { ...files, "/docs/blocks.md": BLOCKS_DOC }, cwd: "/pr" });
  let done: string | undefined;
  let steps = 0;
  const tools = {
    bash: tool({
      description: "Run a bash command over the PR's files (/pr) and scratch space (/tmp). Common coreutils, grep, sed, awk, find, jq.",
      inputSchema: jsonSchema<{ command: string }>({
        type: "object",
        properties: { command: { type: "string" } },
        required: ["command"],
        additionalProperties: false,
      }),
      execute: async ({ command }) => {
        log(`$ ${command.split("\n")[0]!.slice(0, 120)}`);
        const r = await bash.exec(command);
        const out = [r.stdout, r.stderr && `stderr: ${r.stderr}`, r.exitCode ? `exit ${r.exitCode}` : ""].filter(Boolean).join("\n");
        return truncate(out || "(no output)");
      },
    }),
    write_summary: tool({
      description: "Submit the finished one-page summary as markdown. Call once, at the end. Returns an error to fix if a review block's JSON is invalid.",
      inputSchema: jsonSchema<{ markdown: string }>({
        type: "object",
        properties: { markdown: { type: "string", description: "The whole page." } },
        required: ["markdown"],
        additionalProperties: false,
      }),
      execute: async ({ markdown }) => {
        const md = markdown.trim();
        const problem = md ? checkSummary(md) : "markdown is empty.";
        if (problem) {
          log(`write_summary sent back: ${problem}`);
          throw new Error(problem);
        }
        done = md;
        return "Saved.";
      },
    }),
  };

  const messages: ModelMessage[] = [{ role: "user", content: task }];
  for (let nudge = 0; nudge <= NUDGES && !done; nudge++) {
    if (nudge) messages.push({ role: "user", content: "Call write_summary with the page." });
    const result = await generateText({
      model,
      system: SYSTEM_PROMPT,
      messages,
      tools,
      // The most appOS's cloud lets a call write; a page is well under that.
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      stopWhen: [stepCountIs(MAX_STEPS - steps), () => done !== undefined],
      // Anthropic's automatic prompt caching, as pr-summary sets it: each turn reads the last one's prefix.
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
      abortSignal: signal,
    });
    steps += result.steps.length;
    messages.push(...result.response.messages);
    if (steps >= MAX_STEPS) break;
  }
  if (!done) throw new Error(`No summary after ${steps} steps.`);
  return { markdown: `${done}\n`, steps };
}

/** Fetches the PR as the person (through appOS's GitHub, or their pasted token: src/github.ts) and summarizes it. */
export async function summarize(ref: PrRef, githubToken: string, model: LanguageModel, opts: { log?: Progress; signal?: AbortSignal } = {}): Promise<Summary> {
  const log = opts.log ?? (() => {});
  log(`Reading ${ref.owner}/${ref.repo}#${ref.pr} from GitHub…`);
  const { files, meta } = await fetchPr(ref, githubToken);
  log(`Read ${Object.keys(files).length} files. Claude is exploring the PR.`);
  const { markdown, steps } = await runAgent(model, files, `Summarize ${ref.owner}/${ref.repo}#${ref.pr}.`, opts);
  return { markdown, title: meta.title, url: meta.url, headSha: meta.headSha, steps };
}
