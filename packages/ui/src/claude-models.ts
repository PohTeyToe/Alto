// The Claude models Alto calls by itself, best first: what Chat and Ask Alto (assistant-look.ts) offer. Each says in its own
// words what one is good for.

export const CLAUDE = [
  { id: "claude-opus-5-6", name: "Opus 5.6" },
  { id: "claude-sonnet-5-6", name: "Sonnet 5.6" },
  { id: "claude-haiku-5-5", name: "Haiku 5.5" },
] as const;
export type ClaudeModel = (typeof CLAUDE)[number]["id"];

/** Models offered before: a kept pick of one asks what came after it, so it stays as dear. */
export const CLAUDE_REPLACED: Record<string, ClaudeModel> = {
  "claude-opus-5-5": "claude-opus-5-6",
  "claude-sonnet-5-5": "claude-sonnet-5-6",
};
