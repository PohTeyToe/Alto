// Local search, one destination per article. Prefer the main guide to a matching subheading
// elsewhere. Keep app names, CLI flags, SDK calls and error messages searchable in the body too.
import articles from "virtual:doc-articles";
import docs from "virtual:docs";
import { docPath, type Doc } from "./doc-list";
import { docTerms } from "./doc-terms";

type Match = { doc: Doc; heading?: Doc["headings"][number]; excerpt?: string; mark?: RegExp };
type Passage = Match & { title: string; label: string; terms: string[]; text: string; body: string };
const frequent = ["first-board", "sign-in", "sharing", "troubleshooting", "build-an-app", "local-development", "embed-an-app"];

export const destination = ({ doc, heading }: Match) => docPath(doc) + (heading ? "#" + heading.id : "");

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
function makeIndex() {
  const template = document.createElement("template");
  const passages: Passage[] = [];
  const vocabulary = new Set<string>();
  const articlesPerWord = new Map<string, number>();
  for (const doc of docs) {
    const title = normalize(doc.title);
    function section(id?: string) {
      const heading = doc.headings.find((h) => h.id === id);
      const terms = (docTerms[doc.slug + (id ? "#" + id : "")] ?? []).map(normalize);
      const label = heading ? normalize(heading.title) : "";
      const body = heading ? "" : normalize(doc.group + " " + doc.slug);
      for (const text of [title, label, ...terms]) for (const word of text.split(" ")) vocabulary.add(word);
      const p = { doc, heading, title, label, terms, body, text: "" };
      passages.push(p);
      return p;
    }
    let part = section();
    template.innerHTML = articles[doc.slug];
    const words = new Set<string>();
    for (const node of template.content.children) {
      for (const word of normalize(node.textContent).split(" ")) words.add(word);
      if (node.matches("h2, h3")) {
        part = section(node.id);
      } else {
        const text = textOf(node);
        part.text += "\n" + text;
        part.body += " " + normalize(text);
      }
    }
    for (const word of words) articlesPerWord.set(word, (articlesPerWord.get(word) ?? 0) + 1);
  }
  return { passages, vocabulary, articlesPerWord };
}

let index: ReturnType<typeof makeIndex> | undefined;

// A missing or extra letter, a substitution, or two letters typed in the wrong order.
function oneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) ++i;
  if (a.length !== b.length) return a.slice(i + Number(a.length > b.length)) === b.slice(i + Number(b.length > a.length));
  return a.slice(i + 1) === b.slice(i + 1)
    || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/** The passage's line with the most of what was found, around the first of it. */
function excerpt(text: string, mark: RegExp) {
  let best = "", most = 0;
  for (const line of text.split("\n")) {
    const found = new Set(line.toLowerCase().match(mark)).size;
    if (found > most) [best, most] = [line.trim(), found];
  }
  if (!most) return;
  const pos = best.search(mark);
  const start = pos > 36 ? best.indexOf(" ", pos - 35) + 1 : 0;
  const end = best.indexOf(" ", pos + 80);
  return (start > 0 && start < pos ? "…" : "") + best.slice(start < pos ? start : 0, end < 0 ? undefined : end).trim() + (end < 0 ? "" : "…");
}

function phraseFor(raw: string) {
  return normalize(raw)
    .replace(/^(?:how (?:do i|can i|to|much does alto)|where (?:is|are|can i find|to)|what (?:is|happens if i)|can i) /, "")
    .replace(/^where did (?:my )?(.+) go$/, "$1")
    .replace(/\bmy /g, "")
    .replace(/\bon (android|iphone|ipad|mac)$/, "$1")
    .trim();
}

const filler = new Set("a an the is it this that was by how do does did can could i me my you your what where when to for on of in from with at".split(" "));
function wordsIn(phrase: string, { vocabulary, articlesPerWord }: ReturnType<typeof makeIndex>) {
  const words = [...new Set(phrase.split(" ").filter((word) => !filler.has(word)))];
  return words.map((word) => {
    if (word.length < 5 || vocabulary.has(word) || articlesPerWord.has(word)) return word;
    // Prefer a typed prefix to a correction. Keep the original if there are several possible spellings.
    let correction: string | undefined;
    for (const candidate of vocabulary) {
      if (candidate.startsWith(word)) return word;
      if (!oneEdit(word, candidate)) continue;
      if (correction) return word;
      correction = candidate;
    }
    return correction ?? word;
  }).map((word) => ({
    word,
    // A word that identifies a handful of articles is worth more than one on every page.
    weight: 1 + Math.log2((docs.length + 1) / ((articlesPerWord.get(word) ?? docs.length) + 1)) / 4,
  }));
}

