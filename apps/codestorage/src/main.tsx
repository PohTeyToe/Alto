// Forge on Alto: each file is one git repository. On the server (a
// file in the Alto cloud), the file's LiveWorker holds it and is its git
// server (backend/); this page reads and writes it there (server.ts). A file
// from before, on this device, keeps its repository here (git.ts over
// IndexedDB) until it is opened signed in, when it moves to the server in place.
//
// The pages are a code host's: Code is the repository's home (its files, each
// with the commit that last changed it, the README under them, and About on
// the side), its folders and files; Commits lists history by day and shows a
// commit's diff; Branches makes, switches and deletes branches; Insights
// shows commits over time, the people and the languages; Clone gives the git
// address and tokens; Repositories lists your repositories and the ones you opened lately (alto.files.list(),
// recent()).
// Edits, new files, uploads and deletes collect as changes until Commit
// writes them as one commit.
// Drawn with alto-ui, as nomOS and the Board are. A page is made from what it
// reads, then shown whole (render()); its slower parts (the last commit on each
// file, counts) fill in as they come.
import "../shared/buffer";
import "./styles.css";
import { alto, CloudError, type LiveWorker } from "@alto-os/sdk";
import { Button, cn, ConfirmButton, confirm, Input, Popover, PopoverContent, PopoverTrigger } from "alto-ui";
import { ChevronDown, Code, Copy, Download, KeyRound, LoaderCircle, RotateCcw, Terminal } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { onPageAway } from "alto-ui/on-page-away";
import { type RepoFs } from "../shared/fs";
import { Repo, type Author, type Entry } from "../shared/git";
import { ownKept, type Own } from "alto-ui/own-kept";
import { bringIn, MoveFailed } from "./move";
import { ServerRepo, type GitToken } from "./server";
import { channel, deleteRepo, getMeta, hasRepo, loadFiles, openFs, putMeta } from "./store";
import { together } from "./there";
import { blobId, claim, DOUBT, isNothing, movedOut, nothing, notTheirs, pageLock, part, since, unclaimed, write, type Kept, type Staged } from "./staged";
import { same } from "../shared/versions";
import { ago } from "alto-ui/ago";
import { Boundary } from "alto-ui/boundary";
import { showMarks } from "alto-ui/hidden-marks";
import { plural } from "./ui";
import { CommitBar } from "./commit-bar";
import { baseName, committed, head, isCommitted, moveTo, oidAt, parentDir, treeAt } from "./committed";
import { Header, Notice, Someones } from "./header";
import { downloadBundle, UploadAsk } from "./import-export";
import { openPath, openView, setScroller } from "./navigation";
import { Broken, render } from "./render";
import { nameFile, NEW_NAME, rename, typedName } from "./repo-name";
import { copy, fail, say } from "./say";
import {
  branch,
  canWrite,
  editing,
  isFile,
  meta,
  path,
  redraw,
  setCanWrite,
  setCreating,
  setEditing,
  setEditingAuthor,
  setIsFile,
  setMeta,
  setOpenFailed,
  setPage,
  setPath,
  setShownBranch,
  setSomeones,
  setStarted,
  shown,
  started,
  subscribe,
  view,
} from "./state";
import { Box, BOX, BOX_BODY, IconButton, ITEM, LIST, META, NARROW, NOTE, PAGE_TITLE, POP_ITEM, POP_LABEL, POP_RULE } from "./ui";

const AUTHOR_KEY = "codestorage:author";

export const enc = (s: string) => new TextEncoder().encode(s);

export let id = "dev";
export let repo: Repo<RepoFs> | ServerRepo;
/** A repository on this device (git over IndexedDB). */
let local: Repo<RepoFs> | undefined;
/** A repository on the server: its LiveWorker holds it. */
export let server: ServerRepo | undefined;
let worker: LiveWorker | undefined;
/** Open to git from the web (alto.requestOpenWeb()), and its address once it has one. */
export let openWeb: { url?: string; since: number } | null = null;
/** On a host other than the Alto cloud, which has no addresses yet. */
let otherHost = false;
/** A token just made: shown once. */
let freshToken: string | undefined;
export let changes: Staged = new Map();
/** What each changed path was (its blob id, or null: none) on the head it was first changed on: put() notes it. */
let bases = new Map<string, string | null>();
export let message = "";
export const setMessage = (next: typeof message) => void (message = next);
/** Which ones that question, and their answer, is about. */
let asked: string[] = [];
let draftTimer: ReturnType<typeof setTimeout> | undefined;

// --- Changes

/** Whose changes the page has (own.who). None: it isn't known, or nobody is signed in. A repository on this device has the device's. */
let whose: string | undefined;
const THIS_PAGE = crypto.randomUUID();
void navigator.locks?.request(pageLock(THIS_PAGE), () => new Promise(() => {}));
/** Where they are kept (staged.ts). */
const slot = () => (local ? id : `${id}\n${whose ?? DOUBT + THIS_PAGE}`);
/** They are as they were kept here last, by this window or another: what differs is still to be kept. */
let kept: { at: Kept } = { at: nothing() };
/** Counts whose they are: what a save for the one before answers isn't for this page any more. */
let era = 0;
let saves: Promise<unknown> = Promise.resolve();

