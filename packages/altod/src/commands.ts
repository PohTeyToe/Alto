/** A POSIX shell can't escape a single quote inside single quotes. Close, escape it, then reopen. */
export function apposdCommand(command: "init" | "start" | "passwd", data?: string): string {
  const base = `apposd ${command}`;
  if (data === undefined) return base;
  const quoted = `'${data.replaceAll("'", "'\\''")}'`;
  return data.startsWith("-") ? `${base} --data=${quoted}` : `${base} --data ${quoted}`;
}
