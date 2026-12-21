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
import { errorLine } from "./looks";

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
    // Over the end of the tab, so it takes no room of its own: it shows while the tab is hovered or it is focused from
    // the keyboard, and the name fades out under it. A touch screen has no hover: there the tab that is shown has it.
    // TabTools.tsx: the tools a tab's file serves agents, on a button as quiet as Close, just before it. A tab with it
    // keeps some of its name while both show. A little more to hit than it shows.
    <Popover
      className={`app-tab-tools desk:[.shell.in-app_.app-tab:not(.active)_&]:top-[5px] desk:[.shell.in-app_.app-tab:not(.active)_&]:right-[27px] focus-visible:opacity-100 focus-visible:pointer-events-auto [&:is(:hover,_.open)]:bg-hover [&:is(:hover,_.open)]:text-ink absolute top-1 w-5 h-5 opacity-0 pointer-events-none p-0 inline-flex items-center justify-center border-none rounded-[50%] bg-transparent text-muted-foreground text-[length:15px] leading-none font-normal [transition:background-color_150ms_cubic-bezier(0.215,0.61,0.355,1),color_150ms_cubic-bezier(0.215,0.61,0.355,1),opacity_150ms_cubic-bezier(0.215,0.61,0.355,1)] right-6.5 after:content-[''] after:absolute after:top-1/2 after:left-1/2 after:w-6 after:h-6 after:[translate:-50%_-50%] ${open ? " open [&.app-tab-tools]:opacity-100 [&.app-tab-tools]:pointer-events-auto [&.store-search]:w-37.5 [&.store-search]:py-0 [&.store-search]:pr-2 [&.store-search]:pl-1 [&.open]:[&.store-search]:opacity-100" : ""}`}
      aria-label={`${name}'s tools`}
      panelClassName="tab-tools [&.popover]:[position-area:bottom_span-right] [&.popover]:mt-2 [&.popover]:mx-0 [&.popover]:mb-0 [&.popover]:w-90 [&.popover]:max-w-[calc(100vw_-_32px)] [&.popover]:p-1 [&.popover_p]:m-0 [&.popover_p]:py-1.5 [&.popover_p]:px-2 [&&.tab-tools]:[&.popover_ul]:m-0 [&&.tab-tools]:[&.popover_ul]:p-0 [&.popover_ul]:list-none [&.popover_li]:flex [&.popover_li]:flex-col [&.popover_li]:gap-0.5 [&&.tab-tools.tab-tools]:[&.popover_li]:py-1.5 [&&.tab-tools.tab-tools]:[&.popover_li]:px-2 [&.popover_li]:rounded-[calc(var(--radius-lg)_-_4px)] [&.popover_li_code]:text-ink [&.popover_li_span]:overflow-hidden [&.popover_li_span]:text-ellipsis [&.popover_li_span]:whitespace-nowrap [&&.tab-tools]:[&.popover_li_span]:text-muted-foreground"
      onOpenChange={setOpen}
      title=""
      onPointerDown={(e) => e.stopPropagation()}
      content={
        // In the tab's <li>: its name's tooltip and its press (drag, open) stay out of the list.
        <div title="" onPointerDown={(e) => e.stopPropagation()}>
          <p className="tab-tools-head [.popover.tab-tools_&]:m-0 [.popover.tab-tools_&]:pt-1.5 [.popover.tab-tools_&]:px-2 [.popover.tab-tools_&]:pb-1 [.popover.tab-tools_&]:text-muted-foreground [.popover.tab-tools_&]:text-caption [.popover.tab-tools_&]:leading-caption">Tools for agents</p>
          {!tools ? (
            // The list's own lines, on their way.
            <SkeletonWait label="Reading the tools" className="tab-tools-wait [&_.reveal-skeleton]:flex [&_.reveal-skeleton]:flex-col [&_.reveal-skeleton]:gap-2">
              <Skeleton width={96} />
              <Skeleton width={148} />
              <Skeleton width={72} />
            </SkeletonWait>
          ) : "error" in tools ? (
            <p className={`${errorLine} [.popover.tab-tools_&]:m-1 [.popover.tab-tools_&]:rounded-sm [.popover.tab-tools_&]:text-danger [.popover.tab-tools_&]:bg-danger-soft`} role="alert">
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