/** Keeps them after what goes on now; `ms` later for a message being typed, as each save writes all of them. */
export function draftSoon(ms = 0) {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => void saveStaged().then((others) => (others ? render() : undefined)).catch(fail), ms);
}
// Back from the browser's back/forward cache: what was put down as it went is taken in before it is changed again.
addEventListener("pageshow", (e: PageTransitionEvent) => e.persisted && started && void saveStaged().catch(fail));
// Nothing staged waits for a page that goes.
const saveNow = () => void (started && !isNothing(since(kept.at, { changes, bases, message })) && saveStaged().catch(() => {}));
onPageAway(saveNow, () => started && part(slot(), THIS_PAGE, since(kept.at, { changes, bases, message })));

/** The commit message's box while an input method composes in it. One that was drawn anew since isn't on the page. */
let composingIn: HTMLInputElement | undefined;
export const setComposingIn = (next: typeof composingIn) => void (composingIn = next);
/** The box has one line. */
export const oneLine = (text: string) => text.replaceAll("\n", " ");
/**
 * Another window's or device's words come into the commit message, at once also in its box: a letter typed next is typed with
 * them there, and the box keeps the focus, which one drawn anew wouldn't. False where no box is on the page.
 */
function takeMessage(next: string): boolean {
  const mine = message;
  message = next;
  const box = document.querySelector<HTMLInputElement>("[data-commit-message]");
  if (!box) return false;
  const { selectionStart, selectionEnd } = box;
  box.value = oneLine(next);
  if (box !== document.activeElement) return true;
  // Where the person's own line is now.
  const by = Math.max(0, `\n${next}\n`.lastIndexOf(`\n${mine}\n`));
  box.setSelectionRange((selectionStart ?? mine.length) + by, (selectionEnd ?? mine.length) + by);
  return true;
}

/** Keeps what the page changed, and takes what another window did meanwhile: whether there was any. `committed`: as staged.ts has it. */
function saveStaged(committed?: ReadonlyMap<string, string | null>): Promise<boolean> {
  clearTimeout(draftTimer);
  const at = slot();
  const of = era;
  const now = () => ({ changes: new Map(changes), bases: new Map(bases), message });
  let was = now();
  // Theirs whose changes these are, also once the page is somebody else's.
  const mine = kept;
  const run = saves.then(async () => {
    // Against what the save before this one left: what was taken back while that was on its way goes, too.
    if (of === era) was = now();
    const change = { ...since(mine.at, was), committed };
    const there = await write(id, at, change);
    if (!isNothing(change)) {
      channel.postMessage({ type: "draft", id, at });
      // A message a moment after its last word, a file at once.
      if (of === era) togetherSoon(change.put.length || change.drop.length || committed ? 0 : 1000);
    }
    // What the page has seen by now: with the turn over, only what it wrote itself.
    mine.at = of === era ? there : was;
    if (of !== era) return false;
    const next = new Map(changes);
    let others = false;
    for (const p of new Set([...was.changes.keys(), ...there.changes.keys()])) {
      // Changed again since: the next save's, over what the page had. Another's text there it hasn't seen.
      if (changes.has(p) !== was.changes.has(p) || changes.get(p) !== was.changes.get(p)) {
        if (was.changes.has(p)) there.changes.set(p, was.changes.get(p)!);
        else there.changes.delete(p);
        continue;
      }
      if (!there.changes.has(p)) others = next.delete(p) || others;
      else if (next.has(p) && same(next.get(p), there.changes.get(p)) && (!there.bases.has(p) || there.bases.get(p) === bases.get(p))) there.changes.set(p, next.get(p)!);
      else {
        next.set(p, there.changes.get(p)!);
        if (there.bases.has(p)) bases.set(p, there.bases.get(p)!);
        others = true;
      }
    }
    if (others) changes = next;
    // While an input method composes, too: the next save brings the other's words.
    if (message !== was.message || composingIn?.isConnected) there.message = was.message;
    else if (message !== there.message && !takeMessage(there.message)) others = true;
    // One kept before bases were: its changes count as made on the head shown now. Where that can't be read it stays without
    // one, which a commit asks about (movedUnder): thrown here, the repository wouldn't open.
    for (const p of [...changes.keys()]) {
      if (bases.has(p)) continue;
      const was = await oidAt(p).catch(() => undefined);
      if (was !== undefined && !bases.has(p)) bases.set(p, was);
    }
    return others;
  });
  saves = run.catch(() => {});
  return run;
}

