// The AI key that Alto's assistant answers with: whether one is still needed, for its own page (runtime/sandbox/messages/watches.ts
// alto:ai-key), and Alto's window for it, opened from there. That page never gets the key, nor a word about it but this yes or no.
import { asker, askKey, saveKey, type KeyAsked, type KeyThen } from "../../account/key-ask";
import { loadRoles, onRolesChanged } from "../../account/roles-account";
import { loadCloudAi, onCloudAiChanged } from "../../runtime/capabilities/ai-account";
import { promptQueue } from "../../runtime/permissions/prompt-queue";

/** The key, as Settings names it too, and what it is for. */
export const AI_KEY: { label: string; then: KeyThen } = { label: "Anthropic API key", then: { kind: "ai", field: "anthropicKey" } };
export const saveAiKey = (key: string, who: string | null) => saveKey(AI_KEY.then, key, who);

/** The window for a key, or what to say of one that wasn't saved (ai-key-dialog.tsx). */
export interface KeyQuestion {
  id: number;
  /** The window a press opened already. */
  asked: KeyAsked;
  /** Who pressed: the key is theirs alone. */
  who: string | null;
  answer: () => void;
}
const questions = promptQueue<KeyQuestion>();
export const currentKeyQuestion = questions.current;
export const onKeyQuestions = questions.on;
export const answerKeyQuestion = questions.answer;

/** Opens the window, right at the person's press on "Add a key" in the assistant's page. One at a time. */
export function addAiKey(): void {
  if (questions.current()) return;
  const who = asker();
  void questions.ask({ asked: askKey(AI_KEY.label, AI_KEY.then), who });
}

/**
 * Tells whether the assistant's answers need an AI key that isn't there, now and as that changes, until the function it answers is
 * called: none is saved in the person's account, and no app of theirs has the AI gateway role, whose own keys would serve. While
 * that can't be read, or nobody is signed in, it tells nothing.
 */
export function watchKeyNeeded(tell: (needed: boolean) => void): () => void {
  let over = false;
  let told: boolean | undefined;
  const look = async () => {
    const [ai, roles] = await Promise.all([loadCloudAi(), loadRoles()]);
    if (over || !ai || !(ai.key.saved || roles)) return;
    const needed = !ai.key.saved && !roles?.holders["ai-gateway"];
    if (needed !== told) tell((told = needed));
  };
  const offs = [onCloudAiChanged(() => void look()), onRolesChanged(() => void look())];
  void look();
  return () => {
    over = true;
    for (const off of offs) off();
  };
}
