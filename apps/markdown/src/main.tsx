// Markdown on Alto: each file is one document, kept in its LiveWorker on the person's host (backend/index.ts), or on this
// device while signed out (store.ts). View renders it; Edit is a plain text box that saves as you type. The first H1 names the file on
// Home and in Recent. New makes another file; Import and drop fill an empty
// document, or open the text as a new one. Share opens Alto's Share sheet, which takes an account. A document shared
// before it did is on a link of its own: whoever has it edits the document live, and Copy link copies it again.
// A viewer of a file on a host only reads it: no Edit, no Import.
// Drawn with alto-ui, as nomOS and the Board are.
import "./styles.css";
import { alto, CloudError, type LiveText, type LiveWorker } from "@alto-os/sdk";
import { isRetryable } from "alto-ui/retry";
import { copyText, Button } from "alto-ui";
import { beginAt, findAgain } from "alto-ui/find-again";
import { useCanWrite } from "alto-ui/live";
import { lay } from "alto-ui/lay";
import { useMoveIn, type MoveIn, type MoveWords, type Part } from "alto-ui/move-in";
import { MoveNotes } from "alto-ui/move-notes";
import { holds, rebase } from "alto-ui/rebase";
import { Unsaved } from "alto-ui/unsaved";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { render, titleOf } from "./render";
import { channel, currentFile, deleteDoc, loadDoc, saveDoc } from "./store";

const SAVE_MS = 400;
/** On this device it is kept this soon after the first unsaved key: IndexedDB may keep nothing more once the page goes. */
const DEVICE_SAVE_MS = 30;
/** A save that failed (no space left, offline, say) is tried again this much later, or at once by Save. */
const RETRY_MS = 5000;

let id = "dev";
let text = "";
let editing = false;
/** False until the document is read: the page shows neither the document nor the text box before. */
let started = false;
let message = "";
let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** The next try of a save that failed: apart from saveTimer, or what is typed since would wait for it. */
let retryTimer: ReturnType<typeof setTimeout> | undefined;
/** Whether something here waits to be saved. */
const waits = () => !!(saveTimer || retryTimer);
/** Whether anything here isn't yet where the document is kept: the page then never says that it's saved, nor lets Alto restart it. */
const unsent = () => (live ? text !== there || sent !== undefined : waits() || !!writes || unstored || held);
let statusTimer: ReturnType<typeof setTimeout> | undefined;
let lastTitle: string | undefined;
/** The cloud copy, once this document is a live file. */
let live: LiveText | undefined;
/** The file's LiveWorker, when the file is on a host: it holds the text, and this device keeps none. */
let worker: LiveWorker | undefined;
/** Writes on their way (flush). */
let writes = 0;
/** The text couldn't be stored, or its host refused it: only this page has it. */
let unstored = false;
/** Why the file refused the text, in its words, until a save goes through: only this page has the last changes, and it says so over the document. */
let refusal = "";
/** The last try failed for a while, and goes again by itself. */
let retrying = false;
/** False for a viewer of a file on a host (Page says, following role changes): the text is theirs to read only. */
let writable = true;
/** The LiveWorker's revision of the text this page last read or wrote, and that text: what the typing here is over. */
let rev = 0;
let saved = "";
/** Someone else changed the lines the typing here changed too: nothing saves over theirs until Save (⌘S). */
let held = false;
/** Looks again for what this device keeps for the file (Markdown). */
let moveAgain: (() => void) | undefined;
/** The text box, while editing. */
let editor: HTMLTextAreaElement | null = null;
let picker: HTMLInputElement | null = null;

/**
 * False while a live file's text isn't known yet (its cloud copy hasn't come; this device's copy shows meanwhile): an
 * empty-looking document then may not be empty, so Import opens a new one.
 */
let known = true;

/** Settles when the document turns out to be on a link of its own, whose text may take long to come. */
let linkWaits!: () => void;
const linkWaiting = new Promise<void>((r) => (linkWaits = r));

