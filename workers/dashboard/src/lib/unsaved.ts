// A permission answer that couldn't be saved with no page of its own left to say so (closed right after the click, say)
// is told the next time Alto is open, with the way to set it again, and filed (decisions.ts onUnsaved).
import { listApps } from "./apps";
import { onUnsaved, takesAway } from "./decisions";
import { CAPABILITIES } from "./permissions";
import { openSettings } from "./sandbox";
import { shownName } from "./shown-name";
import { offerReload } from "./stale-chunks";

export function tellUnsaved(): void {
  onUnsaved((failures) => {
    for (const { d } of failures) reportError(new Error(`A permission answer couldn't be saved: ${d.kind}, ${d.cap}`));
    void (async () => {
      const { d } = failures[0]!;
      const app = (await listApps().catch(() => [])).find((a) => a.bundleId === d.did);
      const what = `${d.kind === "limit" ? "limit" : "answer"} on ${CAPABILITIES[d.cap].label}${app ? ` for ${shownName(app.name)}` : ""}${failures.length > 1 ? ` and ${failures.length - 1} more` : ""}`;
      offerReload(takesAway(d) ? `Alto hasn't saved your ${what} yet. It holds in this browser, and Alto keeps trying.` : `Alto couldn't save your ${what}. Set it again in Settings.`, { label: "Settings", run: () => openSettings("permissions") });
    })();
  });
}