/** Where the person's changes are besides this browser: on the server too, or why not. */
export let there: "saved" | "saving" | "slow" | "offline" | "full" = "saved";
let thereTimer: ReturnType<typeof setTimeout> | undefined;
let thereRun: Promise<void> | undefined;
const sayThere = (next: typeof there) => {
  if (there !== next) ((there = next), redraw());
};
/** Brings this device's and the server's together (there.ts), `ms` from now. A repository of this device has no other place. */
function togetherSoon(ms = 0) {
  if (!server || !whose || whose === "nobody") return;
  clearTimeout(thereTimer);
  thereTimer = setTimeout(() => void bringTogether(), ms);
}
async function bringTogether() {
  // One at a time: what changed meanwhile goes with the next.
  if (thereRun) return void thereRun.finally(() => togetherSoon());
  const of = era;
  const at = slot();
  if (!server || !whose) return;
  if (there === "saved") there = "saving";
  const slow = setTimeout(() => of === era && there === "saving" && sayThere("slow"), 2000);
  // Whose it is and where it is kept go together, whoever is there once it is its turn.
  const as = whose.slice(whose.indexOf(" ") + 1);
  const run = async () => (of === era ? together(server!, id, at, as, canWrite) : undefined);
  thereRun = (async () => {
    try {
      // Two windows of theirs would each send the same.
      await (navigator.locks ? navigator.locks.request(`codestorage:there:${at}`, run) : run());
      channel.postMessage({ type: "draft", id, at });
      if (of !== era) return;
      sayThere("saved");
      if (await saveStaged()) await render();
    } catch (e) {
      if (of !== era) return;
      const code = e instanceof CloudError ? e.code : "";
      if (code === "draft-full" || code === "draft-file") return sayThere("full");
      // Somebody else is signed in: Alto starts the page again.
      if (code === "another-person") return;
      if (code === "forbidden" && canWrite) {
        // Made a viewer while this was open.
        setCanWrite((await server!.refs(true).catch(() => undefined))?.role !== "viewer");
        if (!canWrite) return (togetherSoon(1000), await render());
      }
      sayThere("offline");
      togetherSoon(code === "access-changed" ? 1000 : 30_000);
    } finally {
      clearTimeout(slow);
    }
  })();
  await thereRun.finally(() => (thereRun = undefined));
}
addEventListener("online", () => started && togetherSoon());

/** It moved here from this device as they opened it, so its changes are theirs. */
let adopted = false;
const setAdopted = (next: typeof adopted) => void (adopted = next);
/** The page has the changes of who it is now: what it has from before that was known goes along, never to somebody else. */
async function followStaged() {
  const now = own.who();
  // Nobody's are the page's alone: whoever isn't signed in next may be somebody else.
  if (local || now === undefined || now === "nobody" || now === whose) return;
  const before = slot();
  const theirs = whose === undefined;
  if (!theirs) await saveStaged().catch(() => {});
  if (own.who() !== now) return;
  era++;
  whose = now;
  kept = { at: nothing() };
  const along = { changes: new Map(changes), bases, message };
  if (!theirs) ((changes = new Map()), (bases = new Map()), (message = ""));
  const of = era;
  if (adopted) await claim(id, now);
  await saveStaged();
  // Kept under their name by now. What else is there stays, and is asked about.
  if (theirs) await movedOut(id, before, along);
  if (of !== era) return;
  togetherSoon();
  await askWhose(now);
}
async function askWhose(who: string) {
  const ids = canWrite ? await unclaimed(id, who) : [];
  if (who !== whose) return;
  asked = ids;
  setSomeones(ids.length ? "ask" : undefined);
}
/** They said whether those are theirs. */
export async function answerWhose(mine: boolean | "undo") {
  const who = whose;
  // As they are at the press.
  const ids = asked;
  if (!who) return;
  if (mine === true) {
    await saveStaged();
    await claim(id, who, ids);
    channel.postMessage({ type: "draft", id, at: slot() });
    await saveStaged();
    await askWhose(who);
  } else {
    await notTheirs(id, who, ids, mine === false);
    if (who === whose) setSomeones(mine === false ? "no" : "ask");
  }
  await render();
}

/** Changes `p` to `data`; `was`, what the head shown has there (oidAt), is its base if this is its first change. */
export function put(p: string, data: Uint8Array | null, was: string | null) {
  if (!changes.has(p)) bases.set(p, was);
  changes.set(p, data);
}

/** Changed paths that `tip` has other than as they were when first changed: each one's id there now (or null). */
async function movedUnder(tip: string | undefined): Promise<Map<string, string | null>> {
  const trees = new Map<string, Promise<Map<string, Entry>>>();
  const tree = (dir: string) => {
    if (!trees.has(dir)) trees.set(dir, tip === head ? committed(dir) : treeAt(tip, dir));
    return trees.get(dir)!;
  };
  const now = await Promise.all([...changes.keys()].map(async (p) => [p, (await tree(parentDir(p))).get(baseName(p))?.oid ?? null] as const));
  return new Map(now.filter(([p, oid]) => oid !== bases.get(p)));
}

export const named = (paths: string[]) => showMarks(paths.length > 3 ? `${paths.slice(0, 3).join(", ")} and ${paths.length - 3} more` : paths.join(", "));

/** Counts edits kept, undone or dropped: one finishing after a later one (a slow ⌘S, then another) stages nothing. */
let edits = 0;
export const countEdit = () => ++edits;

