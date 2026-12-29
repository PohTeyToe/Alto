// What the chat's Suggestions button offers to ask about a page (alto-ui/ask-alto): by what is on it, and by what the person has selected in it.
import { AiIdeaIcon, Calendar03Icon, CheckListIcon, File01Icon, HelpCircleIcon, LeftToRightListBulletIcon, PencilEdit02Icon, SmileIcon, TextCheckIcon, TextIcon, UserMultipleIcon } from "@hugeicons/core-free-icons";
import type { Suggested } from "alto-ui/ask-alto";

export const SUGGESTED = {
  read: [
    { icon: File01Icon, label: "Summarize this page" },
    { icon: LeftToRightListBulletIcon, label: "List the main points" },
    { icon: HelpCircleIcon, label: "Find questions it leaves open" },
  ],
  blank: [
    { icon: PencilEdit02Icon, label: "Write a page about…", begins: "Write a page about " },
    { icon: Calendar03Icon, label: "Plan my week" },
    { icon: CheckListIcon, label: "Start a to-do list" },
    { icon: UserMultipleIcon, label: "Set up meeting notes" },
  ],
  written: [
    { icon: File01Icon, label: "Summarize this page" },
    { icon: PencilEdit02Icon, label: "Continue writing" },
    { icon: TextCheckIcon, label: "Fix the spelling and grammar" },
    { icon: TextIcon, label: "Make it shorter" },
    { icon: CheckListIcon, label: "Turn it into to-dos" },
    { icon: SmileIcon, label: "Pick a title and an icon" },
  ],
  selected: [
    { icon: TextIcon, label: "Make this shorter" },
    { icon: PencilEdit02Icon, label: "Rewrite this more clearly" },
    { icon: LeftToRightListBulletIcon, label: "Turn this into a list" },
    { icon: HelpCircleIcon, label: "Explain this" },
    { icon: AiIdeaIcon, label: "Give me ideas from this" },
  ],
} satisfies Record<string, Suggested[]>;
