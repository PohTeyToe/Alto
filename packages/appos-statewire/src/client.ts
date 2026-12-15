// appos-statewire/client: a Statewire transport to an appOS LiveWorker.
//
//   const board = await appos.liveWorkers.open(id);
//   const { state, commands } = useStatewire({ transport: cloudTransport(board) });
//
// The transport is StatewireHttp (SSE + POST frames) on the LiveWorker's /sw
// path, sent through the LiveWorker (LiveWorker.fetch, on backend.fetch): the backend has no
// URL, so nothing here goes through the page's fetch. The shell adds the app
// token and this build's version to every request, /frames included, and
// refreshes the token itself. Version negotiation between client and host
// is Statewire's own (Statewire-Version and Statewire-Protocol headers), on
// top of the cloud's upgrade rules.
//
// It also keeps a page's commands through a stream that stops. Statewire reads one 403 or 410 to its stream or a
// frame as final: the command in flight fails "lost (stream-gone)" and every later one "aborted (stream-gone)",
// unsent, until the page reloads. Here:
//   - a 403 or 410 reads as "try again" (503) for up to RECONNECT_MS: Statewire attaches again and sends the commands
//     it still holds under their own numbers, which the file's host remembers (fileClients), so none is lost and none
//     runs twice. A 410 is the file's host closing for a restart; a 403 is often a token that was being refreshed.
//   - when it still refuses after that, the stream stops, and the page reports why to appOS (stream-stopped: the
//     reason and status only).
//   - a command Statewire fails unsent because the stream is stopped ("aborted (stream-gone)") reconnects it, waits up
//     to RECONNECT_MS and goes once more: it never reached the file, so sending it again can't run it twice. One that
//     was sent and lost isn't sent again here, since it may have run.
import { useResource, resource } from "@assistant-ui/tap";
// @ts-expect-error tap's react-shim ships no types: it is React's hooks, run as tap's inside a resource.
import * as shim from "@assistant-ui/tap/react-shim";
import { StatewireSendError, type Statewire } from "statewire";
import { StatewireHttp } from "statewire/http";
import { appos, type LiveWorker } from "@assistant-ui/appos";

const { useEffect, useRef, useState } = shim as typeof import("react");

type HttpOptions = Parameters<typeof StatewireHttp>[0];

type Commands = Statewire.Commands;

/** How long a refusal is taken for a passing one, and how long a command waits for a stopped stream to come back. */
const RECONNECT_MS = 15_000;

/** A command Statewire failed without sending it, because the stream had stopped. */
const unsent = (e: unknown) => e instanceof StatewireSendError && e.failure.fate === "aborted" && e.failure.cause === "stream-gone";

type Props = { liveWorker: LiveWorker; options: Omit<HttpOptions, "url" | "fetch"> };

const useCloudTransport = ({ liveWorker, options }: Props) => {
  /** When the stream's refusals in a row began, or undefined while it isn't refused. */
  const refusedSince = useRef<number | undefined>(undefined);
  const remote = useResource(
    StatewireHttp({
      ...options,
      // A backend path, not a URL: only backend.fetch understands it.
      url: `${liveWorker.path}/sw`,
      fetch: async (input: RequestInfo | URL, init: RequestInit = {}) => {
        // Statewire passes `${url}/stream` and `${url}/frames`: backend paths under the LiveWorker's. LiveWorker.fetch
        // gives sign-in, update and approval problems the SDK's own sheets, for this LiveWorker.
        if (typeof input !== "string" || !input.startsWith(`${liveWorker.path}/`)) throw new TypeError("cloudTransport sends the LiveWorker's backend paths only.");
        const res = await liveWorker.fetch(input.slice(liveWorker.path.length), init);
        if (res.status !== 403 && res.status !== 410) {
          if (res.ok && input.endsWith("/stream")) refusedSince.current = undefined;
          return res;
        }
        const since = (refusedSince.current ??= Date.now());
        if (Date.now() - since >= RECONNECT_MS) {
          // Refused for good: Statewire stops the stream, and a later command starts a new try.
          refusedSince.current = undefined;
          return res;
        }
        await res.body?.cancel().catch(() => {});
        return new Response(null, { status: 503, statusText: `was ${res.status}` });
      },
    } as HttpOptions),
  );
  const latest = useRef(remote);
  latest.current = remote;
  /** Commands waiting for the stream to attach again. */
  const waiting = useRef(new Set<() => void>());
  const { connection } = remote;
  useEffect(() => {
    if (connection.status === "connected") for (const go of waiting.current) go();
    // Why it stopped, in fixed words only: the reason, and the HTTP status when that is what Statewire says.
    if (connection.status === "stopped")
      appos.reportError("stream-stopped", `${connection.reason}${/^HTTP \d{3}$/.test(connection.message ?? "") ? ` (${connection.message})` : ""}`);
  }, [connection]);
  const [commands] = useState(() => {
    const attached = () =>
      new Promise<void>((resolve, reject) => {
        const go = () => {
          clearTimeout(timer);
          waiting.current.delete(go);
          resolve();
        };
        const timer = setTimeout(() => {
          waiting.current.delete(go);
          reject(new StatewireSendError({ fate: "aborted", cause: "stream-gone" }));
        }, RECONNECT_MS);
        waiting.current.add(go);
        latest.current.connection.reconnect();
      });
    const send = (method: string, args: unknown[]) => (latest.current.commands as Record<string, (...a: unknown[]) => Promise<unknown>>)[method]!(...args);
    return new Proxy({} as Record<string, (...args: unknown[]) => Promise<unknown>>, {
      get: (_, method) =>
        typeof method !== "string"
          ? undefined
          : async (...args: unknown[]) => {
              try {
                return await send(method, args);
              } catch (e) {
                if (!unsent(e)) throw e;
                await attached();
                return await send(method, args);
              }
            },
    });
  });
  // The remote as Statewire made it (its getters read live), with these commands.
  return Object.create(remote, { commands: { value: commands, enumerable: true } }) as typeof remote;
};

const CloudTransport = resource(useCloudTransport);

export function cloudTransport<TState = unknown, TCommands extends Commands = Commands>(
  liveWorker: LiveWorker,
  options: Omit<HttpOptions, "url" | "fetch"> = {},
) {
  return CloudTransport({ liveWorker, options }) as unknown as ReturnType<typeof StatewireHttp<TState, TCommands>>;
}
