// node --test workers/cloud/relay-client.test.ts
// A personal host's end of the webhook relay (relay-client.ts) against a fake relay, no network: a delivery the
// LiveWorker keeps throwing on is dropped after RELAY_LIMITS.attempts hand-overs in a row, so the ones behind it aren't
// held up until the cloud drops them (keepMs, 3 days).
import assert from "node:assert/strict";
import { test } from "node:test";
import { RELAY_LIMITS, relayClient, type RelayDelivery } from "./relay-client.ts";

const CLOUD = "https://cloud.example.test";
const RELAY = { pull: `${CLOUD}/api/cloud/cli/relay/r1/pull` };

/** A relay holding deliveries 1 to n: a pull answers those past the last acknowledgement, an ack drops up to `upTo`. */
function fakeRelay(n: number) {
  const state = { acked: 0, acks: [] as number[] };
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    if (pathname.endsWith("/pull")) {
      const deliveries = [];
      for (let seq = state.acked + 1; seq <= n; seq++) deliveries.push({ seq, at: 0, headers: [], body: btoa(`event ${seq}`) });
      return Response.json({ deliveries });
    }
    if (pathname.endsWith("/ack")) {
      const { upTo } = JSON.parse(String(init?.body)) as { upTo: number };
      state.acks.push(upTo);
      state.acked = Math.max(state.acked, upTo);
      return Response.json({ ok: true });
    }
    return new Response(null, { status: 404 });
  };
  return { state, fetch: fetch as typeof globalThis.fetch };
}

/** Pulls round after round (as run does, without its backoff) until all n are acknowledged, or 20 rounds. */
async function drain(once: () => Promise<number>, state: { acked: number }, n: number) {
  const errors: unknown[] = [];
  for (let round = 0; round < 20 && state.acked < n; round++) await once().catch((e: unknown) => errors.push(e));
  return errors;
}

test("a delivery the LiveWorker keeps throwing on is dropped after RELAY_LIMITS.attempts tries, and the ones behind it are handed over", async () => {
  const relay = fakeRelay(3);
  const dropped: { seq: number; body: string; error: unknown }[] = [];
  const client = relayClient({
    cloud: CLOUD,
    token: async () => "token",
    fetch: relay.fetch,
    onDropped: (d, error) => void dropped.push({ seq: d.seq, body: new TextDecoder().decode(d.body), error }),
  });
  const bad = new Error("unknown event type");
  const tries: number[] = [];
  const handled: number[] = [];
  const onDelivery = async (d: RelayDelivery) => {
    tries.push(d.seq);
    if (d.seq === 1) throw bad;
    handled.push(d.seq);
  };

  const errors = await drain(() => client.once(RELAY, onDelivery, 0), relay.state, 3);

  assert.deepEqual(handled, [2, 3]);
  assert.deepEqual(tries, [...Array<number>(RELAY_LIMITS.attempts).fill(1), 2, 3]);
  // Each try before the last throws out of once (run backs off) and acknowledges nothing.
  assert.deepEqual(errors, Array<unknown>(RELAY_LIMITS.attempts - 1).fill(bad));
  assert.deepEqual(relay.state.acks, [3]);
  assert.deepEqual(dropped, [{ seq: 1, body: "event 1", error: bad }]);
});

test("a delivery that goes through before the cap isn't dropped, and the next one that fails counts from its own first try", async () => {
  const relay = fakeRelay(2);
  const dropped: number[] = [];
  const client = relayClient({ cloud: CLOUD, token: async () => "token", fetch: relay.fetch, onDropped: (d) => void dropped.push(d.seq) });
  const tries: number[] = [];
  const onDelivery = async (d: RelayDelivery) => {
    tries.push(d.seq);
    // 1 fails twice, then goes through; 2 always fails.
    if (d.seq === 2 || tries.length <= 2) throw new Error(`can't take ${d.seq}`);
  };

  const errors = await drain(() => client.once(RELAY, onDelivery, 0), relay.state, 2);

  assert.deepEqual(tries, [1, 1, 1, ...Array<number>(RELAY_LIMITS.attempts).fill(2)]);
  assert.equal(errors.length, 2 + RELAY_LIMITS.attempts - 1);
  assert.deepEqual(relay.state.acks, [1, 2]);
  assert.deepEqual(dropped, [2]);
});
