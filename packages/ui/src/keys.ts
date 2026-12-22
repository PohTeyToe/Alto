// Keys the way Alto's apps read them (alto-ui/keys: no components come with it).

/**
 * Whether a key press belongs to an input method that is composing text (Japanese, Chinese, Korean…): its Enter picks a
 * conversion and its Esc cancels one, so a field leaves them alone. Safari fires the Enter that commits a conversion
 * after compositionend, with isComposing false; its keyCode is still 229, the code browsers give a key the input method
 * took.
 */
export function composing(e: { nativeEvent: KeyboardEvent } | KeyboardEvent): boolean {
  const k = "nativeEvent" in e ? e.nativeEvent : e;
  return k.isComposing || k.keyCode === 229;
}

/**
 * The arrow keys of a role="radiogroup" of role="radio" buttons (its onKeyDown): the next or previous one, round the
 * ends, takes focus and is chosen, by its index. The picked one is the group's one stop for Tab (tabIndex 0, the others -1).
 */
export function radioKeys(e: Pick<KeyboardEvent, "key" | "target" | "preventDefault"> & { currentTarget: HTMLElement }, choose: (index: number) => void): void {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!by) return;
  e.preventDefault();
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role='radio']")];
  const next = (all.indexOf(e.target as HTMLElement) + by + all.length) % all.length;
  all[next]!.focus();
  choose(next);
}
