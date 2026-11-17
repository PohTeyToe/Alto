// Markdown on appOS: each file is one document. View renders it; Edit is
// a plain textarea that saves as you type. The first H1 names the file on
// Home and in Recent. New makes another file; Import and drop fill an empty
// document, or open the text as a new one; Copy link makes a file link that
// opens a copy of the document on any device.
import { appos } from "appos-cloud";
import { fileLink, decodeDoc } from "./link";
import { render, titleOf } from "./render";
import { channel, currentFileId, loadDoc, saveDoc } from "./store";
import "./styles.css";

declare const __MARKDOWN_DID__: string;

appos.setName("Markdown");

const SAVE_MS = 400;
const $ = <T extends Element>(sel: string) => document.querySelector<T>(sel)!;
const doc = $<HTMLElement>(".doc");
const editor = $<HTMLTextAreaElement>(".editor");
const editButton = $<HTMLButtonElement>('[data-action="edit"]');
const status = $<HTMLElement>(".status");
const picker = $<HTMLInputElement>('input[type="file"]');

let id = "dev";
let text = "";
let editing = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let statusTimer: ReturnType<typeof setTimeout> | undefined;
let lastTitle: string | undefined;

function say(message: string, ms = 1600) {
  status.textContent = message;
  clearTimeout(statusTimer);
  if (ms) statusTimer = setTimeout(() => (status.textContent = ""), ms);
}

function nameFile() {
  const title = titleOf(text);
  document.title = title ?? "Markdown";
  if (title && title !== lastTitle) {
    lastTitle = title;
    void appos.setTitle(title).catch(() => {});
  }
}

function show() {
  editButton.textContent = editing ? "Done" : "Edit";
  editButton.setAttribute("aria-pressed", String(editing));
  editor.hidden = !editing;
  doc.hidden = editing;
  if (editing) {
    if (editor.value !== text) editor.value = text;
    editor.focus();
  } else {
    doc.innerHTML = render(text);
  }
}

function setEditing(on: boolean) {
  if (editing && !on) void flush();
  editing = on;
  show();
}

async function flush() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  await saveDoc(id, text);
  nameFile();
  say("Saved");
}

editor.addEventListener("input", () => {
  text = editor.value;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flush(), SAVE_MS);
});

/** Puts `incoming` here when this document is empty, else in a new file. */
async function place(incoming: string) {
  if (!text.trim()) {
    text = incoming;
    await saveDoc(id, text);
    nameFile();
    setEditing(false);
    return;
  }
  try {
    const made = await appos.newGrain();
    await saveDoc(made.id, incoming);
  } catch {
    say("Open Markdown from appOS to make new documents.");
  }
}

async function importFile(file: File) {
  if (file.size > 1024 * 1024) return say("That file is over 1 MB.");
  await place(await file.text());
}

const actions: Record<string, () => void | Promise<void>> = {
  edit: () => setEditing(!editing),
  new: async () => {
    try {
      await appos.newGrain();
    } catch {
      say("Open Markdown from appOS to make new documents.");
    }
  },
  import: () => picker.click(),
  link: async () => {
    await flush();
    if (!text.trim()) return say("Nothing to share yet.");
    const url = await fileLink(__MARKDOWN_DID__, text);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Frames without clipboard access: the older copy command still works.
      const area = Object.assign(document.createElement("textarea"), { value: url });
      area.style.cssText = "position:fixed;opacity:0";
      document.body.append(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (!ok) return say("The browser blocked copying the link.");
    }
    say("Link copied. It opens a copy of this document.", 3000);
  },
};

document.addEventListener("click", (e) => {
  const action = (e.target as Element).closest<HTMLElement>("[data-action]")?.dataset.action;
  if (action && actions[action]) void actions[action]();
});

picker.addEventListener("change", () => {
  const file = picker.files?.[0];
  picker.value = "";
  if (file) void importFile(file);
});

document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "e") {
    e.preventDefault();
    setEditing(!editing);
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    void flush();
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

// A file made by Import in another tab, or this file saved elsewhere.
channel.addEventListener("message", (e: MessageEvent<{ type: string; id: string }>) => {
  if (e.data?.type !== "saved" || e.data.id !== id || saveTimer) return;
  void loadDoc(id).then((rec) => {
    if (!rec || rec.text === text) return;
    // An empty editor (a file Import just made) switches to the document.
    const keepEditing = editing && editor.value.trim() !== "";
    text = rec.text;
    nameFile();
    setEditing(keepEditing);
  });
});

async function start() {
  id = await currentFileId();
  const rec = await loadDoc(id);
  if (rec) text = rec.text;
  else {
    // A file link (/a/<did>/<name>#d=…) fills a new file once.
    const data = appos.launchData();
    if (data) {
      try {
        text = await decodeDoc(data);
        await saveDoc(id, text);
      } catch {
        say("This link's document could not be read.", 0);
      }
    }
  }
  nameFile();
  setEditing(!text.trim());
}

void start();
