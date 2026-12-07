// Errors in app pages and in the shell, filed where someone can see them (docs/host-contract.md, "Error reports").
// An app's page sends appos:error-report (the sandbox's script does it for every uncaught error, rejection and
// resource that failed to load); the shell files each report with the host of the file the app has open, or with
// the appOS cloud's log for an app with no file there and for the shell's own errors (app "appos-shell").
//
// Only what an error is, never what people wrote: a code, the error's message clipped, the route's path.
//
// The wire, to a host (POST <host>/appos-host/v1/error-reports, x-appos-app: <DID>) and to the cloud
// (POST /api/cloud/error-reports, with "app" in the body):
//   { reports: [{ code, message, route?, count }] }   at most MAX_REPORTS → 202 { kept }
//
// Pure: the cloud worker reads the wire with readErrorReports; the shell's sending is error-filing.ts.
import { parseDid } from "./swbn/identity";

/** One report on the wire: `count` times since the last one sent for the same app, code and message. */
export interface ErrorReport {
  code: string;
  message: string;
  /** The page's path, with no query or fragment. */
  route?: string;
  count: number;
}

/** Where a report goes: "cloud" or a host's id, and the app (its DID, an app from a URL's urlAppReportId, or SHELL_APP). */
export interface ErrorDest {
  host: string;
  app: string;
}

export const SHELL_APP = "appos-shell";

/**
 * What a report names an app from a URL by (src/lib/remote.ts), which has no DID: its URL's origin and its origin
 * label, the hash of its whole URL (swbn/identity.ts labelForUrl), as in "https://app.example#<label>". Who serves
 * it, and which of that server's apps, without the URL's path.
 */
export const urlAppReportId = (base: string, label: string): string => `${new URL(base).origin}#${label}`;
const URL_APP_RE = /^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?#[a-z2-7]{52}$/;
/** True for an app as a report may name it: a DID, an app from a URL's urlAppReportId, or SHELL_APP. */
export const isReportApp = (app: unknown): app is string =>
  typeof app === "string" && (app === SHELL_APP || URL_APP_RE.test(app) || !!parseDid(app));
export const MAX_REPORTS = 20;
export const MAX_CODE = 60;
export const MAX_MESSAGE = 300;
export const MAX_ROUTE = 200;
/** A request's body, for the cloud: 20 reports of every field at its longest fit well under it. */
export const MAX_REPORTS_BYTES = 32 * 1024;
const CODE_RE = /^[a-z0-9/_-]{1,60}$/;

/** A path with no query or fragment, clipped; undefined for anything that isn't a path. */
const routeOf = (v: unknown): string | undefined => {
  if (typeof v !== "string" || !v.startsWith("/")) return undefined;
  return v.split(/[?#]/, 1)[0].slice(0, MAX_ROUTE);
};

/**
 * A page's report as the shell files it: a plain object with a string `code` (lower-cased, anything outside
 * [a-z0-9/_-] made "-"), its `message`'s first line and `route`'s path, clipped. Other fields stay in the page's log.
 */
export function cleanReport(raw: unknown): Omit<ErrorReport, "count"> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.code !== "string") return undefined;
  const code = r.code.toLowerCase().replace(/[^a-z0-9/_-]/g, "-").slice(0, MAX_CODE);
  if (!code) return undefined;
  const message = typeof r.message === "string" ? r.message.split("\n", 1)[0].slice(0, MAX_MESSAGE) : "";
  const route = routeOf(r.route);
  return { code, message, ...(route && { route }) };
}

/** An error's message as a report carries it: "Name: message", its first line, clipped. */
export function errorMessage(e: unknown): string {
  let text: string;
  try {
    text = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  } catch {
    text = typeof e;
  }
  return text.split("\n", 1)[0].slice(0, MAX_MESSAGE);
}

