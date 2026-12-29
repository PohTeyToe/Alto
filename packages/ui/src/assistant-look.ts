// How Ask Alto is set in an app on this device, whichever file it is open on: the model that answers and how long it
// thinks, whether it may change what it is about, and where its card is and how large.
import { useSyncExternalStore } from "react";
import { CLAUDE, CLAUDE_REPLACED, type ClaudeModel } from "./claude-models";
import { keep, kept } from "./storage/kept";

const ABOUT: Record<ClaudeModel, string> = { "claude-opus-5-6": "Most capable", "claude-sonnet-5-6": "Quicker", "claude-haiku-5-5": "Quickest" };
/** The models it offers: Alto's own to call. GPT is Chat's alone: Alto tells no other app whether the person has it. */
export const MODELS = CLAUDE.map((m) => ({ ...m, about: ABOUT[m.id] }));
/** How long the model thinks before it answers. Without one, as long as it does by itself. */
export const THINKING = [
  { value: undefined, name: "Automatic" },
  { value: "low", name: "Low" },
  { value: "medium", name: "Medium" },
  { value: "high", name: "High" },
] as const;

export type AssistantLook = {
  model: string;
  thinking?: "low" | "medium" | "high";
  /** It only answers: it changes nothing. */
  asks?: boolean;
  /** Open, it is a panel at the page's right. Else its card floats over the page. */
  panel?: boolean;
  /** Where the card was dragged: how far from the page's right and lower edge. Without it, in the corner. */
  at?: { right: number; bottom: number };
  /** The size the card was dragged to, each way by itself, and how wide the panel was. Without them, the usual ones. */
  width?: number;
  height?: number;
  wide?: number;
};
const KEY = "ask-alto";
const was = kept<Partial<AssistantLook>>(KEY);
let look: AssistantLook = { ...was, model: MODELS.find((m) => m.id === (CLAUDE_REPLACED[was?.model ?? ""] ?? was?.model))?.id ?? "claude-sonnet-5-6" };
const hear = new Set<() => void>();

export const assistantLook = (): AssistantLook => look;
export function setAssistantLook(to: Partial<AssistantLook>) {
  look = { ...look, ...to };
  keep(KEY, look);
  for (const fn of [...hear]) fn();
}
export const useAssistantLook = (): AssistantLook =>
  useSyncExternalStore((fn) => (hear.add(fn), () => void hear.delete(fn)), assistantLook, assistantLook);
