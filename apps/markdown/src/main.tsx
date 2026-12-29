// Markdown on Alto: each file is one document, kept in its LiveWorker on the person's host (backend/index.ts), or on this
// device while signed out (store.ts). View renders it; Edit is a plain text box that saves as you type. The first H1 names the file on
// Home and in Recent. New makes another file; Import and drop fill an empty
// document, or open the text as a new one. Share opens Alto's Share sheet, which takes an account. A document shared
// before it did is on a link of its own: whoever has it edits the document live, and Copy link copies it again.
// A viewer of a file on a host only reads it: no Edit, no Import.
// Drawn with alto-ui, as nomOS and the Board are.
import "./styles.css";
import { alto, CloudError, type LiveWorker } from "@alto-os/sdk";
import { cn, copyText, Button } from "alto-ui";
import { useCanWrite } from "alto-ui/live";
import { onPageAway } from "alto-ui/on-page-away";
import { isQuick, tooMuch, unkerned } from "alto-ui/markdown-limits";
import { withoutPictures } from "alto-ui/markdown-pictures";
import { useMoveIn } from "alto-ui/move-in";
import { MoveNotes } from "alto-ui/move-notes";
import { kept } from "alto-ui/rebase";
import { Unsaved } from "alto-ui/unsaved";
import { type Job, useWithin } from "alto-ui/use-within";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createHostDoc, HELD, MOVE_WORDS } from "./host-doc";
import { createLinkedDoc } from "./linked-doc";
import { render, titleOf } from "./render";
import { channel, currentFile, loadDoc, saveDoc } from "./store";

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
const retryIn = (ms: number) => void (retryTimer ??= setTimeout(() => void flush(), ms));
/** Whether anything here isn't yet where the document is kept: the page then never says that it's saved, nor lets Alto restart it. */
const unsent = () => (linked.live ? linked.unsent() : waits() || !!writes || unstored || host.held);
let statusTimer: ReturnType<typeof setTimeout> | undefined;
let lastTitle: string | undefined;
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
/** Looks again for what this device keeps for the file (Markdown). */
let moveAgain: (() => void) | undefined;
/** The text box, while editing. */
let editor: HTMLTextAreaElement | null = null;
let picker: HTMLInputElement | null = null;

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
let view = { text, editing, started, message, failed, box, worker: undefined as LiveWorker | undefined, linked: false, refusal, retrying };
const redraws = new Set<() => void>();
function redraw() {
  view = { text, editing, started, message, failed, box, worker: host.worker, linked: !!linked.live, refusal, retrying };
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
 * Puts the document's text in the text box, the selection kept on the text it was on. `fresh`: in a new text box (the
 * next redraw makes it), without the old one's undo steps.
 */
