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
  "first-board": ["get started", "first time", "quick start", "canvas", "whiteboard"],
  "stickies": ["sticky notes", "stickies", "post it"],
  "sign-in": ["log in", "login", "sign up", "signup", "register", "create account", "discord"],
  "sign-in#reset-a-forgotten-password": ["reset password", "forgot password"],
  "devices": ["mobile", "phone", "tablet", "android", "install alto", "sync", "sync files"],
  "devices#add-alto-to-an-iphone-or-ipad": ["iphone", "ipad", "ios"],
  "devices#get-the-mac-app": ["mac", "macos", "desktop app", "download alto"],
  "accounts#add-a-different-host": ["custom host", "bring your own host", "self hosting"],
  "files-and-drafts": ["files", "my files", "save", "library"],
  "copies-and-trash#export-data-zip": ["backup", "back up", "download a copy"],
  "copies-and-trash#find-a-missing-file": ["missing file", "lost file", "lost work", "changes disappeared"],
  "copies-and-trash#restore-from-trash": ["undelete", "recover deleted file"],
  "your-data#close-your-account": ["delete account", "account deletion"],
  "troubleshooting#one-app-won-t-start": ["app not loading", "app won’t open"],
  "troubleshooting#report-a-problem": ["support", "contact", "bug report", "feedback"],
  "alpha#costs-and-limits": ["free", "pricing", "cost", "price", "billing"],
  "alpha#where-to-take-extra-care": ["offline", "experimental", "unstable"],
  "ai-and-voice": ["api key", "apikey", "voice", "dictation"],
  "ai-and-voice#control-spending": ["spending limit", "budget"],
  "ai-and-voice#use-another-provider": ["ai gateway", "change provider"],
  "agents": ["codex", "claude code", "pair a phone", "connect computer"],
  "build-an-app": ["create an app", "develop an app"],
  "fork-an-app": ["fork", "remix"],
  "local-development": ["local dev", "alto dev"],
  "distribute": ["release", "sign an app", "update feed"],
  "file-format": ["web bundle", "wbn", "app.wbn", "sha256"],
};

const normalize = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const startsWord = (text: string, query: string) => (" " + text).includes(" " + query);
const contains = (text: string, phrase: string) => startsWord(text + " ", phrase + " ");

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
        const text = node.textContent.replace(/\s+/g, " ").trim();
        part.text += " " + text;
        part.body += " " + normalize(text);
      }
    }
  }
  return result;
}

let index: Passage[] | undefined;

function excerpt(text: string, query: string) {
  const pos = text.toLowerCase().indexOf(query);
  if (pos < 0 || query.length < 3) return;
  const start = pos > 36 ? text.indexOf(" ", pos - 35) + 1 : 0;
  const end = text.indexOf(" ", pos + query.length + 45);
  return (start > 0 ? "…" : "") + text.slice(start, end < 0 ? undefined : end).trim() + (end < 0 ? "" : "…");
}

export function results(query: string): Match[] {
  const raw = query.trim().toLowerCase();
  const phrase = normalize(raw).replace(/^(?:how (?:do i|can i|to)|where (?:is|are|can i find)|what is|can i) /, "").replace(/\bmy /g, "");
  if (!phrase) return frequent.flatMap((slug) => docs.filter((p) => p.slug === slug).map((doc) => ({ doc })));
  const words = [...new Set(phrase.split(" "))];
  const best = new Map<string, Match & { score: number }>();
  for (const p of index ??= passages()) {
    const key = p.doc.slug + (p.heading ? "#" + p.heading.id : "");
    const alias = names[key]?.some((name) => normalize(name) === phrase);
    let score = alias ? 80 : 0;
    if (!alias) {
      for (const word of words) {
        if (contains(p.label, word)) score += 8;
        else if (contains(p.title, word)) score += 7;
        else if (startsWord(p.label, word) || startsWord(p.title, word)) score += 5;
        else if (startsWord(p.body, word)) score += 2;
        else { score = 0; break; }
      }
      if (!score) continue;
      if (!p.heading) {
        if (p.title === phrase) score += 90;
        else if (p.title.startsWith(phrase + " ")) score += 52;
        else if (contains(p.title, phrase)) score += 26;
        else if (normalize(p.doc.slug) === phrase) score += 17;
        score++;
      } else if (p.label === phrase) score += 45;
      else if (contains(p.label, phrase)) score += 20;
      if (contains(p.body, phrase)) score += 7;
      if (/[.@:_-]/.test(raw) && p.text.toLowerCase().includes(raw)) score += 17;
      if (p.doc.category === "use") score += 3;
    }
    if (score > (best.get(p.doc.slug)?.score ?? 0)) {
      const show = !alias && !contains(p.title, phrase) && !contains(p.label, phrase);
      best.set(p.doc.slug, { doc: p.doc, heading: p.heading, score, excerpt: show ? excerpt(p.text, raw) : undefined });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 12);
}
