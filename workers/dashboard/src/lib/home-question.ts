// Alto's own words where an app opens and a host that may have its file doesn't answer (files.ts goWithout): the person
// tries again, or goes on without it. And once that host is back with a file of the app after all (files.ts sayOther):
// which one the app opens, and the way to the other. PermissionPrompts shows both.
import type { AppSummary } from "./apps";
import { promptQueue } from "./prompt-queue";

type OfApp = Pick<AppSummary, "name" | "icon" | "key">;

export type HomePrompt = { id: number; app: OfApp } & (
  | {
      /** The hosts out of reach. */
      missing: string[];
      /** Going on without them, on the button, and what is there meanwhile. */
      without: string;
      there?: string;
      /** Asks them again: the ones that still don't answer, or none once the app's file is found. */
      look: () => Promise<string[]>;
      other?: undefined;
      answer: (go: "again" | "without" | undefined) => void;
    }
  | {
      /** Where the other file is and where the one the app opens is, inside a sentence. */
      other: string;
      opens: string;
      answer: (go: "other" | undefined) => void;
    }
);
type Ask = Extract<HomePrompt, { missing: string[] }>;
type Tell = Extract<HomePrompt, { opens: string }>;

const prompts = promptQueue<{ id: number; app: OfApp; answer: (go: string | undefined) => void }>();
export const currentHomePrompt = prompts.current;
export const onHomePrompts = prompts.on;
export const answerHomePrompt = prompts.answer;

export const askWithout = async (ask: Omit<Ask, "id" | "answer">) => (await prompts.ask(ask))[0] as "again" | "without" | undefined;
export const tellOther = async (tell: Omit<Tell, "id" | "answer">) => (await prompts.ask(tell))[0] === "other";
