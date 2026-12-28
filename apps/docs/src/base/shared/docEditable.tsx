import { createElement, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type Ref } from 'react';
import { carried, lay } from 'alto-ui/lay';

export interface DocEditableProps {
  /** The element to render. Default `div`. */
  as?: 'div' | 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'li' | 'blockquote' | 'pre' | 'span';
  /** The text it holds. */
  value: string;
  /** Called with the whole text after each edit. */
  onChange?: (value: string) => void;
  /** Shown while the text is empty. */
  placeholder?: string;
  /** Stops editing. */
  readOnly?: boolean;
  /** Accessible name, for an element with no role of its own such as a table cell's text. Leave it out on a heading or paragraph. */
  label?: string;
  /** Class names for the element. */
  className?: string;
  /** Called on a key press, before the browser acts on it. */
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  /** Called when the caret enters. */
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  /** Called when the caret leaves. */
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
  /** Receives the element. */
  innerRef?: Ref<HTMLElement>;
}

/** Where the selection starts and ends in an element's text, or null when it isn't in it. */
export function caretIn(el: HTMLElement): [number, number] | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !el.contains(selection.anchorNode) || !el.contains(selection.focusNode)) return null;
  const { startContainer, startOffset, endContainer, endOffset } = selection.getRangeAt(0);
  const before = (node: Node, offset: number) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.setEnd(node, offset);
    let at = range.toString().length;
    if (el.tagName === 'PRE') {
      for (const br of el.querySelectorAll('br')) {
        if (br === el.lastChild || !range.intersectsNode(br)) break;
        at++;
      }
    }
    return at;
  };
  return [before(startContainer, startOffset), before(endContainer, endOffset)];
}

/** A plain-text `contentEditable` element owned by a parent: it reports its text on input, and only writes to the DOM
    when the value it is given differs from what is there, so the caret stays put while typing. */
export function DocEditable({ as = 'div', value, onChange, placeholder, readOnly, label, className, onKeyDown, onFocus, onBlur, innerRef }: DocEditableProps) {
  const ref = useRef<HTMLElement | null>(null);

  /* What the element shows: `value`, but for a word being composed, when what someone else writes waits. */
  const shown = useRef(value);
  const composing = useRef(false);
  /* In code, Enter inserts a <br>. The final <br> holds the caret on the last line and isn't part of the text. */
  const read = (el: HTMLElement) => {
    if (as !== 'pre' || !el.childElementCount) return el.textContent ?? '';
    return el.lastChild instanceof HTMLBRElement ? el.innerText.replace(/\n$/, '') : el.innerText;
  };
  const show = () => {
    const el = ref.current;
    if (!el || composing.current) return;
    const was = read(el);
    shown.current = value;
    if (was === value) return;
    const places = caretIn(el)?.map((at) => carried(was, value, at));
    el.textContent = value;
    if (as === 'pre' && value.endsWith('\n')) el.append(document.createElement('br'));
    /* The caret stays where it is in the words. */
    const words = el.firstChild ?? el;
    if (places) window.getSelection()?.setBaseAndExtent(words, places[0]!, words, places[1]!);
  };
  /* Another kind of block is another element: what is written into the old one goes on in the new one, with the caret where it was. */
  const held = useRef<[number, number] | null>(null);
  const tag = useRef(as);
  useLayoutEffect(() => {
    const at = tag.current === as ? null : held.current;
    if (tag.current !== as) composing.current = false;
    tag.current = as;
    held.current = null;
    const was = shown.current;
    show();
    const el = ref.current;
    if (!at || !el) return;
    el.focus({ preventScroll: true });
    const words = el.firstChild ?? el;
    window.getSelection()?.setBaseAndExtent(words, carried(was, value, at[0]), words, carried(was, value, at[1]));
  }, [value, as]);

  return createElement(as, {
    ref: (el: HTMLElement | null) => {
      if (!el) held.current = ref.current && document.activeElement === ref.current ? caretIn(ref.current) : null;
      ref.current = el;
      if (typeof innerRef === 'function') innerRef(el);
      else if (innerRef) (innerRef as { current: HTMLElement | null }).current = el;
    },
    className,
    contentEditable: readOnly ? undefined : 'plaintext-only',
    suppressContentEditableWarning: true,
    'aria-label': label,
    'aria-placeholder': placeholder,
    'data-placeholder': placeholder,
    'data-empty': value === '' ? '' : undefined,
    spellCheck: true,
    onInput: (event: { currentTarget: HTMLElement }) => {
      const el = event.currentTarget;
      /* A browser leaves a lone <br> in an emptied element; the model holds "". */
      const text = read(el);
      if (text === '' && el.firstChild) el.textContent = '';
      const words = shown.current === value ? text : lay(shown.current, text, value, true).text;
      shown.current = text;
      onChange?.(words);
    },
    onCompositionStart: () => (composing.current = true),
    onCompositionEnd: () => {
      composing.current = false;
      show();
    },
    onKeyDown,
    onFocus,
    onBlur,
  });
}

/** Puts the caret at the start or end of an element. */
export function placeCaret(el: HTMLElement | null, at: 'start' | 'end' = 'end') {
  if (!el) return;
  el.focus({ preventScroll: true });
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(at === 'start');
  selection.removeAllRanges();
  selection.addRange(range);
}