/** What the page shows. A new object on every change, which redraws it. */
/** True when Alto didn't say which file this is: the page opens none (and writes none) until it asks again. */
let failed = false;
/**
 * The text box's generation. A text box holds its own undo steps, which someone else's text would leave stale (Undo then
 * Redo replayed them over it), so their text comes in a fresh one: `carry`, where the last one was.
 */
let box = 0;
let carry: { range: [number, number]; scroll: number; focused: boolean } | undefined;
/** While an input method composes in the text box: a fresh one would end the composition. */
let composing = false;
let view = { text, editing, started, message, failed, box, worker, linked: false, refusal, retrying };
const redraws = new Set<() => void>();
function redraw() {
  view = { text, editing, started, message, failed, box, worker, linked: !!live, refusal, retrying };
  for (const r of redraws) r();
}

function say(next: string, ms = 1600) {
  message = next;
  redraw();
  clearTimeout(statusTimer);
  if (ms) statusTimer = setTimeout(() => ((message = ""), redraw()), ms);
}

function nameFile() {
  const title = titleOf(text);
  document.title = title ?? "Markdown";
  if (title && title !== lastTitle) {
    lastTitle = title;
    void alto.setTitle(title).catch(() => {});
  }
}

/**
 * Where the selection `start`–`end` in `was` is in `now`. Outside the stretch that changed, it moves with the text
 * around it; text put in right at its start goes before it, not into it (a caret stays before such text). Inside the
 * stretch (one save can change lines on both sides of it), it is found again by its text and the text around it, once
 * in both; else a caret closes up at the end of the new text there, and a selection is undefined: put anywhere, typing
 * over it would replace the wrong text or none.
 */
function moved(was: string, now: string, start: number, end: number): [number, number] | undefined {
  const n = Math.min(was.length, now.length);
  let from = 0;
  while (from < n && was[from] === now[from]) from++;
  let same = 0;
  while (same < n - from && was[was.length - 1 - same] === now[now.length - 1 - same]) same++;
  let to = was.length - same;
  // Text put in after a start it shares with the selection ("- Limes" before a selected "- Beans") begins at the
  // selection, so it goes before it.
  if (start < end && start < from) ({ from, to } = beginAt(was, now, { from, to, toB: now.length - same }, start));
  same = was.length - to;
  const at = (offset: number, isStart: boolean) =>
    offset < from || (offset === from && !(isStart && start < end && to === from)) ? offset : offset >= to ? offset + now.length - was.length : undefined;
  const [a, b] = [at(start, true), at(end, false)];
  // A change within the selection (one save putting lines on both sides of it) would stretch it over that change:
  // the selected text found again, untouched, is where it went.
  const found = a === undefined || b === undefined || (from < end && to > start) ? findAgain(was, now, start, end) : undefined;
  if (found !== undefined) return [found, found + end - start];
  if (a !== undefined && b !== undefined) return [a, b];
  if (start < end) return undefined;
  const close = (offset: number | undefined) => offset ?? now.length - same;
  return [close(a), close(b)];
}

/**
 * Puts the document's text in the text box, the selection kept on the text it was on. `fresh`: in a new text box (the
 * next redraw makes it), without the old one's undo steps.
 */
function showInEditor(el: HTMLTextAreaElement, fresh = false) {
  const was = el.value;
  if (was === text) return;
  const { selectionStart, selectionEnd } = el;
  const range = moved(was, text, selectionStart, selectionEnd);
  const focused = document.activeElement === el;
  if (fresh && !composing) {
    box++;
    // The selected text changed under it: typing goes nowhere until the person picks again.
    carry = { range: range ?? [selectionStart, selectionStart], scroll: el.scrollTop, focused: focused && !!range };
  } else {
    el.value = text;
    el.setSelectionRange(...(range ?? [selectionStart, selectionStart]));
    if (!range && focused) el.blur();
  }
  if (!range) say("Someone else changed the text you had selected. Select it again.", 6000);
}

