// The person's AI gateway app (lib/roles.ts), as Alto's own lines name it: it serves every app's AI calls with its own
// keys and counts what they use, so the daily limits kept in Alto hold for none of them.
import { useEffect, useRef, useState } from "react";
import { onAppsChanged, listApps } from "../lib/apps";
import { useAccount } from "../lib/cloud";
import { appNamed, committedMoves } from "../lib/did-moves";
import { loadRoles, onRolesChanged } from "../lib/roles-account";

/** Its name; null when Alto serves the calls itself (signed out always); undefined while that isn't known. */
export function useAiGateway(): string | null | undefined {
  const account = useAccount();
  const { status } = account;
  const user = account.status === "signed-in" ? account.user.id : undefined;
  /** Whose it showed last. */
  const last = useRef<string>(undefined);
  const [name, setName] = useState<string | null>();
  useEffect(() => {
    if (status !== "signed-in") return setName(status === "loading" ? undefined : null);
    let live = true;
    // Someone else's roles were read before: they say nothing about this person.
    const other = last.current !== undefined && last.current !== user;
    last.current = user;
    if (other) setName(undefined);
    const load = async (again = false) => {
      const roles = await loadRoles(again);
      if (!roles) return;
      const holder = roles.holders["ai-gateway"];
      const apps = holder ? await listApps() : [];
      const app = holder && (appNamed(apps, holder) ?? appNamed(apps, holder, await committedMoves().catch(() => undefined)));
      if (live) setName(holder ? (app ? app.name : "Your AI gateway app") : null);
    };
    void load(other);
    const off = [onRolesChanged(() => void load()), onAppsChanged(() => void load())];
    return () => {
      live = false;
      for (const stop of off) stop();
    };
  }, [status, user]);
  return name;
}
