// The person's AI gateway app (lib/roles.ts), as Alto's own lines name it: it serves every app's AI calls with its own
// keys and counts what they use, so the daily limits kept in Alto hold for none of them.
import { useEffect, useState } from "react";
import { onAppsChanged, listApps } from "../lib/apps";
import { useAccount } from "../lib/cloud";
import { appNamed, committedMoves } from "../lib/did-moves";
import { loadRoles, onRolesChanged } from "../lib/roles-account";

/** Its name; null when Alto serves the calls itself (signed out always); undefined while that isn't known. */
export function useAiGateway(): string | null | undefined {
  const { status } = useAccount();
  const [name, setName] = useState<string | null>();
  useEffect(() => {
    if (status !== "signed-in") return setName(status === "loading" ? undefined : null);
    let live = true;
    const load = async () => {
      const roles = await loadRoles();
      if (!roles) return;
      const holder = roles.holders["ai-gateway"];
      const apps = holder ? await listApps() : [];
      const app = holder && (appNamed(apps, holder) ?? appNamed(apps, holder, await committedMoves().catch(() => undefined)));
      if (live) setName(holder ? (app ? app.name : "Your AI gateway app") : null);
    };
    void load();
    const off = [onRolesChanged(() => void load()), onAppsChanged(() => void load())];
    return () => {
      live = false;
      for (const stop of off) stop();
    };
  }, [status]);
  return name;
}
