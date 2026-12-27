// Local search, one destination per article. Prefer the main guide to a matching subheading
// elsewhere. Keep app names, CLI flags, SDK calls and error messages searchable in the body too.
import articles from "virtual:doc-articles";
import docs from "virtual:docs";
import { docPath, type Doc } from "./doc-list";

type Match = { doc: Doc; heading?: Doc["headings"][number]; excerpt?: string };
type Passage = Match & { title: string; label: string; text: string; body: string };
const frequent = ["first-board", "sign-in", "sharing", "troubleshooting", "build-an-app", "local-development", "embed-an-app"];

export const destination = ({ doc, heading }: Match) => docPath(doc) + (heading ? "#" + heading.id : "");

// Vocabulary people use before they know what Alto calls a feature.
const names: Record<string, string[]> = {
  "what-is-alto": ["alto", "overview"],
  "first-board": ["get started", "first time", "quick start", "canvas", "whiteboard", "draw an arrow"],
  "apps": ["app store", "install an app", "explore", "download apps"],
  "apps#hide-or-remove-an-app": ["uninstall", "uninstall app"],
  "pages-comments": ["pages", "add a comment", "comments", "checklist"],
  "slides-deck": ["slides", "slide show", "presentation", "make a presentation"],
  "frame-export": ["frame", "export a picture"],
  "sharing": ["sharing", "join a file", "share a link"],
  "sharing#open-an-invitation": ["accept invite", "join a friend", "invitation", "switch account", "file address"],
  "sharing#invite-someone": ["invite a friend", "add people", "invite only"],
  "sharing#stop-sharing": ["revoke link", "remove someone", "remove access"],
  "stickies": ["sticky notes", "stickies", "post it"],
  "sign-in": ["log in", "login", "sign up", "signup", "register", "create account", "discord", "join discord", "switch accounts"],
  "sign-in#when-sign-in-stops": ["login failed", "cant sign in", "cant log in", "sign in problem"],
  "sign-in#reset-a-forgotten-password": ["reset password", "forgot password"],
  "devices": ["mobile", "phone", "tablet", "install alto", "sync", "sync files", "new phone", "new computer", "new laptop", "sync devices", "change devices"],
  "devices#add-alto-to-an-iphone-or-ipad": ["iphone", "ipad", "ios"],
  "devices#add-alto-to-android": ["android", "install android"],
  "devices#if-you-lose-a-device": ["lost device", "lost phone", "lost laptop", "stolen phone", "remote sign out"],
  "devices#choose-where-notifications-appear": ["notifications", "push notifications", "stop notifications"],
  "devices#get-the-mac-app": ["mac", "macos", "desktop app", "download alto", "install mac app"],
  "accounts#see-what-takes-up-space": ["storage", "storage full", "out of space", "not enough space", "disk space", "quota", "limit reached"],
  "accounts#free-up-file-storage": ["free up space", "free space", "clear storage"],
  "accounts#add-a-different-host": ["custom host", "bring your own host", "self hosting"],
  "files-and-drafts": ["files", "file", "save", "library", "drafts", "unnamed files"],
  "files-and-drafts#find-an-unnamed-draft": ["app drafts", "draft files", "untitled"],
  "copies-and-trash#export-data-zip": ["backup", "back up", "download a copy", "export data"],
  "troubleshooting#my-file-is-missing": ["missing file", "lost file", "lost work", "lost changes", "board disappeared", "changes disappeared", "file disappeared", "file is gone"],
  "troubleshooting#an-app-disappeared-from-home": ["missing app", "hidden app", "app disappeared", "restore app"],
  "troubleshooting#someone-can-t-see-my-edits": ["missing changes", "not syncing", "file not syncing", "cant see changes", "not updating"],
  "troubleshooting#i-can-t-save": ["cant save", "wont save", "not saving", "save failed"],
  "your-data#leave-a-shared-computer": ["sign out", "log out", "logout", "shared computer"],
  "copies-and-trash#restore-from-trash": ["undelete", "recover deleted file"],
  "your-data#close-your-account": ["delete account", "account deletion"],
  "troubleshooting#one-app-won-t-start": ["app not loading", "app won’t open"],
  "troubleshooting#report-a-problem": ["support", "contact", "bug report", "feedback"],
  "alpha#costs-and-limits": ["free", "pricing", "cost", "price", "billing"],
  "alpha#where-to-take-extra-care": ["offline", "no internet", "experimental", "unstable"],
  "app-permissions": ["permissions", "reset permissions", "access settings"],
  "ai-and-voice": ["api key", "api keys", "apikey", "voice", "dictation", "microphone"],
  "ai-and-voice#control-spending": ["spending limit", "budget", "ai costs"],
  "ai-and-voice#use-another-provider": ["ai gateway", "change provider"],
  "agents": ["codex", "claude code", "pair a phone", "phone pairing", "connect computer"],
  "agents#stop-work": ["stop agent", "cancel agent", "end session"],
  "connect-an-agent": ["connect chatgpt", "remote mcp", "add mcp server"],
  "build-an-app": ["create an app", "develop an app", "make own app"],
  "make-an-app": ["make an app with ai", "generate app", "build with ai"],
  "embed-an-app": ["embed on website", "host an app"],
  "fork-an-app": ["fork", "remix"],
  "local-development": ["local dev", "alto dev"],
  "distribute": ["release", "sign an app", "signing key", "app key", "update feed"],
  "file-format": ["web bundle", "wbn", "app.wbn", "sha256"],
};

const normalize = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const startsWord = (text: string, query: string) => (" " + text).includes(" " + query);
const contains = (text: string, phrase: string) => startsWord(text + " ", phrase + " ");