/**
 * A request's `{ reports }`, checked: undefined unless it is an array of at most MAX_REPORTS; of those, only the
 * well-formed ones (a code of [a-z0-9/_-], a message and route within their lengths, the route a bare path, a whole
 * count ≥ 1).
 */
export function readErrorReports(body: unknown): ErrorReport[] | undefined {
  const list = (body as { reports?: unknown } | null)?.reports;
  if (!Array.isArray(list) || list.length > MAX_REPORTS) return undefined;
  return list.flatMap((r: Record<string, unknown> | null): ErrorReport[] => {
    if (!r || typeof r !== "object") return [];
    const { code, message, route, count } = r;
    if (typeof code !== "string" || !CODE_RE.test(code)) return [];
    if (typeof message !== "string" || message.length > MAX_MESSAGE) return [];
    if (route !== undefined && (typeof route !== "string" || route.length > MAX_ROUTE || routeOf(route) !== route)) return [];
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1) return [];
    return [{ code, message, ...(route !== undefined && { route }), count }];
  });
}

/** A new report's wait before it goes, with any others that came meanwhile. */
export const FIRST_MS = 5_000;
/** Repeats of a report sent already go as a count, at most this often. */
export const REPEAT_MS = 60_000;
/** Distinct reports one tab files; past it, new ones aren't. */
export const MAX_KEPT = 500;

/**
 * Files reports, each app's code and message once: the first within FIRST_MS, batched by where it goes; repeats
 * only bump a count, sent at most once every REPEAT_MS. `send` failing drops the batch. `flushNow` sends everything
 * held, repeats too, at once, with `send`'s `closing` set: for a page that hides and may never come back, whose timers
 * won't run again. What it sent is held no more, so a later flush never sends it twice.
 */
export function errorFiler(send: (dest: ErrorDest, reports: ErrorReport[], closing: boolean) => Promise<unknown>) {
  const seen = new Map<string, { dest: ErrorDest; report: Omit<ErrorReport, "count">; pending: number; sent?: number }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = Infinity;
  const schedule = (at: number) => {
    if (at >= due) return;
    clearTimeout(timer);
    due = at;
    timer = setTimeout(() => flush(), Math.max(0, at - Date.now()));
  };
  const flush = (closing = false) => {
    clearTimeout(timer);
    due = Infinity;
    timer = undefined;
    const now = Date.now();
    const batches = new Map<string, { dest: ErrorDest; reports: ErrorReport[] }>();
    let next = Infinity;
    for (const e of seen.values()) {
      if (!e.pending) continue;
      if (!closing && e.sent !== undefined && now - e.sent < REPEAT_MS) {
        next = Math.min(next, e.sent + REPEAT_MS);
        continue;
      }
      const key = `${e.dest.host}\n${e.dest.app}`;
      const batch = batches.get(key) ?? { dest: e.dest, reports: [] };
      batch.reports.push({ ...e.report, count: e.pending });
      batches.set(key, batch);
      e.pending = 0;
      e.sent = now;
    }
    for (const { dest, reports } of batches.values()) {
      for (let i = 0; i < reports.length; i += MAX_REPORTS) {
        send(dest, reports.slice(i, i + MAX_REPORTS), closing).catch(() => {});
      }
    }
    if (next < Infinity) schedule(next);
  };
  const file = (dest: ErrorDest, raw: unknown) => {
    const report = cleanReport(raw);
    if (!report) return;
    const key = JSON.stringify([dest.host, dest.app, report.code, report.message]);
    const now = Date.now();
    const e = seen.get(key);
    if (e) {
      e.pending++;
      schedule(e.sent === undefined ? now + FIRST_MS : Math.max(now + FIRST_MS, e.sent + REPEAT_MS));
      return;
    }
    if (seen.size >= MAX_KEPT) return;
    seen.set(key, { dest, report, pending: 1 });
    schedule(now + FIRST_MS);
  };
  return { file, flushNow: () => flush(true) };
}
