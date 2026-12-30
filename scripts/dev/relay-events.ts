import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { json, readBody, type Ask, type Reply } from "./relay-requests.ts";

const PUSH_TIMEOUT_MS = 20_000;
const KEEP_BUNDLES = 20;

interface Client {
  res: ServerResponse;
}

interface Pending {
  resolve: (reply: Reply) => void;
  timer: NodeJS.Timeout;
}

interface StoredPush {
  id: string;
  slot: string;
  bundle: Uint8Array;
}

export function createRelayEvents() {
  const clients: Client[] = [];
  const pending = new Map<string, Pending>();
  const bundles = new Map<string, StoredPush>();
  /** Pushes that arrived with no dashboard open; delivered on connect. */
  const queued: StoredPush[] = [];

  const newest = () => clients[clients.length - 1];

  const send = (client: Client, event: string, data: unknown) =>
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const keep = (push: StoredPush) => {
    bundles.set(push.id, push);
    while (bundles.size > KEEP_BUNDLES) bundles.delete(bundles.keys().next().value!);
  };

  /** Sends an event to the newest dashboard and waits for its reply. */
  const ask: Ask = (event, data, timeoutMs) =>
    new Promise<Reply>((resolve) => {
      const client = newest();
      if (!client) {
        resolve({ ok: false, error: "no-dashboard" });
        return;
      }
      const timer = setTimeout(() => {
        pending.delete(data.id);
        resolve({ ok: false, error: "timeout" });
      }, timeoutMs);
      pending.set(data.id, { resolve, timer });
      send(client, event, data);
    });

  async function handlePush(req: IncomingMessage, res: ServerResponse, url: URL) {
    const body = await readBody(req);
    const bundle = body;
    const slot = url.searchParams.get("slot") ?? undefined;
    if (!slot) throw new Error("slot missing: name the app with ?slot=<name>");
    const push: StoredPush = { id: randomUUID(), slot: slot.slice(0, 200), bundle };
    keep(push);
    if (!newest()) {
      queued.push(push);
      json(res, 202, {
        status: "queued",
        message: "No Alto tab is open. The app installs when you open Alto.",
      });
      return;
    }
    const reply = await ask("push", { id: push.id, slot: push.slot }, PUSH_TIMEOUT_MS);
    if (reply.ok) json(res, 200, reply.result);
    else if (reply.error === "timeout") {
      json(res, 504, { status: "timeout", message: "Alto did not answer in time." });
    } else json(res, 422, { status: "error", message: reply.error });
  }

  function listen(req: IncomingMessage, res: ServerResponse) {
    const client: Client = { res };
    clients.push(client);
    const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
    req.on("close", () => {
      clearInterval(ping);
      const i = clients.indexOf(client);
      if (i >= 0) clients.splice(i, 1);
    });
    // Deliver pushes that came in while no dashboard was open.
    for (const push of queued.splice(0)) {
      keep(push);
      void ask("push", { id: push.id, slot: push.slot }, PUSH_TIMEOUT_MS);
    }
  }

  function answer(reply: Reply & { id: string }) {
    const waiter = pending.get(reply.id);
    if (waiter) {
      clearTimeout(waiter.timer);
      pending.delete(reply.id);
      waiter.resolve(reply);
    }
  }

  const getPush = (id: string) => bundles.get(id);
  return { ask, handlePush, listen, answer, getPush };
}
