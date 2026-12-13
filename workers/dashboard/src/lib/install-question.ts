/**
 * What appOS asks before it installs from a URL someone else named (an install link, an agent's tool call): the host
 * the bundle comes from, its publisher, and its address as it is, on one line. Nothing from the URL is decoded into
 * the words, so the URL can't write the question.
 */
export function installQuestion(url: string, asker: "A link" | "An agent"): string {
  let href: URL;
  try {
    href = new URL(url, location.href);
  } catch {
    return `Install an app from an address appOS can't read?\n\n${asker} asked appOS to install it.`;
  }
  const shown = `${href.origin}${href.pathname}`;
  const address = shown.length > 120 ? `${shown.slice(0, 117)}…` : shown;
  return `Install an app from ${href.host}?\n\n${address}\n\n${asker} asked appOS to install it. Install apps only from publishers you trust.`;
}
