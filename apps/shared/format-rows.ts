/** CSV rows use CRLF and tab-separated rows use LF. Quoting a lone empty field preserves an empty final row. */
export function formatRows(rows: string[][], separator: "," | "\t"): string {
  const quote = (field: string) =>
    field.includes(separator) ||
    /["\r\n]/.test(field) ||
    (separator === "," && /^\s|\s$/.test(field))
      ? `"${field.replaceAll('"', '""')}"`
      : field;
  return rows
    .map((row) => (row.length === 1 && row[0] === "" ? '""' : row.map(quote).join(separator)))
    .join(separator === "," ? "\r\n" : "\n");
}
