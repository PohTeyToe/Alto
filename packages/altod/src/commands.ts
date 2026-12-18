/** A POSIX shell can't escape a single quote inside single quotes. Close, escape it, then reopen. */
export function altodCommand(
  command: "init" | "init --name <your name>" | "start" | "passwd" | "devices" | "revoke <device>",
  data?: string,
): string {
  const base = `altod ${command}`;
  if (data === undefined) return base;
  const quoted = `'${data.replaceAll("'", "'\\''")}'`;
  return data.startsWith("-") ? `${base} --data=${quoted}` : `${base} --data ${quoted}`;
}
