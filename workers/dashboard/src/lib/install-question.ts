// What appOS asks before it installs from a URL someone else named (an install link, an agent's tool call). The
// question is appOS's own dialog (PermissionPrompts' UrlInstallDialog), and the address shows whole, as text in a box
// of its own, so the URL can't write the question's words or hide its query.

/** Where an install from a URL may come from: https, or http on this machine. Anything else (data:, blob:, javascript:) isn't asked about. */
export function installSource(url: string): URL | undefined {
  let href: URL;
  try {
    href = new URL(url, location.href);
  } catch {
    return undefined;
  }
  const local = href.hostname === "localhost" || href.hostname === "127.0.0.1" || href.hostname.endsWith(".localhost");
  return href.protocol === "https:" || (href.protocol === "http:" && local) ? href : undefined;
}

export interface UrlInstallPrompt {
  id: number;
  /** Who asked: an install link, or an agent through appOS's tools. */
  asker: "link" | "agent";
  /** The address, checked (installSource), whole. */
  url: URL;
  answer: (install: boolean) => void;
}

let queue: UrlInstallPrompt[] = [];
let seq = 0;
const listeners = new Set<() => void>();

export const currentUrlInstallPrompt = (): UrlInstallPrompt | undefined => queue[0];

export function onUrlInstallPrompts(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The dialog's answer; dismissed is a no. */
export function answerUrlInstallPrompt(id: number, install: boolean) {
  const p = queue.find((q) => q.id === id);
  if (!p) return;
  queue = queue.filter((q) => q.id !== id);
  p.answer(install);
  listeners.forEach((fn) => fn());
}

/** Asks the person whether to install from `url`: false at once for an address installSource refuses. */
export function askToInstallFrom(url: string, asker: UrlInstallPrompt["asker"]): Promise<boolean> {
  const checked = installSource(url);
  if (!checked) return Promise.resolve(false);
  return new Promise((resolve) => {
    queue.push({ id: ++seq, asker, url: checked, answer: resolve });
    listeners.forEach((fn) => fn());
  });
}
