// Error reports the shell holds reach the file's host (src/lib/error-filing.ts, AUI-757): when its page closes or
// navigates away, and when one flush sends more than keepalive's budget. A real page, in Chromium and in WebKit (the
// "webkit" project): WebKit drops a fetch that starts after an await in pagehide, so the host's signed POST must start
// in the handler itself, and both browsers fail a keepalive request past the page's 64 KiB in flight. Fakes run
// synchronously and can't show either. The host is a real server here, so a request is seen only if it left the page.
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";

interface Seen {
  method?: string;
  app?: string;
  dpop: boolean;
  body: string;
}

let server: Server;
let host: string;
const seen: Seen[] = [];
/** The host answers a report this late, so the requests of one flush are all in flight together. */
const ANSWER_MS = 500;

test.beforeAll(async () => {
  server = createServer((req: IncomingMessage, res) => {
    const cors = {
      "access-control-allow-origin": req.headers.origin ?? "*",
      "access-control-allow-methods": "POST",
      "access-control-allow-headers": "authorization, dpop, content-type, x-appos-app",
      "access-control-max-age": "600",
    };
    if (req.method === "OPTIONS") return void res.writeHead(204, cors).end();
    let body = "";
    req.on("data", (c: Buffer) => (body += c));
    req.on("end", () => {
      if (req.url === "/appos-host/v1/error-reports") {
        seen.push({ method: req.method, app: req.headers["x-appos-app"] as string | undefined, dpop: !!req.headers.dpop, body });
      }
      setTimeout(() => res.writeHead(202, { ...cors, "content-type": "application/json" }).end('{"kept":1}'), ANSWER_MS);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  host = `localhost:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

interface Held {
  /** The app's DID. */
  app: string;
  code?: string;
  message: string;
  route?: string;
}

/** The shell's page with a host signed in and these reports held for it (the shell waits 5 s before sending). */
async function holdReports(page: Page, reports: Held[]) {
  await page.goto("/");
  await page.locator(".shell > .main").waitFor();
  await page.evaluate(
    async ({ host, reports }) => {
      const { LiveWorkerHostClient, newDpopKey } = (await import("/src/lib/live-workers/host-client.ts" as string)) as typeof import("../../src/lib/live-workers/host-client");
      const { registerLiveWorkerHost } = (await import("/src/lib/live-workers/hosts.ts" as string)) as typeof import("../../src/lib/live-workers/hosts");
      const { fileAppErrorReport } = (await import("/src/lib/error-filing.ts" as string)) as typeof import("../../src/lib/error-filing");
      registerLiveWorkerHost(new LiveWorkerHostClient({ url: `http://${host}`, token: "t".repeat(43), key: await newDpopKey() }));
      for (const { app, code = "uncaught", message, route = "/" } of reports) fileAppErrorReport({ bundleId: app, key: "k" }, `${host}-Board-k1`, { code, message, route });
      // What a person does in the 5 s: anything, for a moment.
      await new Promise((r) => setTimeout(r, 300));
    },
    { host, reports },
  );
}

const reached = (message: string) => () => seen.filter((s) => s.body.includes(message));
/** Each report the host got whose message starts with `prefix`. */
const reportsReached = (prefix: string) => () =>
  seen.flatMap((s) => (JSON.parse(s.body) as { reports: { message: string }[] }).reports.filter((r) => r.message.startsWith(prefix)));

/** A message no other run's report has (retries and repeats share the server). */
const unique = (what: string) => `${what}-${Math.random().toString(36).slice(2, 10)}`;

test("a report held for the host reaches it when the page closes", async ({ page }) => {
  const message = unique("closed-page");
  await holdReports(page, [{ app: "did:web:board.example", message }]);
  await page.close({ runBeforeUnload: true });
  await expect.poll(reached(message), { timeout: 3000 }).toHaveLength(1);
  const [got] = reached(message)();
  expect(got).toMatchObject({ method: "POST", app: "did:web:board.example", dpop: true });
  expect(JSON.parse(got.body)).toEqual({ reports: [{ code: "uncaught", message, route: "/", count: 1 }] });
});

test("a report held for the host reaches it when the page navigates away", async ({ page }) => {
  const message = unique("left-page");
  await holdReports(page, [{ app: "did:web:board.example", message }]);
  await page.goto("about:blank");
  await expect.poll(reached(message), { timeout: 3000 }).toHaveLength(1);
});

test("reports held for two apps on one host both reach it when the page closes", async ({ page }) => {
  const board = unique("closed-board");
  const blueprints = unique("closed-blueprints");
  await holdReports(page, [
    { app: "did:web:board.example", message: board },
    { app: "did:web:blueprints.example", message: blueprints },
  ]);
  await page.close({ runBeforeUnload: true });
  await expect.poll(reached(board), { timeout: 3000 }).toHaveLength(1);
  await expect.poll(reached(blueprints), { timeout: 3000 }).toHaveLength(1);
  expect(reached(board)()[0].app).toBe("did:web:board.example");
  expect(reached(blueprints)()[0].app).toBe("did:web:blueprints.example");
});

test("six full batches in one flush all reach the host, past keepalive's 64 KiB in flight", async ({ page }) => {
  // 120 reports of every field at its longest: six requests of about 12 KB each, sent together.
  const prefix = unique("full");
  const reports = Array.from({ length: 120 }, (_, i) => ({
    app: "did:web:board.example",
    code: "c".repeat(60),
    message: `${prefix}-${i}-`.padEnd(300, "m"),
    route: `/${"r".repeat(199)}`,
  }));
  await holdReports(page, reports);
  await expect.poll(() => reportsReached(prefix)().length, { timeout: 10_000 }).toBe(120);
});
