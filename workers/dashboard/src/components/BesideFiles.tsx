import { useEffect, useState } from "react";
import { firstPartyDids } from "../../app-moves";
import { filesBeside, type BesideFile } from "../lib/agent-sessions";
import { ownCloudTree, WHOLE } from "../lib/cloud";
import { loadFileTree } from "../lib/files";
import { liveWorkerHosts, type HostFile } from "../lib/live-workers/hosts";
import { parseLiveWorkerId, type Role } from "../lib/live-workers/model";
import { filesOnHost } from "../lib/live-workers/saved-hosts";
import { fileName } from "../lib/shown-name";
import { agentsHint } from "./looks";

/** A file another one lists (a workspace's board), as its own host names it to the person. Only what they tick is opened. */
export interface Beside {
  file: HostFile;
  /** Whose it is, when that isn't the person. */
  owner?: string;
  /** What the list calls it, when that isn't its name: a list may be written by others. */
  listedAs?: string;
  /** At most this, whatever the person's own role is or becomes. */
  role: Exclude<Role, "owner">;
  /** Ticked in advance: theirs by its own name, or opened with that file before. */
  known: boolean;
}
export interface BesideRead {
  files: Beside[];
  /** On another server than the session: only counted. */
  elsewhere: number;
  /** Not theirs, not shared with them, or another app's: only counted, as what the list calls it proves nothing. */
  barred: number;
}

/** What the person opened with a file before, by its id, in this browser: ticked in advance the next time. */
const KEY = "alto-opened-with";
const before = (id: string): string[] => {
  try {
    const kept = (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>)[id];
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
};
export function rememberBeside(id: string, ids: string[]): void {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    localStorage.setItem(KEY, JSON.stringify({ ...all, [id]: [...new Set([...before(id), ...ids])] }));
  } catch {
    // Ticked by hand again.
  }
}

/** What the session's host says of each file `root` lists: the person's own list there, never the listing one's word. */
function read(listed: BesideFile[], root: { app: string; lw: string }, own: HostFile[]): BesideRead {
  const app = firstPartyDids(root.app);
  const here = parseLiveWorkerId(root.lw)?.host;
  const kept = new Set(before(root.lw));
  const r: BesideRead = { files: [], elsewhere: 0, barred: 0 };
  for (const l of listed) {
    const file = own.find((f) => f.id === l.id && app.includes(f.app.did));
    if (!file) {
      if (parseLiveWorkerId(l.id)?.host === here) r.barred++;
      else r.elsewhere++;
      continue;
    }
    const names = [file.title, fileName(file.title), file.name].map((n) => n?.toLowerCase());
    const listedAs = l.names.length === 0 || l.names.some((n) => names.includes(n.toLowerCase())) ? undefined : l.names[0];
    const owner = file.role === "owner" ? undefined : (/^\/([^/]+)\//.exec(file.path ?? "")?.[1] ?? "someone else");
    r.files.push({ file, ...(owner && { owner }), ...(listedAs && { listedAs }), role: file.role === "viewer" ? "viewer" : "editor", known: kept.has(l.id) || (!owner && !listedAs) });
  }
  return r;
}

/**
 * The files `root` lists beside itself, read again a minute apart while `again`; undefined while they are read,
 * "unread" when it didn't say. `own`: the person's files there, when they are read already.
 */
export function useBeside(where: string | undefined, root: { app: string; lw: string } | undefined, own?: HostFile[], again = false): BesideRead | "unread" | undefined {
  const [got, setGot] = useState<{ of: string; r: BesideRead | "unread" }>();
  const app = root?.app;
  const lw = root?.lw;
  useEffect(() => {
    if (!app || !lw) return;
    let dead = false;
    const load = async () => {
      const listed = await filesBeside(where, { app, lw });
      const files = !listed.length ? [] : (own ?? (where ? await namedFilesOn(where) : (await ownCloudTree(WHOLE)).files));
      if (!dead) setGot({ of: lw, r: read(listed, { app, lw }, files) });
    };
    const go = () => void load().catch(() => !dead && setGot((was) => (was?.of === lw ? was : { of: lw, r: "unread" })));
    go();
    const t = again ? setInterval(() => document.visibilityState === "visible" && go(), 60_000) : undefined;
    return () => ((dead = true), clearInterval(t));
  }, [where, app, lw, own, again]);
  return got && got.of === lw ? got.r : undefined;
}

/** A host's files by the names Alto shows them by here: the host itself keeps none. Nothing of the cloud's is asked for (no keys). */
export async function namedFilesOn(host: string): Promise<HostFile[]> {
  const [files, here] = await Promise.all([filesOnHost(host), loadFileTree(liveWorkerHosts().filter((h) => h.id === host), []).catch(() => undefined)]);
  return files.map((f) => {
    const known = here?.files.find((x) => x.liveWorker === f.id);
    return known ? { ...f, title: known.title, app: { ...f.app, name: known.app.name } } : f;
  });
}

const nameOf = (f: HostFile) => fileName(f.title) ?? f.title ?? f.name;

/** The ticks: each file by its own name, whose it is, where it lies and what the agent may do there. */
export function BesideTicks({ read, files, where, ticked, onTick }: { read: BesideRead; files: Beside[]; where?: string; ticked: ReadonlySet<string>; onTick: (id: string, on: boolean) => void }) {
  const place = where ?? "Alto's cloud";
  return (
    <>
      <ul className="m-0 p-0 list-none">
        {files.map(({ file, owner, listedAs, role }) => (
          <li key={file.id}>
            <label className="flex items-start gap-2 py-1.5 px-0 cursor-pointer">
              <input type="checkbox" className="flex-none! mt-1 mx-0 mb-0 accent-foreground" checked={ticked.has(file.id)} onChange={(e) => onTick(file.id, e.target.checked)} />
              <span className="min-w-0">
                <span className="font-medium">{nameOf(file)}</span>
                <span className="block text-muted-foreground text-ui [overflow-wrap:anywhere]">
                  {owner ? `${owner === "someone else" ? "Someone else's" : `@${owner}'s`}, shared with you` : "Yours"} · {file.path && !where ? safe(file.path) : place} · {role === "viewer" ? "can view" : "can edit"}
                  {listedAs && <span className="block text-foreground">Listed here as “{listedAs}”.</span>}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {read.elsewhere > 0 && <p className={agentsHint}>{read.elsewhere === 1 ? "1 more is" : `${read.elsewhere} more are`} on another server than this session, so {read.elsewhere === 1 ? "it" : "they"} can't be opened here.</p>}
      {read.barred > 0 && <p className={agentsHint}>{read.barred === 1 ? "1 more can't be opened: it isn't" : `${read.barred} more can't be opened: they aren't`} yours or shared with you.</p>}
    </>
  );
}
const safe = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
