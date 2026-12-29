// The words in the box under an agent's conversation, not sent yet, in this tab: by its computer and its own id, so they
// come back in that conversation alone, however long it can't be opened (over a restart of the page too).
const at = (host: string, thread: string) => `draft ${host} ${thread}`;

export function draftOf(host: string, thread: string): string {
  try {
    return sessionStorage.getItem(at(host, thread)) ?? "";
  } catch {
    return "";
  }
}
export function keepDraft(host: string, thread: string, words: string): void {
  try {
    if (words) sessionStorage.setItem(at(host, thread), words);
    else sessionStorage.removeItem(at(host, thread));
  } catch {
    // Full, or not allowed: they are in the box alone.
  }
}
