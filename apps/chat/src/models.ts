// The models Chat can ask. A Claude model is
// Alto's own to call. A GPT one is the AI Gateway app's (apps/aigateway), with the person's OpenAI key: without that
// app holding the AI gateway role, Alto would answer with its cheapest Claude model, so the picker doesn't offer it then,
// and one picked before gives way to Chat's default (askable). Alto tells Chat whether an app holds it (gateway.ts).
import { CLAUDE, CLAUDE_REPLACED, type ClaudeModel } from "alto-ui/claude-models";

interface ChatModel {
  /** The model as a call names it: a Claude id, or "openai/…" for the gateway. */
  id: string;
  name: string;
  description: string;
  /** Only the AI Gateway app can call it. */
  gateway?: true;
}

const ABOUT: Record<ClaudeModel, string> = { "claude-opus-5-6": "Best at writing apps", "claude-sonnet-5-6": "Quicker, costs less", "claude-haiku-5-5": "Quickest, costs least" };
export const CLAUDE_MODELS: ChatModel[] = CLAUDE.map((m) => ({ ...m, description: ABOUT[m.id] }));

export const GPT_MODELS: ChatModel[] = [
  { id: "openai/gpt-6.2-sol", name: "GPT-6.2 Sol", description: "OpenAI's, with your key", gateway: true },
  { id: "openai/gpt-6-luna", name: "GPT-6 Luna", description: "Quicker, costs less", gateway: true },
];

/** The model Chat asks until the person picks another. */
export const DEFAULT_CHAT_MODEL = CLAUDE_MODELS[0]!.id;

/** Models Chat offered before: a kept pick of one asks what came after it, so it stays as dear, and on the same key. */
const REPLACED: Record<string, string> = {
  ...CLAUDE_REPLACED,
  "openai/gpt-5": "openai/gpt-6.2-sol",
  "openai/gpt-5-mini": "openai/gpt-6-luna",
};

/** The model with this id, or the one that replaced it, else the default one. */
export const chatModel = (id: string): ChatModel => [...CLAUDE_MODELS, ...GPT_MODELS].find((m) => m.id === (REPLACED[id] ?? id)) ?? CLAUDE_MODELS[0]!;

/** The model a pick asks, with or without an app in the AI gateway role. Undefined, not known yet: as picked. */
export const askable = (pick: string, gateway: boolean | undefined): string => {
  const m = chatModel(pick);
  return m.gateway && gateway === false ? DEFAULT_CHAT_MODEL : m.id;
};
