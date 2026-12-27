// Only the index travels with Explore. Article bodies load with the docs reader.
import type { MouseEvent } from "react";

export const SECTIONS = {
  use: { title: "Using Alto", icon: "book-open-01" },
  build: { title: "Building apps", icon: "computer-terminal-01" },
  examples: { title: "Examples", icon: "browser" },
  api: { title: "Reference", icon: "layers-01" },
};

export type Category = keyof typeof SECTIONS;
export interface Doc {
  slug: string;
  category: Category;
  group: string;
  title: string;
  summary: string;
  minutes: number;
  headings: { id: string; title: string; level: number }[];
  download?: string;
}

export const docIcon = (doc: Doc) => SECTIONS[doc.category].icon;
export const docName = (doc: Doc) => `${doc.group} · ${doc.title}`;
export const docPath = (doc: Doc) => `/docs/${doc.slug}`;
export const markdownPath = (doc: Pick<Doc, "slug">) => `/explore/docs/${doc.slug}.md`;

/** A modified click belongs to the browser. */
export const plainPress = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function toHeading(hash: string) {
  if (!hash) return;
  let id: string;
  try {
    id = decodeURIComponent(hash.slice(1));
  } catch {
    return;
  }
  document.getElementById(id)?.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
}