function setEditing(on: boolean) {
  if (editing && !on) void flush();
  editing = on;
  // A text box already showing takes the text, the focus left where it is (a save from another window doesn't take it
  // from Done). One that opens starts with it, focused: editorRef.
  if (on && editor) showInEditor(editor);
  redraw();
}

const HELD = "Someone else edited this part too. ⌘S keeps your version.";

/** Saves what is waiting to be saved; `now`: saves the text whether or not a save waits. True once the text is saved. */
async function flush(now = false): Promise<boolean> {
  if (!waits() && !now) return true;
  clearTimeout(saveTimer);
  clearTimeout(retryTimer);
  saveTimer = retryTimer = undefined;
  if (held) return say(HELD, 0), false;
  writes++;
  try {
    return await write();
  } finally {
    writes--;
  }
}

/** Writes `sent` into the file over revision `over`: its bytes as the body, so what a document may hold always fits the request. */
async function put(to: LiveWorker, sent: string, over: number): Promise<{ rev: number; text?: string }> {
  const res = await to.fetch(`/text?rev=${over}`, { method: "PUT", headers: { "content-type": "text/plain; charset=utf-8" }, body: sent });
  if (res.ok) return res.json();
  const said = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  throw new CloudError(said.error ?? "error", said.message ?? `The file answered ${res.status}.`, res.status);
}

/** One save of the text as it is now (flush). */
async function write(): Promise<boolean> {
  if (live) return sendLinked(live);
  let stored = true;
  /** Why the file refused the text (a viewer's write, too long): trying again won't help. */
  let refused: string | undefined;
  if (worker) {
    const sent = text;
    const r = await put(worker, sent, rev).catch((e: unknown) => {
      stored = false;
      if (isRetryable(e)) return;
      refused = e instanceof CloudError && e.status === 413 ? "It is over 900 KB, the most a document holds." : e instanceof Error ? e.message : String(e);
    });
    // Someone else saved since this page read the text: the typing goes over theirs, and saves again.
    if (r?.text !== undefined) return hear({ text: r.text, rev: r.rev });
    if (r) {
      rev = r.rev;
      saved = sent;
      channel.postMessage({ type: "saved", id });
    }
  } else await saveDoc(id, text).catch(() => (stored = false));
  nameFile();
  unstored = !stored;
  // A try that fails for a while (offline, say) stores nothing either: what the file refused still stands.
  refusal = stored ? "" : (refused ?? refusal);
  retrying = !stored && !refused;
  if (stored) return say("Saved"), true;
  // Not tried again: the next edit tries once more, and someone else's text goes under it meanwhile (hear).
  if (refused) return say("Not saved", 0), false;
  // Still to be saved: it says so until a save goes through, and Save (or the next try) writes it again.
  retryTimer ??= setTimeout(() => void flush(), RETRY_MS);
  say(worker ? "Couldn't save. Trying again…" : "Couldn't save on this device. Trying again…", 0);
  return false;
}

/**
 * The file's text on its host, someone else's newer than `saved`: the typing not saved yet laid over it (rebase), and
 * saved, or held when it changed the same lines theirs did. True once the text here is the file's.
 */
async function hear(doc: { text: string; rev: number }): Promise<boolean> {
  const merged = rebase(saved, text, doc.text);
  rev = doc.rev;
  saved = doc.text;
  held = !!merged.lost;
  if (!merged.lost && merged.text !== text) {
    text = merged.text;
    nameFile();
    if (editing && editor) showInEditor(editor, true);
    redraw();
  }
  if (held) return say(HELD, 0), false;
  if (text !== saved) return flush(true);
  // The file has it: a save whose answer was lost went through after all.
  if (unstored) say("Saved");
  unstored = false;
  if (refusal) ((refusal = ""), redraw());
  return true;
}

