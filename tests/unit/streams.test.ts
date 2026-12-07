// An event stream the platform can end (cloud/streams.ts): at an agent's token's or a signed URL's expiry, or when
// its person's access ends. The edge's wiring: tests/cloud/signed-url.spec.ts and tests/cloud/agents.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { endable } from "../../cloud/streams";

const enc = new TextEncoder();

/** An app's event stream: one event now, then one every 50 ms until the platform cancels it. */
function events() {
  const app = { cancelled: false };
  let timer: ReturnType<typeof setInterval> | undefined;
  let n = 0;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode("data: 0\n\n"));
      timer = setInterval(() => c.enqueue(enc.encode(`data: ${++n}\n\n`)), 50);
    },
    cancel() {
      clearInterval(timer);
      app.cancelled = true;
    },
  });
  return { app, res: new Response(body, { headers: { "content-type": "text/event-stream", "x-app": "kept" } }) };
}

/** `res` read to its end: how many events came, and how long (in the test's fake time) until it ended. */
async function drain(res: Response) {
  const reader = res.body!.getReader();
  const started = Date.now();
  let events = 0;
  while (!(await reader.read()).done) events += 1;
  return { events, ms: Date.now() - started };
}

describe("endable", () => {
  // Time is fake, moved only by the test, so a busy machine never decides one.
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] }));
  afterEach(() => vi.useRealTimers());

  it("ends an event stream when it expires, and cancels the app's side", async () => {
    const { app, res } = events();
    let ended = 0;
    const made = endable(res, Date.now() + 300, () => ended++)!;
    expect(made.res.headers.get("x-app")).toBe("kept");
    const drained = drain(made.res);
    await vi.advanceTimersByTimeAsync(299);
    expect(app.cancelled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const { events: got, ms } = await drained;
    expect(got).toBeGreaterThan(1);
    expect(ms).toBe(300);
    expect(app.cancelled).toBe(true);
    expect(ended).toBe(1);
  });

  it("ends one that has expired already at once", async () => {
    const { app, res } = events();
    const made = endable(res, Date.now() - 1000)!;
    const drained = drain(made.res);
    await vi.advanceTimersByTimeAsync(0);
    expect((await drained).ms).toBe(0);
    expect(app.cancelled).toBe(true);
  });

  it("ends on cut(), and once however it ends", async () => {
    const { app, res } = events();
    let ended = 0;
    const made = endable(res, Date.now() + 60_000, () => ended++)!;
    setTimeout(made.cut, 100);
    const drained = drain(made.res);
    await vi.advanceTimersByTimeAsync(100);
    expect((await drained).ms).toBe(100);
    made.cut();
    expect(app.cancelled).toBe(true);
    expect(ended).toBe(1);
  });

  it("lets a stream that ends by itself end, and leaves other answers as they are", async () => {
    let ended = 0;
    const made = endable(new Response("data: 1\n\n", { headers: { "content-type": "text/event-stream" } }), Date.now() + 60_000, () => ended++)!;
    expect(await made.res.text()).toBe("data: 1\n\n");
    expect(ended).toBe(1);
    expect(endable(new Response("pkg", { headers: { "content-type": "application/gzip" } }), Date.now())).toBeUndefined();
    expect(endable(new Response(null, { status: 204, headers: { "content-type": "text/event-stream" } }), Date.now())).toBeUndefined();
  });
});