export async function stage(p: string, data: Uint8Array | null) {
  const committedFile = await isCommitted(p);
  if (data === null && !committedFile) changes.delete(p);
  else put(p, data, await oidAt(p));
  draftSoon();
}

/**
 * Stages `text`, typed over `from` (the bytes edited), written as `from` was: a text box gives back LF line endings
 * and no byte order mark, so a file whose lines all end in CRLF keeps them, and one with a mark keeps it.
 */
export async function stageText(p: string, text: string, from: Uint8Array): Promise<boolean> {
  const mine = ++edits;
  const was = new TextDecoder().decode(from);
  const crlf = was.includes("\r\n") && !/(^|[^\r])\n/.test(was);
  const bom = from[0] === 0xef && from[1] === 0xbb && from[2] === 0xbf;
  const bytes = enc((bom ? "\uFEFF" : "") + (crlf ? text.replace(/\r?\n/g, "\r\n") : text));
  const base = head && (await isCommitted(p)) ? await repo.read(head, p) : undefined;
  const baseOid = await oidAt(p);
  if (mine !== edits) return false;
  if (base && base.byteLength === bytes.byteLength && base.every((b, i) => b === bytes[i])) changes.delete(p);
  else put(p, bytes, baseOid);
  draftSoon();
  return true;
}

export async function undo(p: string) {
  edits++;
  changes.delete(p);
  draftSoon();
  if (path === p) {
    setEditing(false);
    // An added file is gone with its change: show its folder.
    if (isFile && !(await isCommitted(p).catch(() => false))) return openPath(parentDir(p), false);
  }
  await render();
}

/** What Discard drops: the changes, and what is typed in those files and not done. An edit in any other file stays. */
const dropped = () => ({ files: [...changes.keys()], typed: listOf(own.kept<KeptEdits>(editKey())).filter((k) => k.branch === branch && changes.has(k.path)) });

function discard() {
  edits++;
  const { typed } = dropped();
  changeEdits((all) => all.filter((k) => !typed.some((d) => isOf(d.branch, d.path)(k))));
  changes = new Map();
  message = "";
  setEditing(false);
  draftSoon();
  void render();
}

export function askDiscard() {
  const { files, typed } = dropped();
  const also = typed.length ? `, and what you typed in ${named([...new Set(typed.map((k) => k.path))])} and didn't finish` : "";
  void confirm({ title: `Discard ${plural(files.length, "change")}?`, text: `Your changes and commit message are dropped${also}. This can't be undone.`, action: "Discard" }).then((yes) => yes && discard());
}

/** Who commits: the person's alone, as the next one would commit in their name. */
export function readAuthor(): Author | undefined {
  const a = own.kept<Author>(AUTHOR_KEY);
  return a?.name && a.email ? a : undefined;
}

export let committing = false;
/** Commits the changes; `typed` is the author asked for in the bar, else the one kept. */
export async function commit(typed?: { name: HTMLInputElement; email: HTMLInputElement }) {
  if (committing) return;
  const author = typed ? { name: typed.name.value.trim(), email: typed.email.value.trim() } : readAuthor();
  if (!author?.name || !author.email) {
    (author?.name ? typed?.email : typed?.name)?.focus();
    return say("Add your name and email: git records them with each commit.");
  }
  if (!message.trim()) {
    document.querySelector<HTMLInputElement>("[data-commit-message]")?.focus();
    return say("Write a commit message.");
  }
  committing = true;
  say(`Committing ${plural(changes.size, "change")}…`, 0);
  try {
    // The changes go on `tip` only (expect): a path a commit since changed under them stops the commit, once. It then
    // counts as changed on `tip`, so committing again puts this version over theirs.
    const tip = await repo.head(branch);
    const moved = await movedUnder(tip);
    if (moved.size) {
      for (const [p, oid] of moved) bases.set(p, oid);
      draftSoon();
      moveTo(tip);
      say(`${named([...moved.keys()])} changed on ${branch} since your edit. Commit again to keep your version.`, 0);
      return void (await render());
    }
    const [staged, said] = [new Map(changes), message];
    const oid = await repo.commit({ branch, message: said, author, changes: staged, expect: tip ?? null });
    own.keep(AUTHOR_KEY, author);
    setEditingAuthor(false);
    // What was staged or written meanwhile, here or in another window, isn't in it.
    changes = new Map([...changes].filter(([p, data]) => !staged.has(p) || !same(staged.get(p), data)));
    if (message === said) message = "";
    setEditing(false);
    // One of them changed again, here or there, was changed on this commit: at the next, nobody else has changed it since.
    const blobs = new Map(await Promise.all([...staged].map(async ([p, data]) => [p, data && (await blobId(data))] as const)));
    for (const [p, blob] of blobs) if (changes.has(p)) bases.set(p, blob);
    await saveStaged(blobs);
    moveTo(oid);
    say(`Committed ${oid.slice(0, 7)} to ${branch}.`);
    await render();
  } catch (e) {
    fail(e);
  } finally {
    committing = false;
    redraw();
  }
}