// ---- A document on a link of its own
//
// Its text is the cloud's, and the last one sent stands there, whoever changed it meanwhile. So what is typed here goes
// out only over a text this page has seen, laid together with theirs first (alto-ui/lay): what each of them wrote stays.
// This device keeps a copy to open with until the cloud's text comes, and with it what the cloud may not have yet.

/** The cloud's text as it was last heard here; before it comes, the one this device's copy was typed over. */
let there = "";
/** A text on its way to the cloud, until it is there. */
let sent: string | undefined;
let settling: ReturnType<typeof setTimeout> | undefined;
/** The copy here, about to be written with what was just typed. */
let copying: ReturnType<typeof setTimeout> | undefined;

/** Whether the document can take what is typed now: its text came, and the line isn't down. */
const reached = (file: LiveText) => known && file.status.state !== "offline";

const copyHere = () => void saveDoc(id, text, unsent() ? { over: there, ...(sent !== undefined && { sent }) } : undefined).catch(() => {});

/** A save of it: the cloud first, as nothing after a wait is carried out once the page goes. True once the cloud has it. */
async function sendLinked(file: LiveText): Promise<boolean> {
  if (reached(file) && text !== (sent ?? there)) file.save((sent = text));
  copyHere();
  nameFile();
  for (let i = 0; file.saving && i < 20; i++) await new Promise((r) => setTimeout(r, 100));
  return settle(file);
}

/** Says where the text is: in the cloud, or only here. True once the cloud has it. */
function settle(file: LiveText): boolean {
  clearTimeout(settling);
  if (known && !file.saving && sent !== undefined) {
    there = sent;
    sent = undefined;
    copyHere();
  }
  const now = file.status;
  if (now.state === "offline") say(now.message, 0);
  else if (!unsent()) say("Saved");
  // What the cloud refused says why (onStatus); what is being typed goes in a moment.
  else if (now.state !== "error" && !waits() && message !== WAITING) say(WAITING, 0);
  if (known && file.saving) settling = setTimeout(() => settle(file), 250);
  return !unsent();
}
const WAITING = "Not sent yet. Waiting for the cloud…";

/** The cloud's text, someone else's, for a text here typed over `base`: what was typed since is laid over it, and sent. */
function hearLinked(file: LiveText, theirs: string, base = sent ?? there) {
  const next = text === base ? theirs : lay(base, text, theirs).text;
  there = theirs;
  sent = undefined;
  if (next !== text) {
    text = next;
    nameFile();
    if (editing && editor) showInEditor(editor, true);
    redraw();
  }
  copyHere();
  if (unsent() && !waits() && reached(file)) void flush(true);
}

/**
 * Opens it: the cloud's text, or while that is slow or out of reach this device's copy, until it comes. With no copy it
 * isn't open before: an empty box would pass for the document.
 */
async function startLinked(file: LiveText) {
  live = file;
  known = false;
  linkWaits();
  file.onChange((theirs) => hearLinked(file, theirs));
  file.onStatus((s) => {
    if (s.state === "offline" || s.state === "error") say(s.state === "error" && unsent() ? `Not saved. ${s.message}` : s.message, 0);
    else if (s.state === "live" && message.startsWith("Can't reach")) say("Back online");
    // Refused, it never got there.
    if (s.state === "error" && !file.saving) sent = undefined;
    if (s.state === "live" && known && unsent() && !file.saving) void flush(true);
  });
  const copy = await loadDoc(id).catch(() => undefined);
  if (copy) {
    text = copy.text;
    there = copy.unsent?.over ?? copy.text;
    sent = copy.unsent?.sent;
  }
  const came = file.loaded().then((theirs) => {
    known = true;
    if (message === WAITING || message === OPENING) say("");
    hearLinked(file, theirs, sent !== undefined && holds(there, sent, theirs) ? sent : there);
  });
  const slow = new Promise<void>((r) => setTimeout(r, 1500));
  if (text.trim() || copy?.unsent) return Promise.race([came, slow]);
  void slow.then(() => !known && !message && say(OPENING, 0));
  return came;
}
const OPENING = "Waiting for this document…";

