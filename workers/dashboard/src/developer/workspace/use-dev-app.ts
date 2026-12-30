import { useEffect, useState } from "react";
import { getDevApp } from "../dev-apps";
import { onDevAppsChanged, type DevApp } from "../dev-store";

/** The dev app at /dev/<id>, kept up to date: undefined while it loads (and with no id), null when there is none. */
export function useDevApp(id: string | undefined): [DevApp | null | undefined, (app: DevApp) => void] {
  const [loaded, setLoaded] = useState<{ id: string; app: DevApp | null }>();
  useEffect(() => {
    if (!id) return;
    let stale = false;
    const load = () => getDevApp(id).then((app) => !stale && setLoaded({ id, app: app ?? null }));
    void load();
    const off = onDevAppsChanged((c) => {
      if (c.id === id) void load();
    });
    return () => {
      stale = true;
      off();
    };
  }, [id]);
  return [loaded && loaded.id === id ? loaded.app : undefined, (app) => setLoaded({ id: app.id, app })];
}