/** The clone address again: renaming or moving the file changes it. */
export async function readOpenWeb() {
  const info = worker && !otherHost ? await worker.info().catch(() => null) : null;
  if (info) openWeb = info.openWeb ?? null;
  if (openWeb && !openWeb.url) {
    // Open but no address yet (no handle until Home claims one): asking again claims the caller's, with no prompt.
    const again = await alto.requestOpenWeb().catch(() => null);
    if (again?.url) openWeb = { ...openWeb, url: again.url };
  }
}

export const slugOf = (name: string) => name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "repository";
/** The file's address plus .git (the platform's; its name and folders percent-encoded). */
export const cloneUrl = () => openWeb?.url;

/** `git clone <url>`, naming the folder when git would keep a name's %20s in it. */
function cloneCommand(url: string) {
  const last = url.slice(url.lastIndexOf("/") + 1).replace(/\.git$/, "");
  if (!last.includes("%")) return `git clone ${url}`;
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    /* as it is */
  }
  return `git clone ${url} ${slugOf(name)}`;
}

/** Why there is no clone URL, when the repository is on the server. */
function noCloneUrl(): string {
  if (otherHost) return "Git reaches repositories in the Alto cloud by their address. This one is on another host, which has no addresses yet.";
  if (openWeb) return "It gets its address when its owner next opens Alto Home.";
  return "Not open to git from the web yet.";
}

export function CloneMenu() {
  const url = cloneUrl();
  const [open, setOpen] = useState(false);
  const run = (fn: () => void) => () => (setOpen(false), fn());
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" aria-label="Clone">
          <Code />
          <span className="max-sm:hidden">Clone</span>
          <ChevronDown className="opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Clone with git" className="w-80">
        <p className={cn(POP_LABEL, "flex items-center gap-1.5")}>
          <Terminal className="size-4" />
          Clone with git
        </p>
        <div className="grid gap-1.5 px-1.5 pb-1.5">
          {url ? (
            <>
              <div className="flex gap-1">
                <Input readOnly value={url} aria-label="Clone address" spellCheck={false} className="h-control font-mono text-meta" onFocus={(e) => e.target.select()} />
                <IconButton icon={Copy} label="Copy the clone address" onClick={() => void copy(url, "clone address")} />
              </div>
              <p className={NOTE}>Git asks for a password: use a git access token.</p>
            </>
          ) : (
            <p className={NOTE}>{server ? noCloneUrl() : "This repository is only on this device."}</p>
          )}
        </div>
        {!otherHost && (
          <button type="button" className={POP_ITEM} onClick={run(() => openView("clone"))}>
            {server ? "Clone settings and tokens" : "Move it to the server to clone it"}
          </button>
        )}
        <div className={POP_RULE} />
        <button type="button" className={POP_ITEM} title="Every branch as a git bundle: git clone it anywhere" onClick={run(() => void downloadBundle())}>
          <Download />
          Download bundle
        </button>
      </PopoverContent>
    </Popover>
  );
}

/** A file's bytes: the change waiting for a commit, else the commit's. */
export async function bytesOf(p: string): Promise<Uint8Array | null | undefined> {
  if (changes.has(p)) return changes.get(p);
  return head ? repo.read(head, p) : undefined;
}

/** The files being edited and their text, kept for the person alone (alto-ui/own-kept) until Done or Cancel: a repository's together, the last one typed in first. */
try {
  // Before Dec 28, 2026 the author was kept for whoever came next.
  localStorage.removeItem(AUTHOR_KEY);
} catch {
  // Storage blocked: none was kept.
}
const own: Own = ownKept({
  left() {
    if (!started) return;
    edits++;
    if (!local) {
      // Kept for them, and gone from the page.
      void saveStaged().catch(() => {});
      era++;
      clearTimeout(thereTimer);
      there = "saved";
      whose = undefined;
      kept = { at: nothing() };
      // Nor a page that says what they staged.
      if (changes.has(path)) {
        setPath("");
        setIsFile(false);
        setPage({ place: "", node: null });
      }
      setCreating(undefined);
      changes = new Map();
      bases = new Map();
      message = "";
      setSomeones(undefined);
      asked = [];
    }
    // At once: until the page is made again, a key could still go into theirs.
    if (editing) setPage({ place: "", node: null });
    setEditing(false);
    redraw();
    void render();
  },
  // One left open before: its editor again, unless they have gone to another file.
  known(before, now) {
    // The commit bar knows its author, and the changes are theirs.
    if (started) void followStaged().then(render, fail);
    if (now.has(editKey())) return own.keep(editKey(), [...listOf(now.get(editKey()) as KeptEdits), ...listOf(before<KeptEdits>(editKey()))]);
    if (started) void reopen().then((there) => (there ? render() : undefined));
  },
});
type KeptEdit = { branch: string; path: string; was: string; text: string };
const editKey = () => `codestorage:edit:${id}`;
/** One alone is from before there were several (Dec 28, 2026). None is left after January 28, 2027 (alto-ui/kept KEEP_DAYS). */
type KeptEdits = KeptEdit | KeptEdit[];
const listOf = (kept: KeptEdits | undefined) => [kept ?? []].flat();
const isOf = (on: string, p: string) => (k: KeptEdit) => k.branch === on && k.path === p;
const changeEdits = (to: (all: KeptEdit[]) => KeptEdit[]) =>
  own.change<KeptEdits>(editKey(), (kept) => {
    const all = to(listOf(kept));
    return all.length ? all : undefined;
  });