// ----

function typed(value: string) {
  text = value;
  // Only here: neither in a file on a host nor in the cloud on a link of its own, or not yet.
  if (!worker && !(live && reached(live))) {
    saveTimer ??= setTimeout(() => void flush(), DEVICE_SAVE_MS);
    return;
  }
  if (live)
    copying ??= setTimeout(() => {
      copying = undefined;
      copyHere();
    }, DEVICE_SAVE_MS);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flush(), SAVE_MS);
}

/** Puts `incoming` here when this document is empty, else in a new file. */
async function place(incoming: string) {
  // Not before the document is read: until then, empty here doesn't mean empty. One on a link may take long.
  const read = await Promise.race([
    ready.then(
      () => true,
      () => false,
    ),
    linkWaiting.then(() => started),
  ]);
  if (read && known && writable && !text.trim()) {
    text = incoming;
    // Shown at once: typed into the empty box while the cloud answers, it would be gone again.
    if (live) setEditing(false);
    await flush(true);
    nameFile();
    setEditing(false);
    return;
  }
  try {
    const made = await alto.newLiveFile();
    // The new file takes it from here: on a host, it moves into the file (moveOf).
    if (made) await saveDoc(made.id, incoming).catch(() => say("This browser has no room for the import, so the new document is empty.", 0));
  } catch (e) {
    noNew(e);
  }
}

/** Why no new document could be made. */
const noNew = (e: unknown) =>
  say(e instanceof CloudError && e.code !== "no-shell" ? `No new document could be made. ${e.message}` : "Open Markdown from Alto to make new documents.", 4000);

async function importFile(file: File) {
  // What a document on a host holds (backend/index.ts MAX_BYTES), so it fits there once it moves.
  if (file.size > 900 * 1024) return say("That file is over 900 KB.");
  await place(await file.text());
}

async function newDocument() {
  try {
    await alto.newLiveFile();
  } catch (e) {
    noNew(e);
  }
}

async function share() {
  // Not waited for on a link of its own: a browser copies only right after the press.
  const saving = flush();
  if (!live) await saving;
  // Alto's Share sheet: people, their roles and the links. For a document on this device it says that sharing takes an
  // account, with Sign in. One shared by a link of its own, from before it did, has that link to copy again.
  if (!live) return alto.share(worker?.id).catch((e: unknown) => say(e instanceof Error && e.message ? e.message : "Couldn't share this document.", 4000));
  try {
    await copyText(live.url);
  } catch {
    return say("The browser blocked copying the link.");
  }
  say("Link copied. Anyone with it can open and edit this document.", 3000);
}

document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "e") {
    e.preventDefault();
    if (writable) setEditing(!editing);
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
    // The key is Alto's, which saves a draft to a folder and says Saved. With text here still to be saved it waits for
    // that save, and goes on to Alto only once it went through; one that didn't says so itself.
    if (!held && !waits() && !(live && unsent()) && (!worker || text === saved)) return;
    e.preventDefault();
    // Held: the person chose their version over the lines someone else changed.
    held = false;
    const { key, metaKey, ctrlKey } = e;
    void flush(true).then((ok) => ok && document.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey, ctrlKey, bubbles: true, cancelable: true })));
  }
});

document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  const file = e.dataTransfer?.files[0];
  if (!file) return;
  e.preventDefault();
  void importFile(file);
});

addEventListener("pagehide", () => void flush());
// A phone ends a hidden page without a word.
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && void flush());
// Alto wants to restart the page: what is typed is saved first.
alto.onRestart(async () => {
  await flush();
  return !unsent();
});

