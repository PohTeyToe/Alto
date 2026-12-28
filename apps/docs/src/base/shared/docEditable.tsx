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

/** A plain-text `contentEditable` element owned by a parent: it reports its text on input, and only writes to the DOM
    when the value it is given differs from what is there, so the caret stays put while typing. */
export function DocEditable({ as = 'div', value, onChange, placeholder, readOnly, label, className, onKeyDown, onFocus, onBlur, innerRef }: DocEditableProps) {
  const ref = useRef<HTMLElement | null>(null);

  /* What the element shows: `value`, but for a word being composed, when what someone else writes waits. */
  const shown = useRef(value);
  const composing = useRef(false);
  const show = () => {
    const el = ref.current;
    if (!el || composing.current) return;
    const was = el.textContent ?? '';
    shown.current = value;
    if (was === value) return;
    const selection = window.getSelection();
    const inside = selection?.rangeCount && el.contains(selection.anchorNode) && el.contains(selection.focusNode) ? selection.getRangeAt(0) : null;
    const before = (node: Node, offset: number) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.setEnd(node, offset);
      return carried(was, value, range.toString().length);
    };
    const places = inside && [before(inside.startContainer, inside.startOffset), before(inside.endContainer, inside.endOffset)];
    el.textContent = value;
    /* The caret stays where it is in the words. */
    const words = el.firstChild ?? el;
    if (places) selection?.setBaseAndExtent(words, places[0], words, places[1]);
  };
  useLayoutEffect(show, [value]);

  return createElement(as, {
    ref: (el: HTMLElement | null) => {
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
      const text = el.textContent ?? '';
      if (text === '' && el.firstChild) el.textContent = '';
      const words = shown.current === value ? text : lay(shown.current, text, value).text;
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
