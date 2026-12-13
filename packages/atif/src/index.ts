// The converters to ATIF v2.0 (whose types are atif-ui's), by agent name: what an app that holds agents' raw trace files (Tracelake)
// reads them with. Each converter knows its agent's files: which session a file belongs to, the summary of a log, and
// a session's document.
import { antigravity } from "./antigravity.ts";
import type { Converter } from "./atif.ts";
import { claudeCode } from "./claude-code.ts";
import { fromTracehub } from "./tracehub.ts";

export * from "./atif.ts";
export type { TracehubMessage, TracehubSession, TracehubTurn } from "./tracehub.ts";
export { antigravity, claudeCode, fromTracehub };

export const converters: Record<string, Converter> = { [claudeCode.agent]: claudeCode, [antigravity.agent]: antigravity };
