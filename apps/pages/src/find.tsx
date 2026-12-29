// Finds words on the page, in the bar: the kit's ConversationSearch over the page's blocks as they are drawn now. What it
// finds is marked where it stands (the CSS Custom Highlight API, find.css), which changes nothing in the editor's text.
import { ConversationSearch, type SearchHit } from "alto-ui/kit";
import { useEffect, useRef, useState } from "react";
import type { Block } from "../shared/doc";
import { usePlaced } from "./placed";
import "./find.css";

/** Where one is: a stretch of the page's text, or the field that has it, which can't be marked in part. */
type Place = Range | HTMLInputElement | HTMLTextAreaElement;
const MARK = "pages-found";
const MARK_ON = "pages-found-on";
/** How much of what is around the words is shown with them. */
const AROUND = 48;
const graphemes = new Intl.Segmenter();

/** Map NFC offsets back to the original UTF-16 offsets used by DOM ranges. */
function sourceOffsets(text: string) {
  const offsets = [0];
  for (const { segment, index } of graphemes.segment(text)) {
    const nfc = segment.normalize();
    // Inside a changed grapheme there may be no corresponding boundary in the original.
    for (let i = 1; i < nfc.length; i++) offsets.push(nfc === segment ? index + i : -1);
    offsets.push(index + segment.length);
  }
  return offsets;
}

/** The words in a block, wherever they are in it, however they are marked, in small letters or capitals. */
function inBlock(row: HTMLElement, words: RegExp, fields = row): { place: Place; before: string; match: string; after: string }[] {
  const parts: { node: Node; from: number }[] = [];
  let text = "";
  const found: ReturnType<typeof inBlock> = [];
  const look = (text: string, place: (from: number, to: number) => Place) => {
    const nfc = text.normalize();
    const changed = nfc !== text;
    let offsets: number[] | undefined;
    for (const { 0: match, index } of nfc.matchAll(words)) {
      if (changed) offsets ??= sourceOffsets(text);
      const from = offsets?.[index] ?? index;
      const to = offsets?.[index + match.length] ?? index + match.length;
      if (from < 0 || to < 0) continue;
      found.push({ place: place(from, to), before: text.slice(Math.max(0, from - AROUND), from), match: text.slice(from, to), after: text.slice(to, to + AROUND) });
    }
  };
  const rangeAt = (from: number, to: number) => {
    const range = document.createRange();
    const start = parts.findLast((p) => p.from <= from)!;
    const end = parts.findLast((p) => p.from < to)!;
    range.setStart(start.node, from - start.from);
    range.setEnd(end.node, to - end.from);
    return range;
  };
  const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (node.nodeType !== Node.TEXT_NODE && node.nodeName !== "BR") continue;
    // A button's words are the app's, not the page's.
    if (node.parentElement?.closest("button, textarea, [aria-hidden='true']")) continue;
    if (node.nodeName === "BR") {
      look(text, rangeAt);
      text = "";
      parts.length = 0;
    } else {
      parts.push({ node, from: text.length });
      text += node.textContent;
    }
  }
  look(text, rangeAt);
  for (const field of fields.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type]), input[type='text'], textarea")) look(field.value, () => field);
  return found;
}

export function Find({ root, blocks, el, onClose }: { root: { current: HTMLElement | null }; blocks: Block[]; el: (block: string) => HTMLElement | null | undefined; onClose: () => void }) {
  const [words, setWords] = useState("");
  /** The one asked for: a new object each time, so that the page is drawn again, and goes there, also for the one it is on. */
  const [{ current }, setCurrent] = useState({ current: 0 });
  const [hits, setHits] = useState<SearchHit[]>([]);
  const places = useRef<Place[]>([]);
  /** The person asked for another one: the page goes to it. What somebody else writes meanwhile moves nothing. */
  const going = useRef(false);
  const self = useRef<HTMLDivElement>(null);
  const at = Math.min(current, Math.max(0, hits.length - 1));
  usePlaced(root, () => {
    const asked = words.trim().normalize();
    const next: SearchHit[] = [];
    places.current = [];
    if (asked) {
      const literal = asked.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
      // Some accents stay separate even in NFC. Don't end a match just before a combining diacritic.
      const like = new RegExp(literal + "(?!(?=\\p{M})\\p{Diacritic})", "giu");
      // Tables and grids keep their fields over the editor's empty rows. Only the fields belong to the page.
      const cells = new Map<string, HTMLElement>();
      for (const box of root.current?.parentElement?.querySelectorAll<HTMLElement>(':scope > .drawn > [data-for]:is([data-kind="table"], [data-kind="grid"])') ?? []) cells.set(box.dataset.for!, box);
      blocks.forEach((block, i) => {
        const row = el(block.id);
        if (row) inBlock(row, like, cells.get(block.id)).forEach(({ place, ...hit }, n) => (places.current.push(place), next.push({ ...hit, id: `${block.id} ${n}`, at: i / Math.max(1, blocks.length - 1) })));
      });
    }
    const on = places.current[Math.min(current, places.current.length - 1)];
    if (typeof Highlight !== "undefined" && CSS.highlights) {
      const mark = (name: string, ranges: Place[]) => CSS.highlights.set(name, Object.assign(new Highlight(...ranges.filter((p) => p instanceof Range)), { priority: 1 }));
      mark(MARK, places.current.filter((p) => p !== on));
      mark(MARK_ON, on ? [on] : []);
    }
    if (going.current) {
      going.current = false;
      (on instanceof Range ? on.startContainer.parentElement : on)?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
    setHits((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  });
  useEffect(() => () => void (CSS.highlights?.delete(MARK), CSS.highlights?.delete(MARK_ON)), []);
  // Opened by its button, it is there to be typed in.
  useEffect(() => void self.current?.querySelector("input")?.focus(), []);
  const ask = (to: string) => {
    going.current = true;
    setWords(to);
    setCurrent({ current: 0 });
  };
  return (
    <div ref={self}>
      <ConversationSearch
        label="Find in page"
        value={words}
        hits={hits}
        current={at}
        onChange={ask}
        onCurrent={(to) => ((going.current = true), setCurrent({ current: to }))}
        onClose={onClose}
        refocus={() => document.querySelector<HTMLElement>(".bar-find button")}
      />
    </div>
  );
}
