import { useEffect, useState } from "react";
import { Skeleton, SkeletonWait } from "./SkeletonReveal";
import { Icon } from "./Icon";
import { Popover } from "./Popover";
import { getApp, onAppsChanged, type InstalledApp } from "../lib/apps";
import { getLiveFile, onLiveFilesChanged } from "../lib/live-files";
import { appManifest } from "../lib/hosted";
import { backendApp, mcpListing, mcpToolsChanged } from "../lib/backend";
import { isBuiltinId } from "../lib/tab-ids";
import type { McpTool } from "../lib/swbn/mcp-listing";

/** A tab's file whose app serves agents tools (alto.mcp): its app and its LiveWorker. */
interface ToolsFile {
  app: InstalledApp;
  lw: string;
}

/** The tab's file, while its app declares alto.mcp and it is on a host (a LiveWorker); else null. */
function useToolsFile(id: string): ToolsFile | null {
  const [file, setFile] = useState<ToolsFile | null>(null);
  useEffect(() => {
    if (isBuiltinId(id)) return;
    let gone = false;
    const read = async () => {
      const g = await getLiveFile(id);
      const app = g?.kind === "cloud" && g.actor && !g.actors ? await getApp(g.app) : undefined;
      const next = app && g?.actor && appManifest(app).mcp === true ? { app, lw: g.actor } : null;
      if (!gone) setFile((was) => (was?.app === next?.app && was?.lw === next?.lw ? was : next));
    };
    const sync = () => void read().catch(() => {});
    sync();
    const offApps = onAppsChanged(sync);
    const offFiles = onLiveFilesChanged(sync);
    return () => {
      gone = true;
      offApps();
      offFiles();
    };
  }, [id]);
  return file;
}

type Listing = McpTool[] | { error: string };

/**
 * The tools a tab's file serves agents (its MCP server's tools/list), on a quiet button that shows with the tab's close
 * button. Hovering or pressing it lists them, each with its one-line description; while the list shows, a change the
 * server announces (tools/list_changed) reads them again. Nothing is called.
 */
export function TabTools({ id, name }: { id: string; name: string }) {
  const file = useToolsFile(id);
  const [open, setOpen] = useState(false);
  const [tools, setTools] = useState<Listing>();
  useEffect(() => setTools(undefined), [file]);
  useEffect(() => {
    if (!open || !file) return;
    const stop = new AbortController();
    const backend = backendApp(file.app);
    const list = () =>
      void mcpListing(backend, file.lw).then(
        (l) => !stop.signal.aborted && setTools(l.tools),
        (e: unknown) => !stop.signal.aborted && setTools({ error: e instanceof Error ? e.message : String(e) }),
      );
    list();
    // Listens while it shows. A stream that ends (the file restarted, a new build) is read again and heard again, a
    // few seconds on; a server that won't listen is read only as the list opens.
    const listen = (): void =>
      void mcpToolsChanged(backend, file.lw, list, stop.signal).then(
        () => {
          if (stop.signal.aborted) return;
          setTimeout(() => {
            if (stop.signal.aborted) return;
            list();
            listen();
          }, 3000);
        },
        () => {},
      );
    listen();
    return () => stop.abort();
  }, [open, file]);
  if (!file) return null;
  return (
    <Popover
      className={`app-tab-tools${open ? " open" : ""}`}
      aria-label={`${name}'s tools`}
      panelClassName="tab-tools"
      onOpenChange={setOpen}
      title=""
      onPointerDown={(e) => e.stopPropagation()}
      content={
        // In the tab's <li>: its name's tooltip and its press (drag, open) stay out of the list.
        <div title="" onPointerDown={(e) => e.stopPropagation()}>
          <p className="tab-tools-head">Tools for agents</p>
          {!tools ? (
            // The list's own lines, on their way.
            <SkeletonWait label="Reading the tools" className="tab-tools-wait">
              <Skeleton width={96} />
              <Skeleton width={148} />
              <Skeleton width={72} />
            </SkeletonWait>
          ) : "error" in tools ? (
            <p className="error" role="alert">
              Couldn't read them: {tools.error}
            </p>
          ) : tools.length === 0 ? (
            <p>None.</p>
          ) : (
            <ul aria-label="Tools">
              {tools.map((t) => (
                <li key={t.name} title={t.description}>
                  <code>{t.name}</code>
                  {t.description && <span>{firstLine(t.description)}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      }
    >
      <Icon name="wrench-01" size={14} />
    </Popover>
  );
}

/** A description's first sentence or line: the rest is on hover (title). */
function firstLine(text: string): string {
  const line = text.split("\n")[0]!.trim();
  const sentence = /^.+?[.!?](?=\s|$)/.exec(line)?.[0];
  return sentence ?? line;
}
