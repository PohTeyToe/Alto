// Start page for Artifacts: gallery, folder sidebar, live file listing, rename, move, and delete.
import { Delete02Icon, Edit02Icon, File02Icon, Folder01Icon, FolderTransferIcon, GridViewIcon, Layers01Icon, LeftToRightListBulletIcon, MoreHorizontalIcon, Search01Icon } from "@hugeicons/core-free-icons";
import { alto, CloudError, type AppFile, type LiveWorker } from "@alto-os/sdk";
import { ago } from "alto-ui/ago";
import { AppName } from "alto-ui/app-name";
import { errorText } from "alto-ui/error-text";
import { findByName } from "alto-ui/find";
import { inTime } from "alto-ui/in-time";
import { radioKeys } from "alto-ui/keys";
import { Dialog, Icon, IconButton, Item, Menu, Segments, Sidebar, SidebarItem, SidebarSection, Sub, Toasts, type Toast } from "alto-ui/kit";
import { Panels, usePanels } from "alto-ui/kit/panels";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Artifact } from "../backend/src/host";
import { cleanTitle, KINDS, titleProblem, type Kind } from "../shared/kinds";
import { check, CreateMenu, fromFile, KIND, kindOf, NewArtifact, type Draft } from "./create";

type Tab = Kind | "all";
const TABS: Tab[] = ["all", ...KINDS];
type View = "grid" | "list";
const VIEWS = [
  { value: "grid" as const, label: "Grid", icon: GridViewIcon },
  { value: "list" as const, label: "List", icon: LeftToRightListBulletIcon },
];

/** How many of the newest artifacts the sidebar lists. */
const RECENT = 30;

/** One of the person's artifacts on the start page: its file, the LiveWorker it is read through, and what it holds (null: nothing yet). */
export type Listed = { file: AppFile; worker?: LiveWorker; about?: Artifact | null };
const key = (a: Listed) => a.file.address;
/** When it last changed, for the order: as Alto has it, else as the artifact does. */
const changedAt = (a: Listed) => a.file.updatedAt ?? a.about?.at ?? 0;

/** What the start page shows, as the person left it. `folder`: only what is in that folder of theirs. */
type Looking = { tab: Tab; view: View; query: string; folder?: string };