export const keptEdit = (p: string) => listOf(own.kept<KeptEdits>(editKey())).find(isOf(branch, p));
/** Of the file `p` on the branch `on`; none: it is done with. */
export const keepEdit = (on: string, p: string, edit?: Omit<KeptEdit, "branch" | "path">) =>
  changeEdits((all) => {
    const was = all.find(isOf(on, p));
    return [...(edit ? [{ branch: on, path: p, ...edit }] : []), ...all.filter((k) => k !== was)];
  });
/** Goes to the file last typed in, unless they have gone to another one. An edit of a file that isn't there now waits for it. */
async function reopen(): Promise<boolean> {
  const at = path;
  for (const left of listOf(own.kept<KeptEdits>(editKey()))) {
    if (left.branch !== branch || (path && left.path !== path)) continue;
    const data = await bytesOf(left.path).catch(() => undefined);
    if (path !== at) return false;
    if (!data) continue;
    setPath(left.path);
    setIsFile(true);
    return true;
  }
  return false;
}

/**
 * The file's text each open editor began from (a kept edit's `was`, else the text it opened with): another window's
 * draft can change the file under an editor whose text stays as it was.
 */
export const began = new WeakMap<HTMLTextAreaElement, { path: string; text: string }>();

// --- On the server, or on this device

/**
 * This file, just moved to the server and empty there, takes in the repository this device kept for it: its history,
 * name and description (its draft stays this file's). The copy here is deleted only once the server's reads back whole
 * (bringIn); if anything fails, it stays as it was, the next open tries again, and Alto hears of it.
 */
async function adopt() {
  const was = await getMeta(id);
  const named = was && was.name !== NEW_NAME ? was.name : undefined;
  try {
    await bringIn(await Repo.open(await openFs(id)), server!);
    if (named) await server!.setName(named);
  } catch (e) {
    // Only which step failed goes to Alto: an error's words can name a branch.
    alto.reportError("move-to-server-failed", e instanceof MoveFailed ? e.step : "finish");
    return say(`Couldn't move ${named ?? "the repository"} to the server: it stays on this device. ${e instanceof Error ? e.message : String(e)}`, 0);
  }
  // Nothing of it stays on this device; its file says where it went (moved in place: it is this file).
  await deleteRepo(id, true);
  setAdopted(true);
  say(`Moved ${named ?? "the repository"} to the server.`, 4000);
  if (named) await rename(named);
}

// --- Clone

async function makeClonable() {
  try {
    const answer = await alto.requestOpenWeb();
    if (!answer.open) return say("It stays closed to git from the web.");
    openWeb = { ...(answer.url ? { url: answer.url } : {}), since: Date.now() };
    await render();
  } catch (e) {
    fail(e);
  }
}

const Code_ = ({ children, label }: { children: ReactNode; label?: string }) => (
  <code aria-label={label} className="inline-code break-all">
    {children}
  </code>
);

