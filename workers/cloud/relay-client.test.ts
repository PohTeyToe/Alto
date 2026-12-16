// node --test workers/cloud/relay-client.test.ts
// A personal host's end of the webhook relay (relay-client.ts) against a fake relay, no network, on a fake clock: a
// delivery the LiveWorker throws on is put aside and given again later, not lost, while the ones behind it come; only
// one still failing when the cloud's keepMs (3 days) runs out is dropped.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { RELAY_LIMITS, relayClient, type RelayDelivery } from "./relay-client.ts";

const CLOUD = "https://cloud.example.test";
const RELAY = { pull: `${CLOUD}/api/cloud/cli/relay/r1/pull` };

/** A relay holding deliveries 1 to n, all arrived at 0, as relay.ts keeps them: ack deletes, later puts aside. */
function fakeRelay(n: number) {
  const waiting = new Map<number, { due: number }>();
  for (let seq = 1; seq <= n; seq++) waiting.set(seq, { due: 0 });
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (pathname.endsWith("/pull")) {
      const deliveries = [...waiting].filter(([, d]) => d.due <= Date.now()).map(([seq]) => ({ seq, at: 0, headers: [], body: btoa(`event ${seq}`) }));
      return Response.json({ deliveries });
    }
    if (pathname.endsWith("/ack")) {
      const { upTo, seqs = [] } = body as { upTo: number; seqs?: number[] };
      for (const seq of waiting.keys()) if (seq <= upTo || seqs.includes(seq)) waiting.delete(seq);
      return Response.json({ ok: true });
    }
    if (pathname.endsWith("/later")) {
      const { seq, afterS } = body as { seq: number; afterS: number };
      waiting.get(seq)!.due = Date.now() + afterS * 1000;
      return Response.json({ ok: true });
    }
    return new Response(null, { status: 404 });
  };
  return { waiting, fetch: fetch as typeof globalThis.fetch };
}

/** Pulls a round every `stepMs` of the fake clock, until nothing waits or `untilMs`. */
async function drain(once: () => Promise<number>, waiting: Map<number, unknown>, stepMs: number, untilMs: number) {
  while (waiting.size && Date.now() <= untilMs) {
    await once();
    mock.timers.tick(stepMs);
  }
}

test("the LiveWorker down for a minute: the webhook is delivered once it is back", async (t) => {
  mock.timers.enable({ apis: ["Date"], now: 0 });
  t.after(() => mock.timers.reset());
  const relay = fakeRelay(1);
  const dropped: number[] = [];
  const client = relayClient({ cloud: CLOUD, token: async () => "token", fetch: relay.fetch, onDropped: (d) => void dropped.push(d.seq) });
  const handled: number[] = [];
  const onDelivery = async (d: RelayDelivery) => {
    if (Date.now() < 60_000) throw new Error("503 from the actor");
    handled.push(d.seq);
  };

  await drain(() => client.once(RELAY, onDelivery, 0), relay.waiting, 1000, 10 * 60_000);

  assert.deepEqual(handled, [1]);
  assert.deepEqual(dropped, []);
  assert.equal(relay.waiting.size, 0);
});

test("a delivery that keeps failing doesn't hold up the ones behind it, and is dropped only when keepMs runs out", async (t) => {
  mock.timers.enable({ apis: ["Date"], now: 0 });
  t.after(() => mock.timers.reset());
  t.mock.method(console, "warn", () => {});
  const relay = fakeRelay(3);
  const dropped: { seq: number; at: number }[] = [];
  const client = relayClient({ cloud: CLOUD, token: async () => "token", fetch: relay.fetch, onDropped: (d) => void dropped.push({ seq: d.seq, at: Date.now() }) });
  const handled: number[] = [];
  const onDelivery = async (d: RelayDelivery) => {
    if (d.seq === 1) throw new Error("unknown event type");
    handled.push(d.seq);
  };

  await client.once(RELAY, onDelivery, 0);
  assert.deepEqual(handled, [2, 3]);
  assert.deepEqual([...relay.waiting.keys()], [1]);

  await drain(() => client.once(RELAY, onDelivery, 0), relay.waiting, 60_000, 2 * RELAY_LIMITS.keepMs);
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0]!.seq, 1);
  assert.ok(dropped[0]!.at >= RELAY_LIMITS.keepMs - 2 * 60_000 && dropped[0]!.at < RELAY_LIMITS.keepMs);
  assert.equal(relay.waiting.size, 0);
});
