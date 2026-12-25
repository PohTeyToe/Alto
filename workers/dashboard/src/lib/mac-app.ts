// Alto for Mac, which runs a person's agents on it, as worker.ts macDownload hands it out: there once a build of it is
// that Apple has notarized. Until then it is coming soon, and nothing else is offered in its place.
import { useEffect, useState } from "react";
import { altoDesktop } from "./alto-desktop";

export interface MacApp {
  /** Its download: always the newest build's. */
  zip: string;
  size: number;
}

const AT = "/desktop/Alto-mac";
const read = async (): Promise<MacApp | null> => {
  const res = await fetch(`${AT}.json`, { cache: "no-store" });
  const m = res.ok ? ((await res.json()) as { size?: unknown; notarized?: unknown } | null) : null;
  return m?.notarized === true && typeof m.size === "number" ? { zip: `${AT}.zip`, size: m.size } : null;
};
/** Read once a page: more than one place asks. */
let reading: Promise<MacApp | null> | undefined;

/** The download people get now: undefined while it's read, null while there is none. */
export function useMacApp(): MacApp | null | undefined {
  const [app, setApp] = useState<MacApp | null>();
  useEffect(() => {
    let dead = false;
    void (reading ??= read().catch(() => null)).then((a) => !dead && setApp(a));
    return () => void (dead = true);
  }, []);
  return app;
}

export const COMING_SOON = "Alto for Mac is coming soon";
/** What someone with no computer to run agents on can do about it; undefined while it's read. */
export function useSetUpWords(): string | undefined {
  const app = useMacApp();
  if (altoDesktop()) return "Set up this Mac on the Agents page";
  return app === undefined ? undefined : app ? "Set up a Mac on the Agents page" : COMING_SOON;
}
