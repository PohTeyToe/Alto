// "Mail's update wants to reach: api.example.com": a newer build whose appos.network lists hosts the installed one
// doesn't waits for this answer (updates.ts askHeld). appOS's own dialog (PermissionPrompts' NetworkUpdateDialog).

import { promptQueue } from "./prompt-queue";

export interface NetworkUpdatePrompt {
  id: number;
  appName: string;
  icon?: string;
  appKey: string;
  /** The installed release and the held one, as App info says them. */
  from: string;
  to: string;
  /** The hosts it adds, as hostsText says them. */
  hosts: string;
  answer: (allow: boolean) => void;
}

const prompts = promptQueue<NetworkUpdatePrompt>();
export const currentNetworkPrompt = prompts.current;
export const onNetworkPrompts = prompts.on;
/** The dialog's answer; dismissed is Not now. */
export const answerNetworkPrompt = prompts.answer;

export async function askNetworkUpdate(prompt: Omit<NetworkUpdatePrompt, "id" | "answer">): Promise<boolean> {
  const [allow] = await prompts.ask(prompt);
  return allow;
}
