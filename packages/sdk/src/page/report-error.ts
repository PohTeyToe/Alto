import { tell } from "./shell-ask.ts";

export function reportError(code: string, error?: unknown): void {
  const message = error === undefined ? "" : error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  tell("alto:error-report", { report: { code, message, route: location.pathname } });
}