export async function cloneView(): Promise<ReactNode> {
  const title = <h2 className={PAGE_TITLE}>Clone with git</h2>;
  const bundleHint = (
    <p className={NOTE}>
      Download it as a git bundle (Code → Clone → Download bundle) and <Code_>git clone</Code_> the file.
    </p>
  );
  if (otherHost)
    return (
      <section aria-label="Clone" className={NARROW}>
        {title}
        <Box className={cn(BOX_BODY, "grid gap-3")}>
          <p>{noCloneUrl()}</p>
          {bundleHint}
        </Box>
      </section>
    );
  if (!server)
    return (
      <section aria-label="Clone" className={NARROW}>
        {title}
        <Box className={cn(BOX_BODY, "grid gap-3")}>
          <p>This repository is only on this device. Open it signed in to Alto and it moves to the server, where you can make it clonable with git.</p>
          <p className={NOTE}>
            Or download it as a git bundle (Code → Clone → Download bundle) and <Code_>git clone</Code_> the file.
          </p>
        </Box>
      </section>
    );
  const [refs, tokens] = await Promise.all([server.refs(), server.tokens().catch(() => [] as GitToken[]), readOpenWeb()]);
  // The owner also sees everyone else's tokens, by name, to revoke a person's all at once.
  const isOwner = refs.role === "owner";
  const [people, profiles] = await Promise.all([isOwner ? server.peoplesTokens().catch(() => []) : [], isOwner && worker ? worker.profiles().catch(() => []) : []]);
  const nameOf = (user: string) => profiles.find((p) => p.id === user)?.name ?? "Someone";
  const url = cloneUrl();
  return (
    <section aria-label="Clone" className={NARROW}>
      {title}
      <Box className={cn(BOX_BODY, "grid gap-3")}>
        {url ? (
          <div className="flex items-center gap-2 rounded-control bg-muted px-3 py-2">
            <code aria-label="Clone URL" className="min-w-0 flex-1 font-mono text-meta break-all">
              {url}
            </code>
            <Button variant="outline" size="sm" onClick={() => void copy(url, "clone URL")}>
              <Copy />
              Copy
            </Button>
          </div>
        ) : openWeb ? (
          <p>{noCloneUrl()}</p>
        ) : (
          <p>Only you and the people you share it with in Alto reach this repository. To clone and push it with git from any computer, open it to the web.</p>
        )}
        {url && (
          <p className={NOTE}>
            <Code_>{cloneCommand(url)}</Code_> asks for a password: give it a token from below. Any user name works.
          </p>
        )}
        {url && (
          <p className={NOTE}>
            It is the file's address. Rename or move the file and it changes: then run <Code_>{"git remote set-url origin <new URL>"}</Code_> in your clones.
          </p>
        )}
        {!url &&
          !openWeb &&
          (refs.role === "owner" ? (
            <div>
              <Button onClick={() => void makeClonable()}>Make clonable</Button>
            </div>
          ) : (
            <p className={NOTE}>Ask its owner to make it clonable.</p>
          ))}
      </Box>
      <h3 className="mt-2 text-title">Git access tokens</h3>
      <p className={NOTE}>{`Yours, for this repository. A token can ${refs.role === "viewer" ? "fetch" : "fetch and push"} until you revoke it or lose access to the file.`}</p>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem("token") as HTMLInputElement;
          try {
            freshToken = (await server!.createToken(input.value.trim() || "git")).token;
            await render();
          } catch (err) {
            fail(err);
          }
        }}
      >
        <Input name="token" placeholder="Name it, like laptop" aria-label="Token name" maxLength={60} className="h-control-lg flex-1" />
        <Button type="submit" variant="outline" size="lg">
          <KeyRound />
          Create token
        </Button>
      </form>
      {freshToken && (
        <div className="grid gap-2 rounded-xl bg-emerald-500/10 p-3">
          <div className="flex items-center gap-2">
            <code aria-label="New token" className="min-w-0 flex-1 font-mono text-meta break-all">
              {freshToken}
            </code>
            <Button variant="outline" size="sm" onClick={() => void copy(freshToken!, "token")}>
              <Copy />
              Copy
            </Button>
          </div>
          <p className={NOTE}>Copy it now: it isn't shown again.</p>
        </div>
      )}
      {tokens.length ? (
        <ul aria-label="Git access tokens" className={cn(BOX, LIST)}>
          {tokens.map((t) => (
            <li key={t.id} className={ITEM}>
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="flex items-center gap-2 font-medium">
                  <KeyRound className="size-4 text-muted-foreground" />
                  {t.name}
                </span>
                <span className={META}>{`Made ${ago(t.created)} · ${t.used ? `used ${ago(t.used)}` : "not used yet"}`}</span>
              </span>
              <ConfirmButton
                ask="Revoke?"
                onConfirm={() =>
                  void (async () => {
                    await server!.revokeToken(t.id);
                    if (freshToken) freshToken = undefined;
                    await render();
                  })().catch(fail)
                }
              >
                Revoke
              </ConfirmButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className={NOTE}>No tokens yet.</p>
      )}
      {people.length > 0 && (
        <>
          <h3 className="mt-2 text-title">Other people's tokens</h3>
          <ul aria-label="Other people's tokens" className={cn(BOX, LIST)}>
            {people.map((p) => (
              <li key={p.user} className={ITEM}>
                <span className="grid min-w-0 flex-1 gap-1">
                  <span className="font-medium break-all">{nameOf(p.user)}</span>
                  <span className={META}>{`${p.tokens} ${p.tokens === 1 ? "token" : "tokens"} · ${p.used ? `used ${ago(p.used)}` : "not used yet"}`}</span>
                </span>
                <ConfirmButton
                  ask="Revoke all?"
                  onConfirm={() =>
                    void (async () => {
                      await server!.revokeTokensOf(p.user);
                      await render();
                    })().catch(fail)
                  }
                >
                  Revoke all
                </ConfirmButton>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Forge() {
  const v = useSyncExternalStore(subscribe, () => shown);
  return (
    <div className="flex h-dvh flex-col text-body">
      <Boundary of={v}>
        <Header v={v} />
      </Boundary>
      {v.started && local && !v.moved && <Notice />}
      {v.someones && <Someones said={v.someones} />}
      <main ref={(e) => void setScroller(e)} className="min-h-0 flex-1 overflow-y-auto">
        {/* Each place is a page of its own: nothing typed on one stays on the next. */}
        {v.page.node ? (
          <div key={v.page.place} className="contents">
            <Boundary of={v.page.node} instead={<Broken />}>
              {v.page.node}
            </Boundary>
          </div>
        ) : (
          <Opening failed={v.openFailed} />
        )}
      </main>
      {v.bar && (
        <Boundary key={v.bar.n}>
          <CommitBar items={v.bar.items} />
        </Boundary>
      )}
      {v.asking && <UploadAsk paths={v.asking.paths} answer={v.asking.answer} />}
    </div>
  );
}

// --- Start

/** Before the first page: a line while the repository opens, or why it didn't and Try again. */
function Opening({ failed }: { failed?: string }) {
  if (failed === undefined) {
    return (
      <p className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
        <LoaderCircle aria-hidden className="size-4 animate-spin" />
        Opening the repository…
      </p>
    );
  }
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-gutter py-10 text-center">
      <p>The repository didn't open.</p>
      <p className={cn(NOTE, "break-words")}>{failed}</p>
      <Button className="mt-1" variant="outline" size="sm" onClick={openRepository}>
        <RotateCcw />
        Try again
      </Button>
    </div>
  );
}

function openRepository() {
  setOpenFailed(undefined);
  redraw();
  start().catch((e: unknown) => {
    setOpenFailed(e instanceof Error ? e.message : String(e));
    redraw();
  });
}

alto.onLiveFileRemoved(async (ids) => {
  for (const gone of ids) await deleteRepo(gone).catch(() => {});
});

// Another tab of this origin saved: this repository (reload it), or named one (the list).
channel.addEventListener("message", async (e: MessageEvent<{ type: string; id: string; at?: string }>) => {
  if (!repo) return;
  if (e.data?.id === id && e.data.type === "saved" && local) {
    local.fs.load(await loadFiles(id));
    local.reset();
    moveTo(await local.head(branch));
    await render();
  } else if (e.data?.type === "draft" && started && e.data.at === slot()) {
    // Another window kept or committed this person's changes: they come here, beside what this one hasn't kept yet.
    if (await saveStaged()) await render();
  } else if (e.data?.id === id && e.data.type === "meta") {
    setMeta((await getMeta(id)) ?? meta);
    void nameFile();
    if (meta.movedTo) await render();
  } else if (view === "repos" && e.data?.type === "meta") await render();
});

// Back to a repository on the server: git pushes and other people may have moved it.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && view === "repos") return void render();
  if (document.visibilityState !== "visible" || !server) return;
  server.reset();
  togetherSoon();
  void (async () => {
    moveTo(await server!.head(branch));
    const moved = await movedUnder(head);
    if (moved.size) say(`${named([...moved.keys()])} changed on ${branch} since your edit.`, 0);
    await render();
  })().catch(() => {});
});

async function start() {
  let file: Awaited<ReturnType<typeof alto.liveFile>>;
  try {
    file = await alto.liveFile();
    id = file?.id ?? "primary";
  } catch {
    id = "dev";
  }
  const had = await getMeta(id);
  setMeta(had ?? { id, name: NEW_NAME });
  // Alto moves a file on this device to the person's host as soon as one takes it (signed in), keeping its id: the
  // repository this origin kept for it moves into it below. Signed out, it stays here.
  // A file in the Alto cloud: its LiveWorker holds the repository. Anything else keeps it on this device.
  if (file?.kind === "cloud" && file.actor) {
    worker = await alto.liveWorkers.open(file.actor);
    server = new ServerRepo(worker);
    repo = server;
    otherHost = !file.actor.startsWith("cloud-");
    await readOpenWeb();
    const refs = await server.refs();
    setCanWrite(refs.role !== "viewer");
    const typed = typedName(file.title);
    if (refs.name) setMeta({ ...meta, name: refs.name });
    else if (typed && meta.name === NEW_NAME) {
      // Made through New with a name: the repository takes it, rather than renaming the file "New repository".
      setMeta({ ...meta, name: typed });
      if (canWrite) await server.setName(typed).catch(() => {});
    }
    await putMeta(meta);
    // Only into the person's own, empty repository, never one shared with them. The copy here goes once the server's
    // reads back whole, so a move cut short runs again on the next open.
    if (!Object.keys(refs.branches).length && worker.roles.includes("owner")) {
      if (had && !had.movedTo && (await hasRepo(id))) await adopt();
    }
  } else {
    // v1, a repository on this device. Remove this path on Jan 12, 2027 (fs.ts, store.ts's git and moves,
    // adopt, move.ts, the Moved screen, Repo's bundle and pack code): until then, each one moves itself to the server
    // the first time it is opened (below).
    if (!had) await putMeta(meta);
    local = await Repo.open(await openFs(id));
    repo = local;
  }
  const names = await repo.branches();
  let remembered: string | null = null;
  try {
    remembered = localStorage.getItem(`codestorage:branch:${id}`);
  } catch {
    /* none */
  }
  setShownBranch(remembered && names.includes(remembered) ? remembered : await repo.defaultBranch());
  moveTo(await repo.head(branch));
  // A person's once it is known who it is (followStaged).
  await saveStaged();
  void nameFile();
  setStarted(true);
  await followStaged();
  await reopen();
  await render();
}

createRoot(document.getElementById("root")!).render(<Forge />);
openRepository();
