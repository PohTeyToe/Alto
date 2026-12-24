// The Mac app that runs a person's agents, as its release job publishes it (worker.ts macDownload): Alto (harness-sdk's
// apps/alto-desktop), once a build of it is there that Apple has notarized, and until then Agentbase
// (apps/agentbase-desktop), whose place it takes. Each has a zip that is always the newest build's, and a manifest.
import { useEffect, useState } from "react";

export interface MacApp {
  name: "Alto" | "Agentbase";
  /** Its download. */
  zip: string;
  size: number;
  /** Apple has checked it: macOS opens it without the Open Anyway step. */
  notarized: boolean;
}

const read = async (name: MacApp["name"], at: string): Promise<MacApp | null> => {
  const res = await fetch(`${at}.json`, { cache: "no-store" });
  const m = res.ok ? ((await res.json()) as { size?: unknown; notarized?: unknown } | null) : null;
  return m && typeof m.size === "number" ? { name, zip: `${at}.zip`, size: m.size, notarized: m.notarized === true } : null;
};
const newest = async () => {
  const alto = await read("Alto", "/desktop/Alto-mac").catch(() => null);
  return alto?.notarized ? alto : read("Agentbase", "/agentbase/Agentbase-mac").catch(() => null);
};

/** The one people get now: undefined while it's read, null when there is none. */
export function useMacApp(): MacApp | null | undefined {
  const [app, setApp] = useState<MacApp | null>();
  useEffect(() => {
    let dead = false;
    void newest().then((a) => !dead && setApp(a));
    return () => void (dead = true);
  }, []);
  return app;
}
