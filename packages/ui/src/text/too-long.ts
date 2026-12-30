// A field whose place takes only so many characters. The field itself takes all that is typed or pasted: the browser's
// maxLength keeps the start of a paste and drops the rest without a word. Only sending or saving waits, and a line under
// the field (alto-ui/kit TooLong) says how much is too much.

const said = (n: number) => n.toLocaleString("en-US");

/** What a field with `length` characters says where `most` go, as its host counts them; undefined while it fits. `to`: what waits until it does. */
export const tooLong = (length: number, most: number | undefined, to = "send it"): string | undefined =>
  most === undefined || length <= most ? undefined : `That's ${said(length)} characters, and ${said(most)} fit. Take out ${said(length - most)} to ${to}.`;
