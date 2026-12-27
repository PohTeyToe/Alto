// What the person asks for, picked in the composer, by the mode's own name or behind the plus: it sets what the assistant may do (assistant.ts), what a new
// conversation offers (ideas.ts) and what the page says.
import { BubbleChatQuestionIcon, LeftToRightListBulletIcon, PencilEdit02Icon, Wrench01Icon } from "@hugeicons/core-free-icons";

export type Mode = "build" | "edit" | "plan" | "ask";

/** `title`: over a new conversation. `hint`: in its empty box, and `more` in that of one that goes on. */
export const MODES = [
  { id: "build", label: "Build", icon: Wrench01Icon, about: "Make an app", title: "What do you want to make?", hint: "Describe an app", more: "Ask for a change" },
  { id: "edit", label: "Edit", icon: PencilEdit02Icon, about: "Change an app", title: "What do you want to change?", hint: "Say what to change", more: "Say what to change" },
  { id: "plan", label: "Plan", icon: LeftToRightListBulletIcon, about: "Think it through first", title: "What do you want to plan?", hint: "Say what it should do", more: "Say what to plan" },
  { id: "ask", label: "Ask", icon: BubbleChatQuestionIcon, about: "Changes nothing", title: "What do you want to know?", hint: "Ask a question", more: "Ask a question" },
] as const;

export const modeOf = (id: string | undefined) => MODES.find((m) => m.id === id) ?? MODES[0];
