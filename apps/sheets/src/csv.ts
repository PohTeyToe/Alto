// Rows of text in and out of CSV (import and export) and tab-separated text (copy and paste, as Google Sheets and
// Excel put a range on the clipboard). A field with the separator, a quote or a line break in it is in quotes, its
// quotes doubled.

// A leading quote on the clipboard is literal unless the first unescaped quote after it ends the field.
function isQuotedTsvField(text: string, start: number): boolean {
  let end = text.indexOf('"', start + 1);
  while (end !== -1 && text[end + 1] === '"') end = text.indexOf('"', end + 2);
  if (end === -1) return false;
  const next = text[end + 1];
  return next === undefined || next === "\t" || next === "\r" || next === "\n";
}

/** The rows of `text`, separated by `separator`: "," for CSV, "\t" for what Google Sheets and Excel copy. */
export function parseRows(text: string, separator: "," | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  // Remember the opening row until the field closes, even across line breaks.
  let quoted: number | undefined;
  // A byte order mark (Excel's UTF-8 CSV starts with one) isn't text.
  let rowStart = text.startsWith("﻿") ? 1 : 0;
  for (let i = rowStart; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') {
        field += ch;
        continue;
      }
      if (text[i + 1] === '"') {
        field += '"';
        i++;
        continue;
      }
      if (separator === ",") {
        while (text[i + 1] === " " || text[i + 1] === "\t") i++;
        const next = text[i + 1];
        if (next !== undefined && next !== "," && next !== "\r" && next !== "\n") {
          throw new Error(`CSV row ${quoted} has text after a closing quote. Add a comma or line break, or end the file at the quote.`);
        }
      }
      quoted = undefined;
      continue;
    }
    if (ch === '"' && field === "" && (separator === "," || isQuotedTsvField(text, i))) {
      quoted = rows.length + 1;
    } else if (ch === separator) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      rowStart = i + 1;
      row = [];
      field = "";
    } else field += ch;
  }
  // A quoted empty field still counts as a row, even with padding after the quote.
  if (rowStart < text.length) {
    row.push(field);
    rows.push(row);
  }
  if (separator === "," && quoted) throw new Error(`CSV row ${quoted} is missing a closing quote.`);
  return rows;
}

/**
 * Text as a CSV field that a spreadsheet opening the file keeps as text: one that starts with =, +, - or @ (or a tab or
 * a return) would be read as a formula there, so it gets a ' in front, which Excel, Google Sheets and Sheets read as
 * "this is text". For a cell's text only: a number such as -5 stays as it is.
 */
export const asText = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);

/** `rows` as text, separated by `separator`, a line each, CSV's way: "\r\n" between lines. */
export function formatRows(rows: string[][], separator: "," | "\t"): string {
  const quote = (field: string) =>
    field.includes(separator) || /["\r\n]/.test(field) || (separator === "," && /^\s|\s$/.test(field)) ? `"${field.replaceAll('"', '""')}"` : field;
  return rows.map((row) => (row.length === 1 && row[0] === "" ? '""' : row.map(quote).join(separator))).join(separator === "," ? "\r\n" : "\n");
}
