import { CLOUD, parseLiveWorkerId } from "./live-workers.ts";
import { loopback, webOrigin } from "./web-origin.ts";

/** The host's origin as the shell gave it: https (http on this machine), an origin and nothing more. */
export const hostOrigin = (raw: unknown): string | undefined => webOrigin(raw, 2048);

/** Whether a file is on the host that runs the shell: an Alto cloud file, one on this device, or none. */
export const onShellHost = (actor: string | undefined): boolean => {
  const named = parseLiveWorkerId(actor)?.host;
  return !named || named === CLOUD;
};

/**
 * The host an app's own calls go to (backend.fetch()), from the file this frame was opened on, never from the host the
 * page names: a file names its host, as its address does (its id is "<host>-<Class>-<key>"). A file in the Alto cloud
 * ("cloud-…"), one on this device, or none lives on the host that runs the shell: the origin the browser says framed this
 * page (`framedBy`), which the page can't choose. A lying page can only hand the app another file, on its own host.
 */
export function fileHost(actor: string | undefined, framedBy: string | undefined): string | undefined {
  const named = parseLiveWorkerId(actor)?.host;
  if (!named || named === CLOUD) return hostOrigin(framedBy);
  return hostOrigin(`${loopback(named.replace(/:\d+$/, "")) ? "http" : "https"}://${named}`);
}
