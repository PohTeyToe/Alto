// What the cloud's Tail (worker.ts) logs about one invocation of app code, beside its console output: an
// `app-invocation` line for one that ran out of CPU or memory, threw, or used half its CPU limit or more, so a CPU
// problem is one query by app and route (AGENTS.md, Production logs).

/** The parts of a Workers trace item this reads. */
export interface TracedInvocation {
  outcome?: string;
  cpuTime?: number;
  wallTime?: number;
  event?: unknown;
}

const LOGGED_OUTCOMES = new Set(["exceededCpu", "exceededMemory", "exception"]);

/** The path a traced invocation answered (no query: it may carry tokens), or the RPC method it ran. */
export function routeOf(event: unknown): string | undefined {
  const e = event as { request?: { url?: unknown }; rpcMethod?: unknown } | null | undefined;
  if (typeof e?.request?.url === "string") {
    try {
      return new URL(e.request.url).pathname;
    } catch {
      return undefined;
    }
  }
  return typeof e?.rpcMethod === "string" ? `rpc ${e.rpcMethod}` : undefined;
}

/** The `app-invocation` line's fields for `e`, or undefined when it went fine and well inside `cpuLimitMs`. */
export function invocationLine(e: TracedInvocation, cpuLimitMs: number) {
  const logged = (e.outcome !== undefined && LOGGED_OUTCOMES.has(e.outcome)) || (e.cpuTime ?? 0) >= cpuLimitMs / 2;
  if (!logged) return undefined;
  return { outcome: e.outcome, cpuMs: e.cpuTime, wallMs: e.wallTime, route: routeOf(e.event) };
}

/**
 * A console line's arguments as one line of text: strings as they are, an Error (or what the runtime made of one) by
 * its name and message, anything else as JSON. An Error as JSON is `{}`, which left app errors with no words.
 */
export function logText(message: unknown): string {
  const one = (v: unknown): string => {
    if (typeof v === "string") return v;
    if (v && typeof v === "object" && typeof (v as { message?: unknown }).message === "string") {
      // Its name and message first, then its other fields (a status, a request id) as JSON; the stack stays out.
      const { name, message, stack: _, ...rest } = v as { name?: unknown; message: string; stack?: unknown };
      const head = typeof name === "string" ? `${name}: ${message}` : message;
      let more = "";
      try {
        more = Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : "";
      } catch {
        // Not JSON: the words alone.
      }
      return head + more;
    }
    try {
      return JSON.stringify(v) ?? String(v);
    } catch {
      return String(v);
    }
  };
  return (Array.isArray(message) ? message : [message]).map(one).join(" ").slice(0, 2000);
}