// A table row is more useful than a slice spanning the tail and head of two unrelated methods.
function textOf(node: Element) {
  if (node.matches("table, .doc-table")) {
    return Array.from(node.querySelectorAll("tr"), (row) =>
      Array.from(row.children, (cell) => cell.textContent.trim()).join(" · ")
    ).join("\n");
  }
  if (node.matches("ol, ul")) return Array.from(node.children, (item) => item.textContent.trim()).join("\n");
  return node.textContent.trim();
}

/** Reading from a template keeps screenshots and other resources inert. */
function passages() {
  const template = document.createElement("template");
  const result: Passage[] = [];
  for (const doc of docs) {
    const title = normalize(doc.title);
    let part: Passage = { doc, title, label: "", text: "", body: normalize(doc.group + " " + doc.slug) };
    result.push(part);
    template.innerHTML = articles[doc.slug];
    for (const node of template.content.children) {
      if (node.matches("h2, h3")) {
        part = { doc, title, heading: doc.headings.find((h) => h.id === node.id), label: normalize(node.textContent), text: "", body: "" };
        result.push(part);
      } else {
        const text = textOf(node);
        part.text += "\n" + text;
        part.body += " " + normalize(text);
      }
    }
  }
  return result;
}

let index: Passage[] | undefined;

function excerpt(text: string, query: string) {
  if (query.length < 3) return;
  const line = text.split("\n").find((l) => l.toLowerCase().includes(query))?.trim();
  if (!line) return;
  const pos = line.toLowerCase().indexOf(query);
  const start = pos > 36 ? line.indexOf(" ", pos - 35) + 1 : 0;
  const end = line.indexOf(" ", pos + query.length + 52);
  return (start > 0 && start < pos ? "…" : "") + line.slice(start < pos ? start : 0, end < 0 ? undefined : end).trim() + (end < 0 ? "" : "…");
}

function phraseFor(raw: string) {
  return normalize(raw)
    .replace(/^(?:how (?:do i|can i|to|much does alto)|where (?:is|are|can i find)|what (?:is|happens if i)|can i) /, "")
    .replace(/\bmy /g, "")
    .replace(/\bon (android|iphone|ipad|mac)$/, "$1")
    .trim();
}

/** A query as it is looked up: no () after a name nor sentence marks after a word, and "iphone/ipad" is two words. */
const cleaned = (query: string) =>
  query.trim().toLowerCase().split(/\s+/).map((word) => word.replace(/(?:\(\)|[?!,.;:])+$/, "").replace(/^\p{L}+(?:\/\p{L}+)+$/u, (both) => both.replaceAll("/", " "))).join(" ").trim();

/** Words whose punctuation is part of a name: "alto.files" must not match "files in Alto". */
const isSymbol = (word: string) => /^(?:@|--|_|\/)\w|\w[.:/]\w/.test(word);

export function results(query: string): Match[] {
  const raw = cleaned(query);
  const symbols = raw.split(" ").filter(isSymbol);
  const exact = matches(raw, symbols);
  // No page has the name letter for letter: its words may still lead somewhere.
  return exact.length || !symbols.length ? exact : matches(raw, []);
}

/** `symbols`: the query's words that count only letter for letter. Its other words match as words. */
function matches(raw: string, symbols: string[]): Match[] {
  const phrase = phraseFor(raw);
  if (!phrase) return frequent.flatMap((slug) => docs.filter((p) => p.slug === slug).map((doc) => ({ doc })));
  const words = [...new Set(phrase.split(" "))];
  const parts = new Set(symbols.flatMap((s) => normalize(s).split(" ")));
  /** The name is all that was asked for: its reference comes first. With more words, the guides about them do. */
  const named = symbols.length === 1 && normalize(symbols[0]) === phrase;
  const best = new Map<string, Match & { score: number }>();
  for (const p of index ??= passages()) {
    const key = p.doc.slug + (p.heading ? "#" + p.heading.id : "");
    const alias = names[key]?.some((name) => normalize(name) === phrase);
    let score = alias ? 88 : 0;
    if (!alias) {
      const text = p.text.toLowerCase();
      const name = (p.heading?.title ?? p.doc.title).toLowerCase();
      if (!symbols.every((s) => text.includes(s) || name.includes(s))) continue;
      let found = true;
      for (const word of words) {
        if (contains(p.label, word)) score += 8;
        else if (contains(p.title, word)) score += 7;
        else if (startsWord(p.label, word) || startsWord(p.title, word)) score += 5;
        else if (startsWord(p.body, word)) score += 2;
        else if (!parts.has(word)) { found = false; break; }
      }
      if (!found) continue;
      if (!p.heading) {
        if (p.title === phrase) score += 90;
        else if (p.title.startsWith(phrase + " ")) score += 52;
        else if (contains(p.title, phrase)) score += 26;
        else if (normalize(p.doc.slug) === phrase) score += 17;
        score++;
      } else if (p.label === phrase) score += 45;
      else if (contains(p.label, phrase)) score += 20;
      if (contains(p.body, phrase)) score += 7;
      if (named && p.doc.category === "api") {
        score += 22;
        // Prefer the method's own row to a passing mention in a summary or example.
        if (text.includes("\n" + symbols[0]) || text.includes("\nawait " + symbols[0])) score += 12;
      }
      if (/^alto /.test(raw) && text.includes(raw)) score += 20;
      if (p.doc.category === "use") score += 3;
    }
    if (score > (best.get(p.doc.slug)?.score ?? 0)) {
      const show = !alias && !contains(p.title, phrase) && !contains(p.label, phrase);
      best.set(p.doc.slug, { doc: p.doc, heading: p.heading, score, excerpt: show ? excerpt(p.text, raw) ?? (symbols[0] && excerpt(p.text, symbols[0])) : undefined });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 12);
}
