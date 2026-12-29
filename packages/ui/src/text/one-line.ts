// What is one line: a title, a tag, a name. A line ends at \n and \r, and at Unicode's line and paragraph separators
// (U+2028, U+2029), which a paste from another program can bring and no field shows. Whoever checks a value asks
// isOneLine; whoever takes one from a person, a file or an older version makes it one with oneLine first.
const BREAK = /[\r\n\u2028\u2029]/;

export const isOneLine = (text: string): boolean => !BREAK.test(text);

/** `text` on one line: a line break, with the spaces around it, is one space. */
export const oneLine = (text: string): string => (isOneLine(text) ? text : text.replace(/\s+/g, (space) => (BREAK.test(space) ? " " : space)));