// A file made by Import in another tab, or this file saved elsewhere.
channel.addEventListener("message", (e: MessageEvent<{ type: string; id: string }>) => {
  if (e.data?.type !== "saved" || e.data.id !== id || waits()) return;
  // A live file hears changes from the cloud instead.
  if (live) return;
  // A file on a host: its text there (another window saved it), or this device's record for it (Import made it).
  if (worker) return void refresh().then(() => moveAgain?.());
  const before = text;
  void loadDoc(id).then((rec) => {
    // Typing while it was read is newer than what it read.
    if (!rec || rec.text === text || text !== before || waits()) return;
    // An empty editor (a file Import just made) switches to the document.
    const keepEditing = editing && editor?.value.trim() !== "";
    text = rec.text;
    nameFile();
    setEditing(keepEditing);
  });
});

/** The text on the file's host, when it changed there since this page read it (another window, another device). */
async function refresh() {
  if (!worker || waits()) return;
  const doc = await worker.call<{ text: string; rev: number }>("read").catch(() => undefined);
  if (!doc || doc.rev === rev || waits()) return;
  hear(doc);
}

/**
 * How what this device kept for the file (made before it moved to a host, or by Import in another window) goes into it
 * (alto-ui/move-in): as its text while it has none, else below it.
 */
const moveOf = (to: LiveWorker): MoveIn => {
  /** What is here, as it was read last: another tab may still write. */
  let here = "";
  const add = async ([part]: Part[]) => {
    const kept = part!.what as string;
    // Written over the text it was read with: someone else's save in between is read, and the kept text goes below it.
    for (let tries = 0; tries < 5; tries++) {
      if (!(await flush())) throw new Error("This document isn't saved yet.");
      if (saved.includes(kept)) return;
      const next = saved.trim() ? `${saved.trimEnd()}\n\n${kept}` : kept;
      const was = saved;
      const r = await put(to, next, rev);
      if (r.text !== undefined) {
        await hear({ text: r.text, rev: r.rev });
        continue;
      }
      await hear({ text: next, rev: r.rev });
      if (!was.trim()) setEditing(false);
      return;
    }
    throw new Error("This document kept changing.");
  };
  return {
    key: `markdown:${id}`,
    to: to.id,
    async read() {
      const rec = await loadDoc(id);
      here = rec?.text ?? "";
      return rec && { parts: rec.text.trim() ? [{ id: "text", what: rec.text }] : [] };
    },
    empty: () => !text.trim(),
    there: () => undefined,
    next: (left) => left,
    add,
    drop: () => deleteDoc(id, here),
  };
};

const MOVE_WORDS: MoveWords = {
  moving: "Moving your document from this device…",
  parts: "A document",
  where: "It goes below the text that is there.",
  file: "this document",
  elsewhere: { text: "A document you made signed out may still be only on this device", detail: "To finish, open the file it was moving into in this browser." },
};

/** A file on a host: its text is the LiveWorker's. */
async function startOnHost(actor: string) {
  worker = await alto.liveWorkers.open(actor);
  const doc = await worker.call<{ text: string; rev: number }>("read");
  rev = doc.rev;
  text = saved = doc.text;
  // Changed on another device while this one looked away.
  addEventListener("focus", () => void refresh());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void refresh());
}

async function start() {
  const here = await currentFile();
  id = here.id;
  const file = await alto.liveText().catch(() => undefined);
  if (file) await startLinked(file);
  // Any other file is on a host: Alto moves one on this device to the person's host as soon as one takes it (signed
  // in), since this origin's storage is only a cache. Signed out, it stays here.
  else if (here.actor) await startOnHost(here.actor);
  else text = (await loadDoc(id))?.text ?? text;
  nameFile();
  started = true;
  setEditing(!text.trim());
}

const subscribe = (r: () => void) => (redraws.add(r), () => void redraws.delete(r));
// The same functions every time, so React calls them only as the element comes and goes.
const editorRef = (el: HTMLTextAreaElement | null) => {
  editor = el;
  if (!el) return;
  const was = carry;
  carry = undefined;
  if (!was) return el.focus();
  el.setSelectionRange(...was.range);
  el.scrollTop = was.scroll;
  if (was.focused) el.focus({ preventScroll: true });
};
const pickerRef = (el: HTMLInputElement | null) => void (picker = el);

