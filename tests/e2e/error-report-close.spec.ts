// Error reports the shell still holds reach the file's host when its page closes or navigates away
// (src/lib/error-filing.ts, AUI-757). A real page, in Chromium and in WebKit (the "webkit" project): WebKit drops a
// fetch that starts after an await in pagehide, so the host's signed POST must start in the handler itself. Fakes run
// synchronously and can't show that. The host is a real server here, so a request is seen only if it left the page.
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
      res.writeHead(202, { ...cors, "content-type": "application/json" }).end('{"kept":1}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  host = `localhost:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** The shell's page with a host signed in and one app's report held for it (the shell waits 5 s before sending). */
async function holdReport(page: Page, message: string) {
  await page.goto("/");
  await page.locator(".shell > .main").waitFor();
  await page.evaluate(
    async ({ host, message }) => {
      const { LiveWorkerHostClient, newDpopKey } = (await import("/src/lib/live-workers/host-client.ts" as string)) as typeof import("../../src/lib/live-workers/host-client");
      const { registerLiveWorkerHost } = (await import("/src/lib/live-workers/hosts.ts" as string)) as typeof import("../../src/lib/live-workers/hosts");
      const { fileAppErrorReport } = (await import("/src/lib/error-filing.ts" as string)) as typeof import("../../src/lib/error-filing");
      registerLiveWorkerHost(new LiveWorkerHostClient({ url: `http://${host}`, token: "t".repeat(43), key: await newDpopKey() }));
      fileAppErrorReport({ bundleId: "did:web:board.example", key: "k" }, `${host}-Board-k1`, { code: "uncaught", message, route: "/" });
      // What a person does in the 5 s: anything, for a moment.
      await new Promise((r) => setTimeout(r, 300));
    },
    { host, message },
  );
}

const reached = (message: string) => () => seen.filter((s) => s.body.includes(message));

/** A message no other run's report has (retries and repeats share the server). */
const unique = (what: string) => `${what}-${Math.random().toString(36).slice(2, 10)}`;

test("a report held for the host reaches it when the page closes", async ({ page }) => {
  const message = unique("closed-page");
  await holdReport(page, message);
  await page.close({ runBeforeUnload: true });
  await expect.poll(reached(message), { timeout: 3000 }).toHaveLength(1);
  const [got] = reached(message)();
  expect(got).toMatchObject({ method: "POST", app: "did:web:board.example", dpop: true });
  expect(JSON.parse(got.body)).toEqual({ reports: [{ code: "uncaught", message, route: "/", count: 1 }] });
});

test("a report held for the host reaches it when the page navigates away", async ({ page }) => {
  const message = unique("left-page");
  await holdReport(page, message);
  await page.goto("about:blank");
  await expect.poll(reached(message), { timeout: 3000 }).toHaveLength(1);
});
