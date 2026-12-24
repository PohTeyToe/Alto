/**
 * Which CLI runs the Board module's code: this one, the Alto CLI. The Board CLI's own copy of this file
 * (assistant-ui/board packages/cli/src/edition.ts) says "board" and what asks it; `pnpm -C packages/cli sync:board` leaves this one out.
 */

/** `cli` is also the command, as the CLI's own lines name it. `marketplace`: its plugins' in Claude Code, and the line that adds it. */
export const edition: { cli: "board" | "alto"; marketplace: { name: string; add: string } } = { cli: "alto", marketplace: { name: "alto", add: "alto setup" } };

/** The Alto CLI runs this code. */
export const alto = () => edition.cli === "alto";

/**
 * The Alto CLI's own commands, the same for every app, at its top level (alto attach): each runs in the Board module
 * (cli.ts, the Board CLI's copy), since the Board is the one app with events, hooks and a sign-in of its own here.
 * The Board's other commands run as alto board <command>.
 */
export const OWN = new Set(["login", "logout", "whoami", "attach", "detach", "stream", "monitor", "events", "ping", "hook", "pair", "devices", "rename", "leave", "connect", "skill", "agent", "channel", "update"]);

/** The line that runs the Board command `line` ("attach <url>") in this CLI: every hint names a command through it. */
export const cmd = (line: string) => `alto ${OWN.has(line.split(" ")[0]!) || line === "help" ? "" : "board "}${line}`;