function showInEditor(el: HTMLTextAreaElement, fresh = false) {
  const was = el.value;
  if (was === text) return;
  const { selectionStart, selectionEnd } = el;
  const range = kept(was, text, selectionStart, selectionEnd);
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

function applyText(next: string) {
  text = next;
  nameFile();
  if (editing && editor) showInEditor(editor, true);
  redraw();
}

function setEditing(on: boolean) {
  if (editing && !on) void flush();
  editing = on;
  // A text box already showing takes the text, the focus left where it is (a save from another window doesn't take it
  // from Done). One that opens starts with it, focused: editorRef.
  if (on && editor) showInEditor(editor);
  redraw();
}

const host = createHostDoc({
  id: () => id,
  text: () => text,
  setText: (next) => (text = next),
  applyText,
  setEditing,
  say,
  waits,
  flush,
  retryIn,
  synced() {
    // The file has it: a save whose answer was lost went through after all.
    if (unstored) say("Saved");
    unstored = false;
    if (refusal) ((refusal = ""), redraw());
  },
});

const linked = createLinkedDoc(
  {
    id: () => id,
    text: () => text,
    setText: (next) => (text = next),
    applyText,
    nameFile,
    message: () => message,
    say,
    waits,
    flush,
  },
  DEVICE_SAVE_MS,
);

/** Saves what is waiting to be saved; `now`: saves the text whether or not a save waits. True once the text is saved. */
async function flush(now = false): Promise<boolean> {
  if (host.held) {
    clearTimeout(saveTimer);
    clearTimeout(retryTimer);
    saveTimer = retryTimer = undefined;
    return say(HELD, 0), false;
  }
  if (!waits() && !now) return true;
  clearTimeout(saveTimer);
  clearTimeout(retryTimer);
  saveTimer = retryTimer = undefined;
  writes++;
  try {
    return await write();
  } finally {
    writes--;
  }
}

/** One save of the text as it is now (flush). */
async function write(): Promise<boolean> {
  if (linked.live) return linked.send();
  let stored = true;
  /** Why the file refused the text (a viewer's write, too long): trying again won't help. */
  let refused: string | undefined;
  if (host.worker) {
    const res = await host.save();
    if ("done" in res) return res.done;
    ({ stored, refused } = res);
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
  retryIn(RETRY_MS);
  say(host.worker ? "Couldn't save. Trying again…" : "Couldn't save on this device. Trying again…", 0);
  return false;
}

function typed(value: string) {
  text = value;
  // Only here: neither in a file on a host nor in the cloud on a link of its own, or not yet.
  if (!host.worker && !linked.reached()) {
    saveTimer ??= setTimeout(() => void flush(), DEVICE_SAVE_MS);
    return;
  }
  if (linked.live) linked.scheduleCopy();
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
    linked.waiting.then(() => started),
  ]);
  if (read && linked.known && writable && !text.trim()) {
    text = incoming;
    // Shown at once: typed into the empty box while the cloud answers, it would be gone again.
    if (linked.live) setEditing(false);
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
  if (!linked.live) await saving;
  // Alto's Share sheet: people, their roles and the links. For a document on this device it says that sharing takes an
  // account, with Sign in. One shared by a link of its own, from before it did, has that link to copy again.
  if (!linked.live) return alto.share(host.worker?.id).catch((e: unknown) => say(e instanceof Error && e.message ? e.message : "Couldn't share this document.", 4000));
  try {
    await copyText(linked.live.url);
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
    if (!host.held && !waits() && !(linked.live && unsent()) && !host.hasUnsaved()) return;
    e.preventDefault();
    // Held: the person chose their version over the lines someone else changed.
    host.clearHeld();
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

onPageAway(flush, () => {
  // What isn't kept on this device yet, or only on its way there.
  const here = !host.worker && started && (linked.copying || unsent());
  void flush();
  if (!here) return;
  if (linked.live) linked.copyHere(true);
  else void saveDoc(id, text, undefined, true).catch(() => {});
});
// Alto wants to restart the page: what is typed is saved first.
alto.onRestart(async () => {
  await flush();
  return !unsent();
});

// A file made by Import in another tab, or this file saved elsewhere.
channel.addEventListener("message", (e: MessageEvent<{ type: string; id: string }>) => {
  if (e.data?.type !== "saved" || e.data.id !== id || waits()) return;
  // A live file hears changes from the cloud instead.
  if (linked.live) return;
  // A file on a host: its text there (another window saved it), or this device's record for it (Import made it).
  if (host.worker) return void host.refresh().then(() => moveAgain?.());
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

async function start() {
  const here = await currentFile();
  id = here.id;
  const file = await alto.liveText().catch(() => undefined);
  if (file) await linked.start(file);
  // Any other file is on a host: Alto moves one on this device to the person's host as soon as one takes it (signed
  // in), since this origin's storage is only a cache. Signed out, it stays here.
  else if (here.actor) await host.start(here.actor);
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
  const moved = useMoveIn(mine, () => [host.moveOf(v.worker!)], MOVE_WORDS);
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

const reader = () => new Worker(new URL("./render-worker.ts", import.meta.url), { type: "module" });

/**
 * The document as a page. render() escapes raw HTML and keeps only safe links (render.ts). A long one is read beside the
 * page (a worker): it stays as it was drawn until then.
 */
function Page({ text }: { text: string }) {
  const { job, look } = useMemo((): { look?: string; job?: Job<string> } => {
    const { text: words, back } = withoutPictures(text);
    const look = unkerned(words);
    if (tooMuch(text)) return { look };
    if (!isQuick(words)) return { look, job: { ask: words, made: back } };
    const made = render(words);
    return { look, job: { now: made === undefined ? undefined : back(made) } };
  }, [text]);
  const { made: html, working: reading } = useWithin(reader, job);
  if (html !== undefined) return <article className={cn("doc prose", look)} dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <article className={cn("doc prose", look)}>
      {!reading && <p>This is too much to show as a page. This is its text.</p>}
      <p className={cn(reading && "shown-late", "[overflow-wrap:anywhere] whitespace-pre-wrap")}>{text}</p>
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
