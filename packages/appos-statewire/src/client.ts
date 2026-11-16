// appos-statewire/client: a Statewire transport to an appOS cloud instance.
//
//   const cloud = await appos.cloud();
//   const room = cloud.room("Board", name);
//   const { state, commands } = useStatewire({ transport: cloudTransport(room) });
//
// The transport is StatewireHttp (SSE + POST frames) on the instance's /sw
// path, sent through the backend handle (backend.fetch): the backend has no
// URL, so nothing here goes through the page's fetch. The shell adds the app
// token and this build's version to every request, /frames included, and
// refreshes the token itself. Version negotiation between client and host
// is Statewire's own (Statewire-Version and Statewire-Protocol headers), on
// top of the cloud's upgrade rules.
import { StatewireHttp, type Statewire } from "statewire";
import { backend, explain, CloudError, type Instance } from "appos-cloud";

type HttpOptions = Parameters<typeof StatewireHttp>[0];

type Commands = Statewire.Commands;

export function cloudTransport<TState = unknown, TCommands extends Commands = Commands>(
  instance: Instance,
  options: Omit<HttpOptions, "url" | "fetch"> = {},
) {
  return StatewireHttp<TState, TCommands>({
    ...options,
    // A backend path, not a URL: only backend.fetch understands it.
    url: `${instance.path}/sw`,
    fetch: async (input: RequestInfo | URL, init: RequestInit = {}) => {
      // Statewire passes `${url}/stream` and `${url}/frames`: backend paths.
      if (typeof input !== "string") throw new TypeError("cloudTransport sends backend paths only.");
      const res = await backend.fetch(input, init);
      // Sign-in, update and approval problems get the SDK's own sheets.
      if (!res.ok && instance.cloud.ui) {
        try {
          const b = (await res.clone().json()) as { error?: string; message?: string } & Record<string, unknown>;
          if (typeof b.error === "string") explain(new CloudError(b.error, b.message ?? b.error, res.status, b));
        } catch {
          /* not one of ours */
        }
      }
      return res;
    },
  } as HttpOptions);
}