/** The artifacts, or one folder's: a name, a search and Create, the kinds, then each as a picture of itself or as a row. */
function Gallery({ artifacts, looking, look, onOpen, create, menu, picture }: { artifacts: Listed[]; looking: Looking; look: (next: Partial<Looking>) => void; onOpen: (artifact: Listed) => void; create: ReactNode; menu: (artifact: Listed) => ReactNode; picture: (artifact: Listed) => ReactNode }) {
  const { tab, view, query, folder } = looking;
  const inFolder = folder === undefined ? artifacts : artifacts.filter((a) => a.file.folder === folder);
  const shown = findByName(tab === "all" ? inFolder : inFolder.filter((a) => a.about?.kind === tab), query, (a) => a.file.name);
  const at = TABS.indexOf(tab);
  return (
    <main className="library">
      <div className="library-column">
        <header className="library-head">
          <div className="library-title">
            <h1>{folder === undefined ? <AppName /> : folder.split("/").at(-1)}</h1>
            <p>{folder === undefined ? "Everything your chats have made, in one place." : "A folder of yours."}</p>
          </div>
          <div className="library-tools">
            <label className="field library-search">
              <Icon name={Search01Icon} />
              <input role="searchbox" aria-label="Search artifacts" placeholder="Search artifacts" autoComplete="off" spellCheck={false} enterKeyHint="search" value={query} onChange={(e) => look({ query: e.target.value })} />
            </label>
            {create}
          </div>
        </header>
        <div className="library-bar">
          <div className="kinds" role="radiogroup" aria-label="Kind" onKeyDown={(e) => radioKeys(e, (i) => look({ tab: TABS[i]! }))}>
            {TABS.map((one, i) => (
              <button key={one} type="button" role="radio" tabIndex={i === at ? 0 : -1} aria-checked={one === tab} onClick={() => look({ tab: one })}>
                {one === "all" ? "All" : KIND[one].many}
              </button>
            ))}
          </div>
          <Segments label="View" value={view} options={VIEWS} onChange={(next) => look({ view: next })} />
        </div>
        {!shown.length ? (
          <div className="library-none">
            <p>
              {query.trim()
                ? `Nothing here is named “${query.trim()}”.`
                : tab !== "all"
                  ? `No ${KIND[tab].many.toLowerCase()} ${folder === undefined ? "yet" : "in this folder"}.`
                  : folder !== undefined
                    ? "Nothing in this folder."
                    : "Nothing here yet. Make one with Create, or open a new artifact and bring your agent in from Alto's top bar: what it makes shows up here."}
            </p>
          </div>
        ) : view === "grid" ? (
          <ul className="arts">
            {shown.map((a) => (
              <li key={key(a)} className="art">
                {picture(a)}
                <button type="button" className="art-name" onClick={() => onOpen(a)}>
                  {a.file.name}
                </button>
                <div className="art-more">{menu(a)}</div>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="art-rows">
            {shown.map((a) => (
              <li key={key(a)} className="art-row">
                <span className="art-kind">
                  <Icon name={a.about ? kindOf(a.about).icon : File02Icon} />
                </span>
                <span className="art-words">
                  <button type="button" className="art-name" onClick={() => onOpen(a)}>
                    {a.file.name}
                  </button>
                  <small>{[a.about ? kindOf(a.about).one : "Empty", changedAt(a) ? ago(changedAt(a)) : ""].filter(Boolean).join(" · ")}</small>
                </span>
                <div className="art-more">{menu(a)}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}

/** The sidebar: all of them, the folders they are in, then the newest. On a phone it is a sheet, which a row picked there closes. */
function Places({ artifacts, folders, folder, onFolder, onOpen, menu }: { artifacts: Listed[]; folders: string[]; folder?: string; onFolder: (folder?: string) => void; onOpen: (artifact: Listed) => void; menu: (artifact: Listed) => ReactNode }) {
  const { closeSheet } = usePanels();
  const into = (to?: string) => (onFolder(to), closeSheet());
  return (
    <Sidebar
      label="Artifacts"
      nav={
        <SidebarItem icon={Layers01Icon} selected={folder === undefined} onClick={() => into()}>
          All artifacts
        </SidebarItem>
      }
    >
      {folders.length > 0 && (
        <SidebarSection label="Folders">
          {folders.map((f) => (
            <SidebarItem key={f} icon={Folder01Icon} selected={f === folder} onClick={() => into(f)}>
              {f}
            </SidebarItem>
          ))}
        </SidebarSection>
      )}
      {artifacts.length > 0 && (
        <SidebarSection label="Recents">
          {artifacts.slice(0, RECENT).map((a) => (
            <SidebarItem key={key(a)} onClick={() => (onOpen(a), closeSheet())} end={menu(a)}>
              {a.file.name}
            </SidebarItem>
          ))}
        </SidebarSection>
      )}
    </Sidebar>
  );
}

/** The person's artifacts: their files of this app, each asked what it holds. Read again when the page comes back in front, one read at a time. */
function useArtifacts(say: (e: unknown) => void): { artifacts?: Listed[]; failed?: string; reload: () => Promise<void> } {
  const [listed, setListed] = useState<{ artifacts?: Listed[]; failed?: string }>({});
  /** Each file's LiveWorker, by its id, kept from read to read: a new one would have every picture ask for its HTML again (useHtml). */
  const workers = useRef(new Map<string, LiveWorker>());
  /** The list as last read: one that can't be asked this time is as it was there. */
  const last = useRef<Listed[]>([]);
  const read = useCallback(async () => {
    try {
      const files = await alto.files.list();
      const artifacts = await Promise.all(
        files.map(async (file): Promise<Listed> => {
          const actor = file.actor;
          if (!actor) return { file };
          // Each has only so long (alto-ui/in-time): the list waits for all of them, and is read once at a time.
          try {
            return await inTime(
              (async () => {
                const worker = workers.current.get(actor) ?? (await alto.liveWorkers.open(actor));
                workers.current.set(actor, worker);
                return { file, worker, about: await worker.call<Artifact | null>("about") };
              })(),
            );
          } catch {
            // One that can't be asked, or doesn't answer, is still listed: as the list last had it, else by its name.
            return { ...last.current.find((a) => a.file.actor === actor), file };
          }
        }),
      );
      last.current = artifacts.sort((a, b) => changedAt(b) - changedAt(a) || a.file.name.localeCompare(b.file.name));
      setListed({ artifacts: last.current });
    } catch (e) {
      setListed((now) => (now.artifacts ? (say(e), now) : { failed: errorText(e) }));
    }
  }, [say]);
  /** The read on its way, and whether something asked for one since: then one more follows, as it may have missed what changed. */
  const reading = useRef<{ done: Promise<void>; again: boolean }>(undefined);
  const reload = useCallback((): Promise<void> => {
    if (reading.current) {
      reading.current.again = true;
      return reading.current.done;
    }
    const now = { done: Promise.resolve(), again: true };
    now.done = (async () => {
      while (now.again) {
        now.again = false;
        await read();
      }
      reading.current = undefined;
    })();
    reading.current = now;
    return now.done;
  }, [read]);
  useEffect(() => {
    void reload();
    // Coming back tells of it twice, by both events: the read the first one started is new enough.
    const again = () => document.visibilityState === "visible" && !reading.current && void reload();
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => (window.removeEventListener("focus", again), document.removeEventListener("visibilitychange", again));
  }, [reload]);
  return { ...listed, reload };
}

export function Start({ picture }: { picture: (artifact: Listed) => ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const say = useCallback((e: unknown) => setToasts([{ id: Date.now(), text: errorText(e), problem: true }]), []);
  const { artifacts, failed, reload } = useArtifacts(say);
  const [looking, setLooking] = useState<Looking>({ tab: "all", view: "grid", query: "" });
  const [making, setMaking] = useState<Kind>();
  const [naming, setNaming] = useState<{ open: boolean; artifact?: Listed; name: string }>({ open: false, name: "" });
  const sending = useRef(false);

  /** One at a time: a second press while Alto answers would send it twice. Then the list is read again. Whether it was done. */
  async function once(work: () => Promise<unknown>): Promise<boolean> {
    if (sending.current) return false;
    sending.current = true;
    try {
      await work();
      return true;
    } catch (e) {
      // Their own no to Alto's question is no problem.
      if (!(e instanceof CloudError && e.code === "cancelled")) say(e);
      return false;
    } finally {
      sending.current = false;
      void reload();
    }
  }
  const open = (artifact: Listed) => void alto.files.open(artifact.file.address).catch(say);
  /** The file made for an artifact it wasn't confirmed to hold. */
  const begun = useRef<{ same: string; id: string }>(undefined);
  /** A new file that holds `draft`, opened in its own tab. */
  const make = (draft: Draft) =>
    once(async () => {
      check(draft);
      // The same one tried again goes in the file made for it before.
      const same = JSON.stringify(draft);
      const id = begun.current?.same === same ? begun.current.id : (await alto.liveWorkers.create("Artifacts")).id;
      begun.current = { same, id };
      await (await alto.liveWorkers.open(id)).call("fill", draft.title, draft.kind, draft.html);
      begun.current = undefined;
      setMaking(undefined);
      const made = (await alto.files.list()).find((f) => f.actor === id);
      if (!made) throw new Error(`${draft.title} was made, but didn't open. Find it in your files.`);
      await alto.files.open(made.address);
    });
  const rename = (e: FormEvent) => {
    e.preventDefault();
    const { artifact, name } = naming;
    if (!artifact || !name.trim()) return;
    void once(async () => {
      const problem = titleProblem(name);
      if (problem) throw new Error(problem.message);
      // The file and its artifact have one name.
      const named = await alto.files.rename(artifact.file.address, cleanTitle(name), { from: artifact.file.name });
      if (artifact.about) await artifact.worker?.call("rename", named);
      setNaming((now) => ({ ...now, open: false }));
    });
  };

  if (!artifacts)
    return (
      <div className="alone" role={failed && "alert"}>
        <p>{failed}</p>
      </div>
    );

  const folders = [...new Set(artifacts.map((a) => a.file.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  // A folder with nothing left in it gives its place back to all of them.
  const folder = looking.folder !== undefined && folders.includes(looking.folder) ? looking.folder : undefined;
  const menu = (artifact: Listed) => (
    <Menu label={artifact.file.name} align="end" trigger={<IconButton icon={MoreHorizontalIcon} label="More" />}>
      <Item icon={Edit02Icon} onSelect={() => setNaming({ open: true, artifact, name: artifact.file.name })}>
        Rename
      </Item>
      {folders.length > 0 && (
        <Sub icon={FolderTransferIcon} label="Move to">
          <Item icon={Layers01Icon} checked={!artifact.file.folder} onSelect={() => void once(() => alto.files.move(artifact.file.address, "", { from: artifact.file.name }))}>
            No folder
          </Item>
          {folders.map((f) => (
            <Item key={f} icon={Folder01Icon} checked={artifact.file.folder === f} onSelect={() => void once(() => alto.files.move(artifact.file.address, f, { from: artifact.file.name }))}>
              {f}
            </Item>
          ))}
        </Sub>
      )}
      {/* Alto asks before it deletes, in its own words for what Delete does to this file. */}
      <Item icon={Delete02Icon} onSelect={() => void once(() => alto.files.delete(artifact.file.address, { from: artifact.file.name }))}>
        Delete
      </Item>
    </Menu>
  );

  return (
    <>
      <Panels
        headers={{
          left: (
            <span>
              <AppName />
            </span>
          ),
        }}
        sizes={{ left: ["15rem", "10rem", "24rem"] }}
        left={<Places artifacts={artifacts} folders={folders} folder={folder} onFolder={(to) => setLooking((now) => ({ ...now, folder: to }))} onOpen={open} menu={menu} />}
      >
        <Gallery
          artifacts={artifacts}
          looking={{ ...looking, folder }}
          look={(next) => setLooking((now) => ({ ...now, ...next }))}
          onOpen={open}
          menu={menu}
          picture={picture}
          create={<CreateMenu onKind={setMaking} onFile={(file) => void fromFile(file).then(make, say)} />}
        />
      </Panels>
      <NewArtifact kind={making} onClose={() => setMaking(undefined)} onMake={make} />
      <Dialog
        open={naming.open}
        onOpenChange={(next) => setNaming((now) => ({ ...now, open: next }))}
        title={`Rename ${naming.artifact?.file.name ?? "this artifact"}`}
        foot={
          <>
            <button type="button" className="outline-btn" onClick={() => setNaming((now) => ({ ...now, open: false }))}>
              Cancel
            </button>
            <button type="submit" form="name-artifact" className="solid-btn" disabled={!naming.name.trim()}>
              Rename
            </button>
          </>
        }
      >
        <form id="name-artifact" onSubmit={rename}>
          <label className="panel-named">
            <span>Name</span>
            <span className="field">
              <input autoComplete="off" value={naming.name} onChange={(e) => setNaming((now) => ({ ...now, name: e.target.value }))} />
            </span>
          </label>
        </form>
      </Dialog>
      <Toasts toasts={toasts} onClose={(id) => setToasts((all) => all.filter((t) => t.id !== id))} />
    </>
  );
}