function rank(p: Passage, phrase: string, words: ReturnType<typeof wordsIn>, short: string, requireAll: boolean) {
  if (p.terms.includes(phrase)) return 95;
  if (p.terms.includes(short)) return 80;
  if (p.title === phrase && !p.heading) return 100;

  let score = 0, hits = 0;
  for (const { word, weight } of words) {
    if (contains(p.label, word)) score += 9 * weight;
    else if (contains(p.title, word)) score += 7 * weight;
    else if (p.terms.some((term) => contains(term, word))) score += 6 * weight;
    else if (startsWord(p.label, word) || startsWord(p.title, word) || p.terms.some((term) => startsWord(term, word))) score += 5 * weight;
    else if (startsWord(p.body, word)) score += 2 * weight;
    else continue;
    hits++;
  }
  // Keep a distinctive subject in view even when the reader uses a different verb.
  const topic = p.terms.some((term) => term.length >= 4 && contains(phrase, term));
  if (!hits || (requireAll ? hits < words.length : !topic && hits < 0.6 * words.length)) return 0;
  if (topic) score += 12 * hits / words.length;
  if (hits === words.length) score += 10;
  if (p.terms.some((term) => term.includes(" ") && contains(phrase, term))) score += 12;
  if (!p.heading) {
    if (p.title.startsWith(phrase + " ")) score += 48;
    else if (contains(p.title, phrase)) score += 28;
    else if (normalize(p.doc.slug) === phrase) score += 17;
    score++;
  } else if (p.label === phrase) score += 40;
  else if (contains(p.label, phrase)) score += 20;
  if (contains(p.body, phrase)) score += 7;
  if (phrase.startsWith("alto ") && contains(p.body, phrase)) score += 20;
  if (p.doc.category === "use") score += 3;
  return score;
}

/** The words are searched, whatever stands between them. A page with a punctuated query as it was typed comes first. */
export function results(query: string): Match[] {
  const raw = query.trim().slice(0, 240).toLowerCase();
  const phrase = phraseFor(raw);
  if (!phrase) return frequent.flatMap((slug) => docs.filter((p) => p.slug === slug).map((doc) => ({ doc })));
  const data = index ??= makeIndex();
  const words = wordsIn(phrase, data);
  const short = words.map(({ word }) => word).join(" ");
  const requireAll = /[a-z0-9][.:/_][a-z0-9]/i.test(raw);
  // As typed, but for what ends it: "alto.ready()" is in the text as alto.ready(options?) too.
  const typed = raw.replace(/[^\p{L}\p{N}]+$/u, "");
  const punctuated = typed !== normalize(typed);
  const typedMark = typed.length > 1 ? new RegExp(typed.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), "giu") : undefined;
  // Not a word of one letter, which is everywhere. normalize() drops apostrophes: "cant" is can’t in the text.
  const long = words.map(({ word }) => word).filter((w) => w.length > 1).sort((a, b) => b.length - a.length).map((w) => [...w].join("[’']?"));
  const wordMark = long.length ? new RegExp(`\\b(?:${long.join("|")})`, "giu") : undefined;
  const best = new Map<string, Match & { score: number }>();
  for (const p of data.passages) {
    const text = p.text.toLowerCase();
    const exact = text.includes(typed) || (p.heading?.title ?? p.doc.title).toLowerCase().includes(typed);
    let score = rank(p, phrase, words, short, requireAll);
    // "sign-in" is first the guide named so, then the pages with the text as typed.
    if (punctuated && (p.terms.includes(phrase) || (!p.heading && contains(p.title, phrase)))) score += 140;
    else if (punctuated && exact) {
      score += 100;
      // Prefer the method’s own row in the reference over a passing mention.
      if (p.doc.category === "api") score += text.includes("\n" + typed) || text.includes("\nawait " + typed) ? 34 : 22;
    }
    if (score > (best.get(p.doc.slug)?.score ?? 0)) {
      const show = !contains(p.title, phrase) && !contains(p.label, phrase);
      const mark = exact ? typedMark : wordMark;
      best.set(p.doc.slug, { doc: p.doc, heading: p.heading, score, mark, excerpt: show && mark ? excerpt(p.text, mark) : undefined });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 12);
}
