// What the person said to Chat elsewhere in Alto (a new tab's field, start/NewTabPane.tsx), from there until Chat has it
// in its box. It is theirs alone: under who they are, in this browser tab, so it outlives a reload and a sign-in, and it
// goes as they sign out (cloud.ts signOut). While Chat hasn't taken it, a toast has it, to copy (components/Said.tsx).
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Toast } from "alto-ui/kit/toasts";
import { onAccountChanged, onSignIn, personNow, useAccount } from "./cloud";
import { say } from "./say";
import { TOLD } from "./sign-in";

/** `mode`: one of Chat's (apps/chat/src/modes.ts). `id`: Chat takes each once. */
export interface Told {
  id: string;
  text: string;
  mode: "build" | "ask";
}
/** `of`: whose it is; nobody's until somebody is signed in, who has just come from that sign-in. */
type Kept = Told & { of: string | null };

/** How long Chat may take before the toast has it. */
const LATE_MS = 5_000;

let kept: Kept | undefined;
try {
  const was = JSON.parse(sessionStorage.getItem(TOLD) ?? "null") as Partial<Kept> | null;
  // One without an owner is from a build that didn't say whose it is.
  if (was?.id && was.text && was.of !== undefined) kept = was as Kept;
  else sessionStorage.removeItem(TOLD);
} catch {
  /* storage blocked */
}
const listeners = new Set<() => void>();
function set(next: Kept | undefined) {
  kept = next;
  try {
    if (next) sessionStorage.setItem(TOLD, JSON.stringify(next));
    else sessionStorage.removeItem(TOLD);
  } catch {
    // Blocked or full: it is in this page only.
  }
  for (const l of listeners) l();
}
// In another tab too.
onSignIn((now) => now === "signing-out" && kept && set(undefined));

/** Keeps it for Chat, whose page (pages/ChatOpen.tsx) opens with it in its box. */
export const tellAssistant = (what: Omit<Told, "id">) => set({ ...what, id: crypto.randomUUID(), of: personNow() ?? null });

/** What waits for Chat, of who is here now. */
export const toldAssistant = (): Told | undefined => (kept && (kept.of === null || kept.of === personNow()) ? kept : undefined);
// Who signs in is who said it signed out; another person's goes. Where a sign-in only ended, it waits for the same one.
onAccountChanged(() => {
  const who = personNow();
  if (kept && who && kept.of !== who) set(kept.of === null ? { ...kept, of: who } : undefined);
});
/** Chat has it, or the person does. */
export const forgetTold = (id: string) => void (kept?.id === id && set(undefined));

const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
const now = () => kept;

/** The toast that has it once Chat is late with it. Closed, it comes back with the next page, or the next try. */
export function useToldToast(): { toast?: Toast; onClose: () => void } {
  const any = useSyncExternalStore(subscribe, now, now);
  const account = useAccount();
  const told = any && toldAssistant();
  const [late, setLate] = useState<string>();
  const [closed, setClosed] = useState<string>();
  const id = told?.id;
  // Where Chat's page asks for a sign-in, it says that the words wait.
  const asks = account.status === "loading" || (account.status === "signed-out" && location.pathname === "/chat");
  useEffect(() => {
    if (!id || asks) return;
    const timer = setTimeout(() => setLate(id), LATE_MS);
    return () => clearTimeout(timer);
  }, [id, asks]);
  const text = told?.text;
  const toast = useMemo((): Toast | undefined => {
    if (!id || !text || asks || late !== id || closed === id) return undefined;
    const copy = () =>
      navigator.clipboard.writeText(text).then(
        () => (forgetTold(id), say("Copied. Paste it in Chat.")),
        () => say("Your message couldn't be copied.", true),
      );
    return { id: ID, text: "Your message isn't in Chat yet", detail: text.length > 60 ? `${text.slice(0, 60)}…` : text, action: { label: "Copy", run: () => void copy(), stays: true } };
  }, [id, text, asks, late, closed]);
  return { toast, onClose: () => setClosed(id) };
}
/** Its toast's, apart from the others' (components/Said.tsx). */
const ID = -2;
