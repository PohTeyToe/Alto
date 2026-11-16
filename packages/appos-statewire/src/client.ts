// appos-statewire/client: a Statewire transport to an appOS cloud instance.
//
//   const cloud = await appos.cloud();
//   const room = cloud.room("Board", name);
//   const { state, commands } = useStatewire({ transport: cloudTransport(room) });
//
// The transport is StatewireHttp (SSE + POST frames) on the instance's /sw
// path. Every request carries the app token and this build's version; on a
// 401 Statewire retries with `staleAuth`, which fetches a new token. Version
// negotiation between client and host is Statewire's own (Statewire-Version
// and Statewire-Protocol headers), on top of the cloud's upgrade rules.
import { StatewireHttp, type Statewire } from "statewire";
import { explain, CloudError, type Instance } from "appos-cloud";

type HttpOptions = Parameters<typeof StatewireHttp>[0];

type Commands = Statewire.Commands;

export function cloudTransport<TState = unknown, TCommands extends Commands = Commands>(
  instance: Instance,
  options: Omit<HttpOptions, "url" | "headers" | "fetch"> = {},
) {
  return StatewireHttp<TState, TCommands>({
    ...options,
    url: `${instance.path}/sw`,
    headers: async ({ staleAuth }) => instance.headers(staleAuth),
    // Every request, /frames included (Statewire sends only its lease
    // there), carries the app token and build: the cloud checks both before
    // anything reaches the instance.
    fetch: async (input, init = {}) => {
      const headers = new Headers(init.headers);
      (await instance.headers()).forEach((v, k) => headers.set(k, v));
      const res = await fetch(input, { ...init, headers });
      // Sign-in, update and approval problems get the SDK's own sheets.
      if (!res.ok && instance.cloud.ui && res.status !== 401) {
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
