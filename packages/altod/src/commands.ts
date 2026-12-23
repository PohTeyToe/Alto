/** How altod is run, from the Alto checkout: nothing puts an `altod` command on the PATH (README.md). */
export const ALTOD = "node packages/altod/src/cli.ts";

/** A POSIX shell can't escape a single quote inside single quotes. Close, escape it, then reopen. */
export function altodCommand(
  command: "init" | 'init --name "Your Name"' | "start" | "passwd" | "devices" | "revoke <device>",
  data?: string,
): string {
  const base = `${ALTOD} ${command}`;
  if (data === undefined) return base;
  const quoted = `'${data.replaceAll("'", "'\\''")}'`;
  return data.startsWith("-") ? `${base} --data=${quoted}` : `${base} --data ${quoted}`;
}