function Markdown() {
  const v = useSyncExternalStore(subscribe, () => view);
  // A file on this device or shared by link has no roles: anyone who has it edits it.
  const canEdit = useCanWrite(v.worker);
  // Only into the person's own file.
  const mine = v.started && !!v.worker?.roles.includes("owner");
  const moved = useMoveIn(mine, () => [moveOf(v.worker!)], MOVE_WORDS);
  moveAgain = mine ? moved.again : undefined;
  useEffect(() => {
    writable = canEdit;
    if (!canEdit) setEditing(false);
  }, [canEdit]);
  // An empty file opens editing, before the effect above has turned that off for a viewer.
  const editing = canEdit && v.editing;
  return (
    <div className="flex h-dvh flex-col">
      <MoveNotes moved={moved} />
      <header className="flex min-h-bar shrink-0 items-center gap-1 border-b bg-background px-2 pt-[env(safe-area-inset-top)]">
        <Button variant="ghost" size="sm" title="New document" onClick={() => void newDocument()}>
          New
        </Button>
        {canEdit && (
          <Button variant="ghost" size="sm" title="Open a .md file into this document" onClick={() => picker?.click()}>
            Import
          </Button>
        )}
        <Button variant="ghost" size="sm" title={v.linked ? "Copy the link: anyone with it can open and edit this document" : "Share this document"} onClick={() => void share()}>
          {v.linked ? "Copy link" : "Share"}
        </Button>
        <span className="min-w-0 flex-1 truncate px-1 text-right text-meta text-muted-foreground" role="status" aria-live="polite">
          {v.message}
        </span>
        {canEdit ? (
          <Button variant={editing ? "default" : "outline"} size="sm" className="min-w-16" aria-pressed={editing} title={editing ? "Done (⌘E or Ctrl+E)" : "Edit (⌘E or Ctrl+E)"} onClick={() => setEditing(!editing)}>
            {editing ? "Done" : "Edit"}
          </Button>
        ) : (
          <span className="px-2 text-meta text-muted-foreground">View only</span>
        )}
        <input
          ref={pickerRef}
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          hidden
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void importFile(file);
          }}
        />
      </header>
      {v.refusal && (
        <div className="shrink-0 px-4 pt-3">
          <Unsaved why={v.refusal} text={() => text} name={`${titleOf(text) ?? "Document"}.md`} next={canEdit && !v.retrying} />
        </div>
      )}
      <main className="flex min-h-0 flex-1 flex-col overflow-auto">
        {v.failed && (
          <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-10 text-center">
            <p>This document can't be opened right now. Nothing in it was changed.</p>
            <Button size="sm" onClick={() => location.reload()}>
              Try again
            </Button>
          </div>
        )}
        {v.started &&
          (editing ? (
            <textarea
              key={v.box}
              ref={editorRef}
              onCompositionStart={() => (composing = true)}
              onCompositionEnd={() => (composing = false)}
              className="editor"
              defaultValue={v.text}
              spellCheck
              aria-label="Markdown"
              placeholder={"# Title\n\nWrite or paste Markdown here, or drop a .md file."}
              onInput={(e) => typed(e.currentTarget.value)}
            />
          ) : (
            <Page text={v.text} />
          ))}
      </main>
    </div>
  );
}

/** The document as a page. render() escapes raw HTML and keeps only safe links (render.ts). */
function Page({ text }: { text: string }) {
  const html = useMemo(() => render(text), [text]);
  if (html !== undefined) return <article className="doc prose" dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <article className="doc prose">
      <p>This is too much to show as a page. This is its text.</p>
      <p className="[overflow-wrap:anywhere] whitespace-pre-wrap">{text}</p>
    </article>
  );
}

createRoot(document.getElementById("root")!).render(<Markdown />);
const ready = start();
ready.catch((e: unknown) => {
  console.error("[markdown] couldn't open the document:", e);
  failed = true;
  redraw();
});
