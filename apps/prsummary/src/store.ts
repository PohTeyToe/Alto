// What PR Summaries keeps, in its own origin's localStorage on this device: the summaries written so far (newest
// first, at most MAX), and a GitHub token only if the person pasted one (the fallback while appOS has no GitHub).
export type Saved = { key: string; ref: string; title: string; url: string; headSha: string; markdown: string; at: number };

const TOKEN = "prsummary:github-token";
const SUMMARIES = "prsummary:summaries";
const MAX = 100;

export const loadToken = () => localStorage.getItem(TOKEN) ?? "";
export const saveToken = (token: string) => localStorage.setItem(TOKEN, token);

export function loadSummaries(): Saved[] {
  try {
    const list = JSON.parse(localStorage.getItem(SUMMARIES) ?? "[]");
    return Array.isArray(list) ? list.filter((s): s is Saved => typeof s?.key === "string" && typeof s?.markdown === "string") : [];
  } catch {
    return [];
  }
}

export const saveSummaries = (list: Saved[]) => localStorage.setItem(SUMMARIES, JSON.stringify(list.slice(0, MAX)));
