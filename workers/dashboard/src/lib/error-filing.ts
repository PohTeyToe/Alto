// The shell's side of error reports (src/lib/error-reports.ts): an app page's go to the host of the file the app has
// open (POST /appos-host/v1/error-reports through host-client.ts), or to the appOS cloud's log when that's the cloud
// or there is no file; the shell's own go to the cloud as app "appos-shell". Nothing is sent signed out of the cloud
// or to a host the shell isn't signed in to; a host without the path (404) or no connection drops the batch.
import { accountNow, loadAccount, signedInFetch } from "./cloud";
import type { InstalledApp } from "./apps";
import { CLOUD, parseLiveWorkerId } from "./live-workers/model";
import { liveWorkerHosts } from "./live-workers/hosts";
import { SHELL_APP, errorFiler, errorMessage, urlAppReportId, type ErrorDest, type ErrorReport } from "./error-reports";
import { withKeepalive } from "./keepalive";
import { isStaleChunk, watchStaleChunks } from "./stale-chunks";

const hostOf = (id: string) => liveWorkerHosts().find((h) => h.id === id);

/**
 * Sends a batch as a keepalive request, which outlives the page, while the page's keepalive budget has room, and as a
 * plain one otherwise (keepalive.ts): one that's closing gets it out. fetch is called with no await before it: to a host,
 * prepareErrorReports signed a proof for each batch held; to the cloud, the sign-in is the one already read.
 */
async function send(dest: ErrorDest, reports: ErrorReport[]): Promise<void> {
  if (dest.host !== CLOUD) {
    await hostOf(dest.host)?.errorReports?.({ did: dest.app }, reports);
    return;
  }
  // Signed in as last read: no await, so a page closing calls fetch at once (WebKit drops a fetch that starts after an
  // await in pagehide). Any other state reads the sign-in again (loadAccount retries one that failed).
  const known = accountNow();
  if ((known.status === "signed-in" ? known : await loadAccount()).status !== "signed-in") return;
  const body = JSON.stringify({ app: dest.app, reports });
  await withKeepalive(body, (keepalive) =>
    signedInFetch("/api/cloud/error-reports", { method: "POST", headers: { "content-type": "application/json" }, body, cache: "no-store", keepalive }),
  );
}

const filer = errorFiler(send);

/** Files one report: `raw` as an app page's appos:error-report carries it. Its host readies a send for each batch held. */
function fileErrorReport(dest: ErrorDest, raw: unknown): void {
  filer.file(dest, raw);
  if (dest.host !== CLOUD) hostOf(dest.host)?.prepareErrorReports?.(filer.batches(dest.host));
}

/**
 * An app page's appos:error-report, filed with the host of `actor`, the file it has open (the cloud with none), under
 * the app's DID: the one that signed it, also for an app its host serves (read by range). An app from a URL has none:
 * its reports go under its urlAppReportId. Not logged here: the page's own appos:log has the error in the app's log.
 */
export function fileAppErrorReport(app: Pick<InstalledApp, "bundleId" | "key" | "remote">, actor: string | undefined, report: unknown): void {
  fileErrorReport({ host: parseLiveWorkerId(actor)?.host ?? CLOUD, app: app.remote ? urlAppReportId(app.bundleId, app.key) : app.bundleId }, report);
}

/** The deployed shell's commit, from index.html (vite.config.ts), or "dev". */
const shellBuild = () => document.querySelector<HTMLMetaElement>('meta[name="appos-build"]')?.content || "dev";

/**
 * An app this shell refused to open, filed under the app as code "open-refused/<reason>" (the boot page's or the
 * shell's code, "unknown" without one), so one broken release is one case with a count. The message names the shell's
 * build and what the person saw, in parentheses, which error grouping leaves out; nothing from the bundle's files.
 * Only refusals: a prompt the person declined never gets here. Offline, nothing is filed (the network, not the app).
 */
export function reportOpenRefusal(app: Pick<InstalledApp, "bundleId" | "key" | "remote" | "name">, code: unknown, shown: string, actor?: string): void {
  if (!navigator.onLine) return;
  // A string code only: a DOMException's is a number.
  const reason = (typeof code === "string" && code ? code : "unknown").toLowerCase().replace(/[^a-z0-9_-]/g, "-").slice(0, 40);
  // No route: a report's route is the app's own page, and the shell's address may name another open file.
  fileAppErrorReport(app, actor, { code: `open-refused/${reason}`, message: `${app.name} can't open: ${reason} (shell ${shellBuild()}; ${shown})` });
}

/** One of the shell's own errors, filed as app "appos-shell" with the shell's route. */
export function fileShellError(code: string, message: string): void {
  fileErrorReport({ host: CLOUD, app: SHELL_APP }, { code, message, route: location.pathname });
}

/**
 * The shell's own uncaught errors and rejections, filed as app "appos-shell"; and every report still held, sent when
 * the page hides (another tab, the app in the background) or goes away, so closing it within the wait loses none.
 */
export function watchShellErrors(): void {
  const file = fileShellError;
  // A chunk that failed to load is stale-chunks.ts's: it files the ones that aren't a deploy or the network.
  watchStaleChunks((message) => file("chunk", message));
  window.addEventListener("error", (e) => !isStaleChunk(e.error ?? e.message) && file("uncaught", errorMessage(e.error ?? e.message)));
  window.addEventListener("unhandledrejection", (e) => !isStaleChunk(e.reason) && file("rejection", errorMessage(e.reason)));
  window.addEventListener("pagehide", filer.flushNow);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") filer.flushNow();
  });
}
